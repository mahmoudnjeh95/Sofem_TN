"""Rules of quotes (devis) and customer orders (commandes client): status machines, line cleaning, fiscal totals, derived order statuses.

No routing here: ``routes/devis.py`` calls these and re-exports them (other modules and the tests import them from there).
"""
import json
from datetime import date

from fastapi import HTTPException   # the app's error type: a rule that is broken answers 400

from database import q, exe, temp_numero, log_activity
from safe import swallow_audit
from services.settings_store import get_all_settings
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


# ── Customers, order lines, and the order ↔ production-order link ───────────────────────────

PRODUCT_ROLES = {"ADMIN", "MANAGER"}
_LINE_TABLES = {"devis_lignes": "devis_id", "commande_client_lignes": "commande_id"}
PROD_STATUTS = {"NON_PRODUIT", "EN_PRODUCTION", "PARTIELLEMENT_LIVRE", "LIVRE", "ANNULEE"}
FACT_STATUTS = {"NON_FACTURE", "PARTIELLEMENT_FACTURE", "FACTURE"}
PAIE_STATUTS = {"NON_PAYE", "PARTIELLEMENT_PAYE", "PAYE"}
_OF_AGG_SQL = """
    LEFT JOIN LATERAL (
        SELECT
            COUNT(*)                                                                       AS of_count,
            COALESCE(SUM(o.quantite) FILTER (
                WHERE o.statut IN ('IN_PROGRESS','COMPLETED')), 0)                         AS qty_started,
            COALESCE(SUM(COALESCE((
                SELECT COALESCE(SUM(CASE
                         WHEN bl.statut = 'LIVRE'         THEN COALESCE(bl.quantite_livree, bl.quantite, o.quantite)
                         WHEN bl.statut = 'LIVRE_PARTIEL' THEN COALESCE(bl.quantite_livree, 0)
                         ELSE 0 END), 0)
                FROM bons_livraison bl WHERE bl.of_id = o.id), 0)), 0)                     AS qty_delivered,
            COALESCE(SUM(o.quantite) FILTER (
                WHERE EXISTS (SELECT 1 FROM factures f
                              WHERE f.of_id = o.id AND f.statut <> 'ANNULEE')
                   OR EXISTS (SELECT 1 FROM facture_lignes fl JOIN factures f ON f.id = fl.facture_id
                              WHERE fl.of_id = o.id AND f.statut <> 'ANNULEE')), 0)        AS qty_invoiced,
            COALESCE(SUM((SELECT COALESCE(SUM(f.montant_ttc), 0) FROM factures f
                          WHERE f.of_id = o.id AND f.statut <> 'ANNULEE')
                       + (SELECT COALESCE(SUM(fl.montant_ttc), 0) FROM facture_lignes fl
                          JOIN factures f ON f.id = fl.facture_id
                          WHERE fl.of_id = o.id AND f.statut <> 'ANNULEE')), 0)            AS invoiced_ttc,
            COALESCE(SUM((SELECT COALESCE(SUM(f.montant_paye), 0) FROM factures f
                          WHERE f.of_id = o.id AND f.statut <> 'ANNULEE')
                       + (SELECT COALESCE(SUM(fl.montant_ttc / NULLIF(f.montant_ttc, 0) * f.montant_paye), 0)
                          FROM facture_lignes fl JOIN factures f ON f.id = fl.facture_id
                          WHERE fl.of_id = o.id AND f.statut <> 'ANNULEE')), 0)            AS paid_amount,
            MAX((SELECT MAX(bl.date_livraison) FROM bons_livraison bl
                 WHERE bl.of_id = o.id AND bl.statut IN ('LIVRE','LIVRE_PARTIEL')))        AS date_livraison_reelle,
            MAX((SELECT MAX(f.date_facture) FROM factures f
                 WHERE f.statut <> 'ANNULEE' AND (f.of_id = o.id OR f.id IN (
                       SELECT fl.facture_id FROM facture_lignes fl WHERE fl.of_id = o.id)))) AS date_facturation
        FROM ordres_fabrication o
        WHERE o.commande_id = cc.id AND o.statut <> 'CANCELLED'
    ) agg ON TRUE
    LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(cl.quantite), 0) AS qty_ordered
        FROM commande_client_lignes cl WHERE cl.commande_id = cc.id
    ) ord ON TRUE
    LEFT JOIN LATERAL (
        -- Service lines (never manufactured nor delivered) invoiced with the order:
        -- done once invoiced.
        SELECT COALESCE(SUM(fl.quantite), 0)                                                AS qty_invoiced,
               COALESCE(SUM(fl.montant_ttc), 0)
                 + (SELECT COALESCE(SUM(x.montant_ttc), 0) FROM factures x WHERE x.commande_id = cc.id
                     AND x.source = 'COMPLEMENT' AND x.statut <> 'ANNULEE')                 AS invoiced_ttc,
               COALESCE(SUM(fl.montant_ttc / NULLIF(f.montant_ttc, 0) * f.montant_paye), 0)
                 + (SELECT COALESCE(SUM(x.montant_paye), 0) FROM factures x WHERE x.commande_id = cc.id
                     AND x.source = 'COMPLEMENT' AND x.statut <> 'ANNULEE')                 AS paid_amount,
               MAX(f.date_facture)                                                          AS date_facturation
        FROM facture_lignes fl
        JOIN commande_client_lignes cl ON cl.id = fl.commande_ligne_id
        JOIN factures f ON f.id = fl.facture_id
        WHERE cl.commande_id = cc.id AND f.statut <> 'ANNULEE'
    ) svc ON TRUE
    LEFT JOIN LATERAL (
        -- Sales from stock: BL lines delivered, and the invoice lines made from them.
        -- invoiced_ttc excludes the timbre (once per invoice, which may span orders);
        -- paid_amount is each invoice's payment spread pro rata over its lines.
        SELECT
            (SELECT COUNT(*) FROM bons_livraison bl
              WHERE bl.commande_id = cc.id AND bl.type_bl = 'STOCK' AND bl.statut <> 'ANNULE')      AS bl_count,
            (SELECT COALESCE(SUM(bll.quantite_livree), 0) FROM bl_lignes bll
               JOIN bons_livraison bl ON bl.id = bll.bl_id
              WHERE bl.commande_id = cc.id AND bl.type_bl = 'STOCK'
                AND bl.statut IN ('LIVRE','LIVRE_PARTIEL'))                                         AS qty_delivered,
            (SELECT MAX(bl.date_livraison) FROM bons_livraison bl
              WHERE bl.commande_id = cc.id AND bl.type_bl = 'STOCK'
                AND bl.statut IN ('LIVRE','LIVRE_PARTIEL'))                                         AS date_livraison_reelle,
            fx.qty_invoiced, fx.invoiced_ttc, fx.paid_amount, fx.date_facturation
        FROM (
            SELECT COALESCE(SUM(fl.quantite), 0)                                                    AS qty_invoiced,
                   COALESCE(SUM(fl.montant_ttc), 0)                                                 AS invoiced_ttc,
                   COALESCE(SUM(fl.montant_ttc / NULLIF(f.montant_ttc, 0) * f.montant_paye), 0)     AS paid_amount,
                   MAX(f.date_facture)                                                              AS date_facturation
            FROM facture_lignes fl
            JOIN bons_livraison bl ON bl.id = fl.bl_id
            JOIN factures f ON f.id = fl.facture_id
            WHERE bl.commande_id = cc.id AND f.statut <> 'ANNULEE'
        ) fx
    ) stk ON TRUE
"""
_OF_AGG_COLS = ("agg.of_count, stk.bl_count, ord.qty_ordered, "
                "(agg.qty_started + stk.qty_delivered + svc.qty_invoiced) AS qty_started, "
                "(agg.qty_delivered + stk.qty_delivered + svc.qty_invoiced) AS qty_delivered, "
                "(agg.qty_invoiced + stk.qty_invoiced + svc.qty_invoiced) AS qty_invoiced, "
                "(agg.invoiced_ttc + stk.invoiced_ttc + svc.invoiced_ttc) AS invoiced_ttc, "
                "(agg.paid_amount + stk.paid_amount + svc.paid_amount) AS paid_amount, "
                "GREATEST(agg.date_livraison_reelle, stk.date_livraison_reelle) AS date_livraison_reelle, "
                "GREATEST(agg.date_facturation, stk.date_facturation, svc.date_facturation) AS date_facturation")
_DERIVED_SQL = """
    CROSS JOIN LATERAL (
        SELECT COALESCE(ord.qty_ordered, 0)                                       AS total,
               (agg.qty_started + stk.qty_delivered + svc.qty_invoiced)           AS started,
               (agg.qty_delivered + stk.qty_delivered + svc.qty_invoiced)         AS delivered,
               (agg.qty_invoiced + stk.qty_invoiced + svc.qty_invoiced)           AS invoiced,
               (agg.invoiced_ttc + stk.invoiced_ttc + svc.invoiced_ttc)           AS inv_ttc,
               (agg.paid_amount + stk.paid_amount + svc.paid_amount)              AS paid
    ) dq
    CROSS JOIN LATERAL (
        SELECT CASE WHEN UPPER(COALESCE(cc.statut, '')) = 'ANNULEE' THEN 'ANNULEE'
                    WHEN dq.total <= 0.001 THEN 'NON_PRODUIT'
                    WHEN dq.delivered >= dq.total - 0.001 THEN 'LIVRE'
                    WHEN dq.delivered > 0.001 THEN 'PARTIELLEMENT_LIVRE'
                    WHEN dq.started > 0.001 THEN 'EN_PRODUCTION'
                    ELSE 'NON_PRODUIT' END AS prod,
               CASE WHEN UPPER(COALESCE(cc.statut, '')) = 'ANNULEE' THEN 'NON_FACTURE'
                    WHEN dq.total <= 0.001 THEN 'NON_FACTURE'
                    WHEN dq.invoiced >= dq.total - 0.001 THEN 'FACTURE'
                    WHEN dq.invoiced > 0.001 THEN 'PARTIELLEMENT_FACTURE'
                    ELSE 'NON_FACTURE' END AS fact
    ) dpf
    CROSS JOIN LATERAL (
        SELECT CASE WHEN UPPER(COALESCE(cc.statut, '')) = 'ANNULEE' THEN 'NON_PAYE'
                    WHEN dq.inv_ttc <= 0.001 THEN 'NON_PAYE'
                    WHEN dq.paid >= dq.inv_ttc - 0.001 AND dpf.fact = 'FACTURE' THEN 'PAYE'
                    WHEN dq.paid > 0.001 THEN 'PARTIELLEMENT_PAYE'
                    ELSE 'NON_PAYE' END AS paie
    ) dpa
    CROSS JOIN LATERAL (
        SELECT CASE WHEN UPPER(COALESCE(cc.statut, '')) = 'ANNULEE' THEN 'ANNULEE'
                    WHEN dpa.paie = 'PAYE' THEN 'PAYEE'
                    WHEN dpf.fact = 'FACTURE' THEN 'FACTUREE'
                    WHEN dpf.prod = 'LIVRE' THEN 'LIVREE'
                    WHEN dpf.prod = 'PARTIELLEMENT_LIVRE' THEN 'PARTIELLEMENT_LIVREE'
                    WHEN dpf.prod = 'EN_PRODUCTION' THEN 'EN_PRODUCTION'
                    ELSE 'CONFIRMEE' END AS glob
    ) dg
"""


def _resolve_client(db, data):
    """(client_id, client_nom) from a payload; 400 for an unknown client id."""
    client_id = data.get("client_id") or None
    client_nom = (data.get("client_nom") or "").strip() or None
    if client_id:
        try:
            client_id = int(client_id)
        except (TypeError, ValueError):
            raise HTTPException(400, "Client invalide")
        c = q(db, "SELECT nom FROM clients WHERE id=%s", (client_id,), fetch_one=True)
        if not c:
            raise HTTPException(400, "Client introuvable")
        client_nom = c.get("nom")
    if client_nom and len(client_nom) > 200:
        raise HTTPException(400, "Nom du client trop long (200 caractères max)")
    return client_id, client_nom



def _ensure_client_record(db, d, user):
    """A quote typed for a prospect (free-text name, no client record) cannot be
    delivered or invoiced. On conversion, link it to the client with that exact
    name or create the client, so the order is usable downstream."""
    if d.get("client_id"):
        return d["client_id"]
    nom = (d.get("client_nom") or "").strip()
    if not nom:
        raise HTTPException(400, "Ce devis n'a pas de client : choisissez un client avant de le convertir")
    found = q(db, "SELECT id FROM clients WHERE LOWER(TRIM(nom))=LOWER(%s) ORDER BY id LIMIT 1", (nom,), fetch_one=True)
    if found:
        return found["id"]
    from services.party_codes import next_code
    code = next_code(db)
    row = q(db, "INSERT INTO clients (code, nom, pays) VALUES (%s,%s,'Tunisie') RETURNING id", (code, nom), fetch_one=True)
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="CREATE", entity_type="CLIENT", entity_id=row["id"], entity_numero=code,
                 user_id=uid, user_nom=unom, user_role=urole,
                 changes_summary=f"Client {code} — {nom} créé depuis la conversion d'un devis")
    return row["id"]



def _insert_line(db, table, parent_col, parent_id, l):
    """One quote / order line (copied as is from a quote line on conversion)."""
    if _LINE_TABLES.get(table) != parent_col:
        raise ValueError(table)
    exe(db, f"""INSERT INTO {table} ({parent_col}, produit_id, designation, quantite, prix_unitaire_ht, montant_ht,
                   taux_tva, soumis_fodec, montant_fodec, montant_tva,
                   variant_key, variant_selections, variant_price_delta, nouveau_produit)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
        (parent_id, l.get("produit_id"), l["designation"], l["quantite"], l["prix_unitaire_ht"], l["montant_ht"],
         l.get("taux_tva"), l.get("soumis_fodec"), l.get("montant_fodec"), l.get("montant_tva"),
         l.get("variant_key"),
         json.dumps(l["variant_selections"]) if l.get("variant_selections") else None,
         l.get("variant_price_delta") or 0,
         bool(l.get("nouveau_produit")) and not l.get("produit_id")))



def _pending_new_products(lignes):
    """Lines typed as new products that are still not in the catalogue."""
    return sum(1 for l in lignes if l.get("nouveau_produit") and not l.get("produit_id"))



def _user_fields(user):
    return (
        user.get("id"),
        f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        user.get("role"),
    )



def _attach_statuses(cc):
    """Mutate a serialized commande dict, attaching derived status fields."""
    prod, fact, paie, glob = _derive_statuses(cc.get("statut"), cc)
    cc["statut_production"] = prod
    cc["statut_facturation"] = fact
    cc["statut_paiement"] = paie
    cc["statut_global"] = glob
    # Convenience money fields for the detail view
    cc["montant_facture"] = float(cc.get("invoiced_ttc") or 0)
    cc["montant_paye_total"] = float(cc.get("paid_amount") or 0)
    cc["reste_a_payer"] = round(cc["montant_facture"] - cc["montant_paye_total"], 3)
    return cc



def create_commande_from_of(db, of_id, user=None):
    """Create the sales order that a directly-created OF fulfils, and link it back.

    Used both when an OF is created standalone (no parent order) and by the
    one-time backfill for pre-existing OFs. Idempotent: if the OF is already
    linked, the existing commande_id is returned and nothing is created.
    Establishes order→production traceability required by ISO 9001."""
    of = q(db, """
        SELECT o.*, p.nom AS produit_designation, p.prix_vente_ht
        FROM ordres_fabrication o
        LEFT JOIN produits p ON p.id = o.produit_id
        WHERE o.id = %s
    """, (of_id,), fetch_one=True)
    if not of:
        return None
    if of.get("commande_id"):
        return of["commande_id"]

    qte = float(of.get("quantite") or 0)
    pu = float(of.get("produit_prix_snapshot") or of.get("prix_vente_ht") or 0)
    total_ht = float(r3(D(qte) * D(pu)))
    cfg = get_all_settings(db)
    auto_line = {"produit_id": of.get("produit_id"), "montant_ht": total_ht}
    t = _doc_totals(db, cfg, of.get("client_id"), [auto_line])

    client_id = of.get("client_id") or None
    client_nom = None
    if client_id:
        c = q(db, "SELECT nom FROM clients WHERE id=%s", (client_id,), fetch_one=True)
        client_nom = c.get("nom") if c else None

    designation = of.get("produit_designation") or f"Production {of.get('numero') or ''}".strip()
    created_by = user.get("id") if isinstance(user, dict) else None

    numero = temp_numero("CMD", db)
    head = q(db, """
        INSERT INTO commandes_client (numero, devis_id, client_id, client_nom, date_commande,
            montant_ht, montant_fodec, taux_tva, montant_tva, timbre, montant_ttc,
            statut, notes, created_by, auto_from_of)
        VALUES (%s,NULL,%s,%s,CURRENT_DATE,%s,%s,%s,%s,%s,%s,'CONFIRMEE',%s,%s,TRUE) RETURNING id
    """, (numero, client_id, client_nom, t["montant_ht"], t["montant_fodec"], t["taux_tva"],
          t["montant_tva"], t["timbre"], t["montant_ttc"],
          f"Commande générée automatiquement depuis l'OF {of.get('numero')}", created_by),
        fetch_one=True)
    cmd_id = head["id"]
    _insert_line(db, "commande_client_lignes", "commande_id", cmd_id,
                 dict(auto_line, designation=designation, quantite=qte, prix_unitaire_ht=pu))
    exe(db, "UPDATE ordres_fabrication SET commande_id=%s WHERE id=%s", (cmd_id, of_id))

    uid = unom = urole = None
    if isinstance(user, dict):
        uid, unom, urole = _user_fields(user)
    try:
        log_activity(db, action="COMMANDE_AUTO_FROM_OF", entity_type="COMMANDE_CLIENT",
                     entity_id=cmd_id, entity_numero=numero,
                     user_id=uid, user_nom=unom, user_role=urole,
                     changes_summary=f"Commande {numero} auto-générée depuis OF {of.get('numero')}")
    except Exception:
        swallow_audit()
    return cmd_id



def resync_commande_amount(db, commande_id):
    """Recompute an auto-generated (OF-first) order's amount from its linked OFs'
    current snapshot prices. Used when an OF that was unpriced at backfill time
    finally gets a price ("Définir prix"). Only touches auto_from_of orders so
    devis/manual orders keep their agreed amounts. Returns True if updated."""
    if not commande_id:
        return False
    cc = q(db, "SELECT id, auto_from_of, client_id FROM commandes_client WHERE id=%s", (commande_id,), fetch_one=True)
    if not cc or not cc.get("auto_from_of"):
        return False
    ofs = q(db, """
        SELECT o.produit_id, o.quantite * COALESCE(o.produit_prix_snapshot, 0) AS ht
        FROM ordres_fabrication o
        WHERE o.commande_id = %s AND o.statut <> 'CANCELLED'
    """, (commande_id,)) or []
    of_lines = [{"produit_id": o["produit_id"], "montant_ht": float(o["ht"] or 0)} for o in ofs]
    total_ht = round(sum(l["montant_ht"] for l in of_lines), 3)
    if total_ht <= 0:
        return False
    cfg = get_all_settings(db)
    t = _doc_totals(db, cfg, cc.get("client_id"), of_lines)
    exe(db, """UPDATE commandes_client SET montant_ht=%s, montant_fodec=%s, taux_tva=%s,
               montant_tva=%s, timbre=%s, montant_ttc=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s""",
        (t["montant_ht"], t["montant_fodec"], t["taux_tva"], t["montant_tva"], t["timbre"],
         t["montant_ttc"], commande_id))
    # Keep the single auto line in sync with its OF price
    lignes = q(db, "SELECT id FROM commande_client_lignes WHERE commande_id=%s", (commande_id,)) or []
    if len(lignes) == 1:
        of = q(db, """SELECT o.quantite, COALESCE(o.produit_prix_snapshot, 0) AS pu
                      FROM ordres_fabrication o
                      WHERE o.commande_id=%s AND o.statut <> 'CANCELLED' ORDER BY o.id LIMIT 1""",
               (commande_id,), fetch_one=True)
        if of:
            qte = float(of.get("quantite") or 0); pu = float(of.get("pu") or 0)
            one = of_lines[0] if len(of_lines) == 1 else {}
            exe(db, """UPDATE commande_client_lignes SET prix_unitaire_ht=%s, montant_ht=%s,
                          taux_tva=%s, soumis_fodec=%s, montant_fodec=%s, montant_tva=%s WHERE id=%s""",
                (pu, float(r3(D(qte) * D(pu))), one.get("taux_tva"), one.get("soumis_fodec"),
                 one.get("montant_fodec"), one.get("montant_tva"), lignes[0]["id"]))
    return True
