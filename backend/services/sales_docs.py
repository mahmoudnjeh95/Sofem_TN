"""Rules of quotes (devis) and customer orders (commandes client): status machines, line cleaning, fiscal totals, derived order statuses.

No routing here: ``routes/devis.py`` calls these and re-exports them (other modules and the tests import them from there).
"""
from datetime import date

from fastapi import HTTPException   # the app's error type: a rule that is broken answers 400

from database import q
from fiscal import D, r3
from validation import num
from services.document_pdf import _rates

DEVIS_STATUTS = {"BROUILLON", "ENVOYE", "ACCEPTE", "REFUSE", "EXPIRE", "CONVERTI"}
# Manual status changes allowed from each status. CONVERTI is set only by /convert.
DEVIS_TRANSITIONS = {
    "BROUILLON": {"ENVOYE", "ACCEPTE", "REFUSE"},
    "ENVOYE":    {"ACCEPTE", "REFUSE", "EXPIRE", "BROUILLON"},
    "ACCEPTE":   {"ENVOYE", "REFUSE"},
    "REFUSE":    {"BROUILLON"},
    "EXPIRE":    {"BROUILLON"},
    "CONVERTI":  set(),
}
# Only a draft can be deleted: once sent, its number is known to the customer and a
# refused or expired quote is the record of a lost deal.
DEVIS_DELETABLE = {"BROUILLON"}
CMD_STATUTS = {"CONFIRMEE", "EN_PRODUCTION", "LIVREE", "FACTUREE", "ANNULEE"}
# Manual order status changes. FACTUREE comes from an invoice, never from a click on a
# cancelled order; a cancelled or invoiced order is final.
CMD_TRANSITIONS = {
    "CONFIRMEE":     {"EN_PRODUCTION", "LIVREE", "ANNULEE"},
    "EN_PRODUCTION": {"CONFIRMEE", "LIVREE", "ANNULEE"},
    "LIVREE":        {"FACTUREE"},
    "FACTUREE":      set(),
    "ANNULEE":       set(),
}


def _doc_totals(db, cfg, client_id, lignes, day=None):
    """Totals of a quote / order through the shared engine (fiscal.totaux_document): each
    line's VAT rate and FODEC flag come from its product (a line without product is a
    service: no FODEC, unless it is a new product to be created), the customer's regime
    removes VAT / FODEC / stamp where it applies. Lines are completed in place."""
    from fiscal import client_regime, totaux_document
    tva_rate, fodec_rate, timbre = _rates(cfg)
    ids = sorted({int(l["produit_id"]) for l in lignes if l.get("produit_id")})
    prods = {}
    if ids:
        for p in q(db, "SELECT id, taux_tva, soumis_fodec FROM produits WHERE id = ANY(%s)", (ids,)) or []:
            prods[p["id"]] = p
    for l in lignes:
        p = prods.get(l.get("produit_id"))
        if p is not None:
            l["taux_tva"] = p.get("taux_tva")
            l["soumis_fodec"] = p.get("soumis_fodec") is not False
        else:
            l["taux_tva"] = None
            l["soumis_fodec"] = bool(l.get("nouveau_produit"))
    regime = client_regime(db, client_id, day, strict=False) if client_id else {}
    t = totaux_document(lignes, tva_rate, fodec_rate, timbre, regime)
    for l in lignes:
        for k in ("taux_tva", "montant_ht", "montant_fodec", "montant_tva"):
            l[k] = float(l[k])
    t = {k: (float(v) if k != "tva_recap" else v) for k, v in t.items()}
    t["mention"] = regime.get("mention") if regime else None
    return t


def _clean_lignes(raw):
    """Normalise incoming line items and compute each line's HT.
    Lines without a designation are ignored (empty grid rows); any other line must
    have a quantity > 0 and a unit price >= 0 (HTTP 400 otherwise)."""
    out = []
    total_ht = 0.0
    if raw is not None and not isinstance(raw, list):
        raise HTTPException(400, "lignes : liste attendue")
    for i, l in enumerate(raw or [], start=1):
        if not isinstance(l, dict):
            raise HTTPException(400, f"Ligne {i} : format invalide")
        designation = (l.get("designation") or "").strip()
        if not designation:
            continue
        if len(designation) > 500:
            raise HTTPException(400, f"Ligne {i} : désignation trop longue (500 caractères max)")
        qte = num(l.get("quantite"), f"Ligne {i} — quantité", required=True, gt=0)
        pu = num(l.get("prix_unitaire_ht"), f"Ligne {i} — prix unitaire", default=0.0, min_value=0)
        delta = num(l.get("variant_price_delta"), f"Ligne {i} — supplément variante", default=0.0)
        produit_id = l.get("produit_id") or None
        if produit_id is not None:
            try:
                produit_id = int(produit_id)
            except (TypeError, ValueError):
                raise HTTPException(400, f"Ligne {i} : produit invalide")
        montant = float(r3(D(qte) * D(pu)))   # half-up to the millime, like invoices
        total_ht += montant
        out.append({
            "produit_id": produit_id,
            "designation": designation,
            "quantite": qte,
            "prix_unitaire_ht": pu,
            "montant_ht": montant,
            # Configure-to-order snapshot (pu already includes the variant delta).
            "variant_key": (l.get("variant_key") or None),
            "variant_selections": l.get("selections") or l.get("variant_selections") or None,
            "variant_price_delta": delta,
            # Typed in the article picker as a product that is not in the catalogue yet:
            # it becomes one once the customer's agreement exists (order).
            "nouveau_produit": bool(l.get("nouveau_produit")) and produit_id is None,
        })
    return out, round(total_ht, 3)


def _iso_date(value, field, default=None):
    """'YYYY-MM-DD' (or a date) → ISO string; HTTP 400 for anything else."""
    if value in (None, ""):
        return default
    try:
        return date.fromisoformat(str(value)[:10]).isoformat()
    except ValueError:
        raise HTTPException(400, f"{field} : date invalide « {str(value)[:20]} » (format AAAA-MM-JJ)")


def _derive_statuses(stored_statut, row):
    """Compute (statut_production, statut_facturation, statut_paiement, statut_global)
    from the live OF aggregate. `row` carries the agg.* columns. ALL-lines semantics:
    an order is LIVRE/FACTURE only when its full ordered quantity is delivered/invoiced;
    payment is money-based, measured against the invoiced amount."""
    eps = 0.001
    total        = float(row.get("qty_ordered") or row.get("qty_total") or 0)
    started      = float(row.get("qty_started") or 0)
    delivered    = float(row.get("qty_delivered") or 0)
    invoiced     = float(row.get("qty_invoiced") or 0)
    invoiced_ttc = float(row.get("invoiced_ttc") or 0)
    paid_amount  = float(row.get("paid_amount") or 0)

    if (stored_statut or "").upper() == "ANNULEE":
        return "ANNULEE", "NON_FACTURE", "NON_PAYE", "ANNULEE"

    # Production / delivery dimension
    if total <= eps:
        prod = "NON_PRODUIT"
    elif delivered >= total - eps:
        prod = "LIVRE"
    elif delivered > eps:
        prod = "PARTIELLEMENT_LIVRE"
    elif started > eps:
        prod = "EN_PRODUCTION"
    else:
        prod = "NON_PRODUIT"

    # Invoicing dimension
    if total <= eps:
        fact = "NON_FACTURE"
    elif invoiced >= total - eps:
        fact = "FACTURE"
    elif invoiced > eps:
        fact = "PARTIELLEMENT_FACTURE"
    else:
        fact = "NON_FACTURE"

    # Payment dimension — money-based, measured against what has been invoiced
    # (a paid down payment on an order not fully invoiced yet is a partial payment, not "Soldée")
    if invoiced_ttc <= eps:
        paie = "NON_PAYE"
    elif paid_amount >= invoiced_ttc - eps and fact == "FACTURE":
        paie = "PAYE"
    elif paid_amount > eps:
        paie = "PARTIELLEMENT_PAYE"
    else:
        paie = "NON_PAYE"

    # Compact headline kept compatible with the legacy CMD_STATUTS vocabulary
    if paie == "PAYE":
        glob = "PAYEE"
    elif fact == "FACTURE":
        glob = "FACTUREE"
    elif prod == "LIVRE":
        glob = "LIVREE"
    elif prod == "PARTIELLEMENT_LIVRE":
        glob = "PARTIELLEMENT_LIVREE"
    elif prod == "EN_PRODUCTION":
        glob = "EN_PRODUCTION"
    else:
        glob = "CONFIRMEE"
    return prod, fact, paie, glob
