"""
SOFEM MES — Devis (quotations) → Commandes Client (sales orders)

Completes the order-to-cash front end that was missing: a customer quotation
with line items and totals, which can be accepted and converted into a sales
order. Totals use the same fiscal math as invoices (HT, FODEC, TVA, timbre).

Two routers are exported:
  • router      → /api/devis             (quotations)
  • router_cmd  → /api/commandes-client  (sales orders)
"""
import io
import math
import json
import logging
from datetime import datetime, timedelta, date

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from routes.pagination import paged_query, paged_list, limit_param, offset_param, sort_param, dir_param, order_by, escape_like
from fastapi.responses import StreamingResponse
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from concurrency import check_version
from database import get_db, q, exe, serialize, temp_numero, log_activity, atomic, preview_rollback
from validation import num
from fiscal import D, r3
from auth import require_roles_decorator, get_current_user, get_pdf_user, require_pdf_roles
from routes.settings import get_all_settings, company_ids
from routes.facture import draw_header, draw_footer, montant_en_toutes_lettres_fr
from safe import swallow, swallow_audit

logger = logging.getLogger("sofem-devis")
router = APIRouter(prefix="/api/devis", tags=["devis"])
router_cmd = APIRouter(prefix="/api/commandes-client", tags=["commandes-client"])

SALES_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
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


def _serialize_list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    if isinstance(rows, dict):
        return [rows]
    return rows if isinstance(rows, list) else []


def _rates(cfg):
    def _num(v, d):
        try:
            return float(v)
        except Exception:
            return d
    tva = _num(cfg.get("tva_rate", cfg.get("tva_pourcentage", 19)), 19.0)
    fodec = _num(cfg.get("fodec_rate", 1), 1.0)
    timbre = _num(cfg.get("timbre_montant", 1.0), 1.0)
    return tva, fodec, timbre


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
    from routes.clients import next_code
    code = next_code(db)
    row = q(db, "INSERT INTO clients (code, nom, pays) VALUES (%s,%s,'Tunisie') RETURNING id", (code, nom), fetch_one=True)
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="CREATE", entity_type="CLIENT", entity_id=row["id"], entity_numero=code,
                 user_id=uid, user_nom=unom, user_role=urole,
                 changes_summary=f"Client {code} — {nom} créé depuis la conversion d'un devis")
    return row["id"]


PRODUCT_ROLES = {"ADMIN", "MANAGER"}
_LINE_TABLES = {"devis_lignes": "devis_id", "commande_client_lignes": "commande_id"}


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


def _create_line_products(db, table, lignes, items, user):
    """Turn sales lines into catalogue products, once the customer's agreement exists
    (quote converted into an order, or an order entered directly). Nothing goes into
    the catalogue while it is only a quote: a refused quote leaves no trace there.

      • a line typed as a new product (nouveau_produit) is created automatically from
        its designation and price (unit "pcs"), and listed "to complete" so a manager
        fills in its sheet;
      • `items` lets the user give the details instead (ligne_id, nom, unite, prix_vente_ht,
        famille, materiau_id…), for any line without a catalogue item, or skip a line
        with {"ligne_id": …, "create": false};
      • other free-text lines (transport, service…) stay plain text.

    Only managers may add to the catalogue: explicit details from anyone else are
    refused (403); automatic creation is then left for a manager (the line keeps its
    flag). The quote / order line is linked to the product, in the caller's
    transaction (all or nothing). Returns the products created or linked."""
    items = items or []
    if not isinstance(items, list):
        raise HTTPException(400, "nouveaux_produits : liste attendue")
    if _LINE_TABLES.get(table) is None:
        raise ValueError(table)
    manager = (user or {}).get("role") in PRODUCT_ROLES
    by_id = {int(l["id"]): l for l in lignes}
    explicit = {}
    for i, item in enumerate(items, start=1):
        if not isinstance(item, dict):
            raise HTTPException(400, f"Nouveau produit {i} : format invalide")
        try:
            lid = int(item.get("ligne_id"))
        except (TypeError, ValueError):
            raise HTTPException(400, f"Nouveau produit {i} : ligne manquante")
        line = by_id.get(lid)
        if not line or lid in explicit:
            raise HTTPException(400, f"Nouveau produit {i} : ligne introuvable")
        if line.get("produit_id"):
            raise HTTPException(400, f"« {line['designation']} » est déjà un article du catalogue")
        explicit[lid] = item
    if not manager and any(it.get("create", True) is not False for it in explicit.values()):
        raise HTTPException(403, "Créer des produits au catalogue est réservé aux responsables (Manager / Admin)")

    from pydantic import ValidationError
    from models import ProduitCreate
    from routes.produits.produits import insert_produit
    uid, unom, urole = _user_fields(user or {})
    out = []
    for line in lignes:
        lid = int(line["id"])
        if line.get("produit_id"):
            continue
        item = explicit.get(lid)
        if item is not None:
            if item.get("create", True) is False:
                continue
            auto = False
        elif line.get("nouveau_produit") and manager:
            item, auto = {}, True
        else:
            continue
        nom = (item.get("nom") or line.get("designation") or "").strip()
        unite = (item.get("unite") or "").strip() or ("pcs" if auto else "")
        if not nom:
            raise HTTPException(400, "Nouveau produit : le nom est obligatoire")
        if not unite:
            raise HTTPException(400, f"« {nom} » : l'unité est obligatoire")
        same = q(db, "SELECT id, code FROM produits WHERE LOWER(TRIM(nom))=LOWER(%s) ORDER BY id LIMIT 1",
                 (nom,), fetch_one=True)
        if same and not auto:
            raise HTTPException(409, f"Un produit « {nom} » existe déjà au catalogue : choisissez-le sur la ligne")
        if same:
            # Created meanwhile (another order, the catalogue page): use it rather than a duplicate
            created = {"id": same["id"], "code": same.get("code")}
        else:
            try:
                pc = ProduitCreate(
                    nom=nom, unite=unite,
                    prix_vente_ht=num(item.get("prix_vente_ht"), f"« {nom} » — prix de vente",
                                      default=float(line.get("prix_unitaire_ht") or 0), min_value=0),
                    famille=(item.get("famille") or "").strip() or None,
                    description=(item.get("description") or "").strip() or None,
                    materiau_id=item.get("materiau_id") or None,
                    taux_tva=num(item.get("taux_tva"), f"« {nom} » — TVA", min_value=0, max_value=100),
                    soumis_fodec=item.get("soumis_fodec"),
                    code_manuel=(item.get("code_manuel") or "").strip() or None,
                )
            except ValidationError as e:
                raise HTTPException(400, f"« {nom} » : {e.errors()[0].get('msg', 'donnée invalide')}")
            created = insert_produit(db, pc, a_completer=auto)
            log_activity(db, action="CREATE", entity_type="PRODUIT", entity_id=created["id"],
                         entity_numero=created.get("code"), user_id=uid, user_nom=unom, user_role=urole,
                         changes_summary=f"Produit {created.get('code')} — {nom} créé depuis "
                                         f"{'un devis accepté' if table == 'devis_lignes' else 'une commande client'}"
                                         f"{' (fiche à compléter)' if auto else ''}")
        exe(db, f"UPDATE {table} SET produit_id=%s WHERE id=%s", (created["id"], lid))
        line["produit_id"] = created["id"]
        out.append({"id": created["id"], "code": created.get("code"), "nom": nom, "ligne_id": lid,
                    "a_completer": auto and not same, "existant": bool(same)})
    return out


def _pending_new_products(lignes):
    """Lines typed as new products that are still not in the catalogue."""
    return sum(1 for l in lignes if l.get("nouveau_produit") and not l.get("produit_id"))


def _user_fields(user):
    return (
        user.get("id"),
        f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        user.get("role"),
    )


# ════════════════════════════════════════════════════════════════
#  OF ↔ COMMANDE CLIENT LINKAGE + DERIVED STATUS (ERP / ISO 9001)
#  ----------------------------------------------------------------
#  A sales order (commande_client) is the master document. Production
#  orders (OF), delivery notes (BL) and invoices (factures) are
#  downstream records that reference it. Following ERP practice
#  (Odoo/SAP), the order's *progress* is never a single hand-set enum:
#  it is two independent dimensions, each derived live from quantities
#  on the linked documents:
#     • statut_production  : NON_PRODUIT → EN_PRODUCTION → PARTIELLEMENT_LIVRE → LIVRE
#     • statut_facturation : NON_FACTURE → PARTIELLEMENT_FACTURE → FACTURE
#  The stored `statut` column is kept only for the order's own manual
#  lifecycle (CONFIRMEE / ANNULEE).
# ════════════════════════════════════════════════════════════════

PROD_STATUTS = {"NON_PRODUIT", "EN_PRODUCTION", "PARTIELLEMENT_LIVRE", "LIVRE", "ANNULEE"}
FACT_STATUTS = {"NON_FACTURE", "PARTIELLEMENT_FACTURE", "FACTURE"}
PAIE_STATUTS = {"NON_PAYE", "PARTIELLEMENT_PAYE", "PAYE"}

# Live aggregate over the OFs that fulfil a commande. Quantity-based so
# partial deliveries / partial invoicing are represented faithfully.
# `cc` must be the alias of commandes_client in the outer query.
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
               COALESCE(SUM(fl.montant_ttc), 0)                                             AS invoiced_ttc,
               COALESCE(SUM(fl.montant_ttc / NULLIF(f.montant_ttc, 0) * f.montant_paye), 0) AS paid_amount,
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
# qty_ordered is the customer-ordered quantity (denominator); the rest comes
# from the linked OFs. An order is LIVRE/FACTURE only when the *ordered* quantity
# is fully delivered/invoiced — so launching only some lines never looks complete.
_OF_AGG_COLS = ("agg.of_count, stk.bl_count, ord.qty_ordered, "
                "(agg.qty_started + stk.qty_delivered + svc.qty_invoiced) AS qty_started, "
                "(agg.qty_delivered + stk.qty_delivered + svc.qty_invoiced) AS qty_delivered, "
                "(agg.qty_invoiced + stk.qty_invoiced + svc.qty_invoiced) AS qty_invoiced, "
                "(agg.invoiced_ttc + stk.invoiced_ttc + svc.invoiced_ttc) AS invoiced_ttc, "
                "(agg.paid_amount + stk.paid_amount + svc.paid_amount) AS paid_amount, "
                "GREATEST(agg.date_livraison_reelle, stk.date_livraison_reelle) AS date_livraison_reelle, "
                "GREATEST(agg.date_facturation, stk.date_facturation, svc.date_facturation) AS date_facturation")


# SQL twin of _derive_statuses(): exposes d.prod / d.fact / d.paie / d.glob (same thresholds, same precedence) so the
# status filter, COUNT and LIMIT/OFFSET of the list run in PostgreSQL. Must follow _OF_AGG_SQL (uses agg/stk/ord/svc).
# Kept in sync with the Python version by tests/test_commandes_status_sql.py (which uses the Python one as the oracle).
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


# ════════════════════════════════════════════════════════════════
#  DEVIS (quotations)
# ════════════════════════════════════════════════════════════════

# List = every devis column except the free-text `notes` (read only by the detail screen / duplicate form, which load
# GET /api/devis/{id}). A column added to `devis` later must be added here (tests/test_list_columns.py checks it).
_DEVIS_LIST_COLS = ", ".join("d." + c for c in (
    "id", "numero", "client_id", "client_nom", "date_devis", "date_validite", "montant_ht", "montant_fodec",
    "taux_tva", "montant_tva", "timbre", "montant_ttc", "statut", "created_by", "created_at", "updated_at", "version"))


@router.get("", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def list_devis(statut: str = None, client_id: int = None, search: str = None,
               response: Response = None, limit: Optional[int] = limit_param(),
               offset: int = offset_param(), sort: Optional[str] = sort_param(),
               dir: str = dir_param(), db=Depends(get_db)):
    # Auto-expire: flip BROUILLON/ENVOYE devis whose validity date has passed
    exe(db, """
        UPDATE devis SET statut='EXPIRE', updated_at=CURRENT_TIMESTAMP
        WHERE statut IN ('BROUILLON','ENVOYE')
          AND date_validite IS NOT NULL
          AND date_validite < CURRENT_DATE
    """)
    query = f"""
        SELECT {_DEVIS_LIST_COLS}, COALESCE(c.nom, d.client_nom, 'Inconnu') AS client_name
        FROM devis d LEFT JOIN clients c ON c.id = d.client_id
        WHERE 1=1
    """
    params = []
    if statut:
        query += " AND d.statut=%s"; params.append(statut)
    if client_id:
        query += " AND d.client_id=%s"; params.append(client_id)
    if search:
        query += " AND (d.numero ILIKE %s OR COALESCE(c.nom,d.client_nom) ILIKE %s)"
        params.extend([escape_like(search), escape_like(search)])
    query += order_by(sort, dir, {
        "numero": "d.numero", "client": "COALESCE(c.nom, d.client_nom)", "date": "d.date_devis",
        "validite": "d.date_validite", "ht": "d.montant_ht", "ttc": "d.montant_ttc", "statut": "d.statut",
    }, "d.date_devis DESC, d.id DESC")
    return _serialize_list(paged_query(db, query, params, limit, offset, response))


@router.get("/{devis_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def get_devis(devis_id: int, db=Depends(get_db)):
    d = q(db, """
        SELECT d.*, COALESCE(c.nom, d.client_nom, 'Inconnu') AS client_name
        FROM devis d LEFT JOIN clients c ON c.id = d.client_id WHERE d.id=%s
    """, (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    d = serialize(d)
    d["lignes"] = _serialize_list(q(db, """
        SELECT dl.*, p.code AS produit_code, COALESCE(p.a_completer, FALSE) AS produit_a_completer
        FROM devis_lignes dl LEFT JOIN produits p ON p.id = dl.produit_id
        WHERE dl.devis_id=%s ORDER BY dl.id""", (devis_id,)))
    cmd = q(db, "SELECT id, numero FROM commandes_client WHERE devis_id=%s ORDER BY id DESC LIMIT 1",
            (devis_id,), fetch_one=True)
    d["commande_id"] = cmd["id"] if cmd else None
    d["commande_numero"] = cmd["numero"] if cmd else None
    return d


@router.post("", dependencies=[Depends(require_roles_decorator(SALES_ROLES))], status_code=201)
@atomic
def create_devis(data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    lignes, total_ht = _clean_lignes(data.get("lignes"))
    if not lignes:
        raise HTTPException(400, "Au moins une ligne est requise")
    cfg = get_all_settings(db)
    client_id, client_nom = _resolve_client(db, data)
    date_devis, date_validite = _devis_dates(data)
    t = _doc_totals(db, cfg, client_id, lignes, date_devis)

    numero = temp_numero("DEV", db)
    head = q(db, """
        INSERT INTO devis (numero, client_id, client_nom, date_devis, date_validite,
            montant_ht, montant_fodec, taux_tva, montant_tva, timbre, montant_ttc,
            statut, notes, created_by)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'BROUILLON',%s,%s) RETURNING *
    """, (numero, client_id, client_nom, date_devis, date_validite,
          t["montant_ht"], t["montant_fodec"], t["taux_tva"], t["montant_tva"],
          t["timbre"], t["montant_ttc"], data.get("notes", ""), user.get("id")),
        fetch_one=True)
    devis_id = head["id"]
    for l in lignes:
        _insert_line(db, "devis_lignes", "devis_id", devis_id, l)

    uid, unom, urole = _user_fields(user)
    log_activity(db, action="DEVIS_CREATE", entity_type="DEVIS", entity_id=devis_id,
                 entity_numero=numero, user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Devis {numero} créé — {t['montant_ttc']:.3f} TND TTC")
    return serialize(head)


def _devis_dates(data):
    date_devis = _iso_date(data.get("date_devis"), "Date du devis", date.today().isoformat())
    date_validite = _iso_date(data.get("date_validite"), "Date de validité")
    if not date_validite:
        date_validite = (date.fromisoformat(date_devis) + timedelta(days=30)).isoformat()
    if date_validite < date_devis:
        raise HTTPException(400, "La date de validité doit être postérieure à la date du devis")
    return date_devis, date_validite


@router.put("/{devis_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
@atomic
def update_devis(devis_id: int, data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Edit a draft quote (header + lines). Sent / accepted quotes are frozen:
    put them back to draft first (ENVOYE -> BROUILLON)."""
    d = q(db, "SELECT numero, statut FROM devis WHERE id=%s FOR UPDATE", (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    check_version(db, "devis", devis_id, request)
    if d["statut"] != "BROUILLON":
        raise HTTPException(409, "Seul un devis en brouillon peut être modifié")
    lignes, total_ht = _clean_lignes(data.get("lignes"))
    if not lignes:
        raise HTTPException(400, "Au moins une ligne est requise")
    cfg = get_all_settings(db)
    client_id, client_nom = _resolve_client(db, data)
    date_devis, date_validite = _devis_dates(data)
    t = _doc_totals(db, cfg, client_id, lignes, date_devis)
    exe(db, """UPDATE devis SET client_id=%s, client_nom=%s, date_devis=%s, date_validite=%s,
                   montant_ht=%s, montant_fodec=%s, taux_tva=%s, montant_tva=%s, timbre=%s, montant_ttc=%s,
                   notes=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s""",
        (client_id, client_nom, date_devis, date_validite, t["montant_ht"], t["montant_fodec"],
         t["taux_tva"], t["montant_tva"], t["timbre"], t["montant_ttc"], data.get("notes", ""), devis_id))
    exe(db, "DELETE FROM devis_lignes WHERE devis_id=%s", (devis_id,))
    for l in lignes:
        _insert_line(db, "devis_lignes", "devis_id", devis_id, l)
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="DEVIS_UPDATE", entity_type="DEVIS", entity_id=devis_id,
                 entity_numero=d["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Devis {d['numero']} modifié — {t['montant_ttc']:.3f} TND TTC")
    return serialize(q(db, "SELECT * FROM devis WHERE id=%s", (devis_id,), fetch_one=True))


@router.put("/{devis_id}/statut", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def update_devis_statut(devis_id: int, data: dict, request: Request,
                        user=Depends(get_current_user), db=Depends(get_db)):
    statut = (data.get("statut") or "").upper()
    if statut not in DEVIS_STATUTS:
        raise HTTPException(400, f"Statut invalide: {', '.join(sorted(DEVIS_STATUTS))}")
    d = q(db, "SELECT numero, statut FROM devis WHERE id=%s", (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    check_version(db, "devis", devis_id, request)
    if statut != d["statut"] and statut not in DEVIS_TRANSITIONS.get(d["statut"], set()):
        if statut == "CONVERTI":
            raise HTTPException(409, "Utilisez « Convertir en commande » pour convertir un devis")
        raise HTTPException(409, f"Changement de statut impossible : {d['statut']} → {statut}")
    if statut in ("ENVOYE", "ACCEPTE") and statut != d["statut"]:
        zero = q(db, """SELECT designation FROM devis_lignes WHERE devis_id=%s AND COALESCE(prix_unitaire_ht,0) <= 0
                        ORDER BY id""", (devis_id,)) or []
        if zero:
            raise HTTPException(409, "Prix manquant sur : " + ", ".join(z["designation"] for z in zero)
                                     + " — complétez le devis avant de l'envoyer")
    exe(db, "UPDATE devis SET statut=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s", (statut, devis_id))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="DEVIS_STATUT", entity_type="DEVIS", entity_id=devis_id,
                 entity_numero=d["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 old_value={"statut": d["statut"]}, new_value={"statut": statut},
                 changes_summary=f"Statut: {d['statut']} → {statut}")
    return {"ok": True, "statut": statut}


@router.delete("/{devis_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def delete_devis(devis_id: int, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    d = q(db, "SELECT numero, statut FROM devis WHERE id=%s", (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    if d["statut"] not in DEVIS_DELETABLE:
        raise HTTPException(409, "Seul un devis en brouillon peut être supprimé : une fois envoyé, son numéro "
                                 "est connu du client et il reste la trace de l'affaire (passez-le en « Refusé »).")
    exe(db, "DELETE FROM devis WHERE id=%s", (devis_id,))  # lignes cascade
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="DEVIS_DELETE", entity_type="DEVIS", entity_id=devis_id,
                 entity_numero=d["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Devis {d['numero']} supprimé")
    return {"ok": True}


@router.post("/{devis_id}/convert", dependencies=[Depends(require_roles_decorator(SALES_ROLES))], status_code=201)
@atomic
def convert_devis(devis_id: int, request: Request, data: dict = None,
                  user=Depends(get_current_user), db=Depends(get_db)):
    """Convert an accepted quotation into a sales order, copying its lines."""
    data = data or {}
    d = q(db, "SELECT * FROM devis WHERE id=%s FOR UPDATE", (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    # Idempotent: if already converted, return the existing sales order rather
    # than erroring — lets the "launch production" flow safely convert-or-get.
    if d["statut"] == "CONVERTI":
        existing = q(db, "SELECT * FROM commandes_client WHERE devis_id=%s ORDER BY id DESC LIMIT 1",
                     (devis_id,), fetch_one=True)
        if existing:
            return serialize(existing)
    elif d["statut"] != "ACCEPTE":
        raise HTTPException(409, "Seul un devis accepté peut être converti en commande "
                                 f"(statut actuel : {d['statut']})")
    if float(d.get("montant_ht") or 0) <= 0:
        raise HTTPException(409, "Ce devis a un montant nul : corrigez-le avant de le convertir")
    lignes = q(db, "SELECT * FROM devis_lignes WHERE devis_id=%s ORDER BY id", (devis_id,)) or []
    produits_crees = _create_line_products(db, "devis_lignes", lignes, data.get("nouveaux_produits") or [], user)
    client_id = _ensure_client_record(db, d, user)
    if client_id != d.get("client_id"):
        exe(db, "UPDATE devis SET client_id=%s WHERE id=%s", (client_id, devis_id))
        d["client_id"] = client_id

    # Same HT as the quote; taxes through the shared engine (products created on the way
    # bring their own VAT rate / FODEC flag), so the order is what the invoice will be.
    lignes = [dict(l) for l in lignes]
    t = _doc_totals(db, get_all_settings(db), d.get("client_id"), lignes)
    numero = temp_numero("CMD", db)
    head = q(db, """
        INSERT INTO commandes_client (numero, devis_id, client_id, client_nom, date_commande,
            date_livraison_prevue, montant_ht, montant_fodec, taux_tva, montant_tva, timbre,
            montant_ttc, statut, notes, created_by)
        VALUES (%s,%s,%s,%s,CURRENT_DATE,%s,%s,%s,%s,%s,%s,%s,'CONFIRMEE',%s,%s) RETURNING *
    """, (numero, devis_id, d.get("client_id"), d.get("client_nom"),
          data.get("date_livraison_prevue"), t["montant_ht"], t["montant_fodec"],
          t["taux_tva"], t["montant_tva"], t["timbre"], t["montant_ttc"],
          data.get("notes", d.get("notes", "")), user.get("id")), fetch_one=True)
    cmd_id = head["id"]
    for l in lignes:
        _insert_line(db, "commande_client_lignes", "commande_id", cmd_id, l)

    exe(db, "UPDATE devis SET statut='CONVERTI', updated_at=CURRENT_TIMESTAMP WHERE id=%s", (devis_id,))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="DEVIS_CONVERT", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=numero, user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Commande {numero} créée depuis devis {d['numero']}")
    out = serialize(head)
    out["produits_crees"] = produits_crees
    out["produits_en_attente"] = _pending_new_products(lignes)
    return out


# ════════════════════════════════════════════════════════════════
#  COMMANDES CLIENT (sales orders)
# ════════════════════════════════════════════════════════════════

@router_cmd.get("", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def list_commandes(statut: str = None, client_id: int = None, search: str = None,
                   response: Response = None, limit: Optional[int] = limit_param(),
                   offset: int = offset_param(), sort: Optional[str] = sort_param(),
                   dir: str = dir_param(), db=Depends(get_db)):
    query = f"""
        SELECT cc.*, COALESCE(c.nom, cc.client_nom, 'Inconnu') AS client_name, dv.numero AS devis_numero,
               {_OF_AGG_COLS}
        FROM commandes_client cc
        LEFT JOIN clients c ON c.id = cc.client_id
        LEFT JOIN devis dv ON dv.id = cc.devis_id
        {_OF_AGG_SQL}
        {_DERIVED_SQL}
        WHERE 1=1
    """
    params = []
    if client_id:
        query += " AND cc.client_id=%s"; params.append(client_id)
    if search:
        query += " AND (cc.numero ILIKE %s OR COALESCE(c.nom,cc.client_nom) ILIKE %s)"
        params.extend([escape_like(search), escape_like(search)])
    if statut:
        # derived dimensions (not only the stored column) - same semantics as _derive_statuses, evaluated in SQL
        query += (" AND (%s IN (dg.glob, dpf.prod, dpf.fact, dpa.paie) OR cc.statut = %s)")
        params.extend([statut.upper(), statut.upper()])
    query += order_by(sort, dir, {
        "numero": "cc.numero", "client": "COALESCE(c.nom, cc.client_nom)", "devis": "dv.numero",
        "date": "cc.date_commande", "livraison": "cc.date_livraison_prevue", "ttc": "cc.montant_ttc",
    }, "cc.date_commande DESC, cc.id DESC")
    rows = paged_query(db, query, params, limit, offset, response)
    return [_attach_statuses(r) for r in _serialize_list(rows)]


@router_cmd.get("/{cmd_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def get_commande(cmd_id: int, db=Depends(get_db)):
    cc = q(db, f"""
        SELECT cc.*, COALESCE(c.nom, cc.client_nom, 'Inconnu') AS client_name, dv.numero AS devis_numero,
               {_OF_AGG_COLS}
        FROM commandes_client cc
        LEFT JOIN clients c ON c.id = cc.client_id
        LEFT JOIN devis dv ON dv.id = cc.devis_id
        {_OF_AGG_SQL}
        WHERE cc.id=%s
    """, (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    cc = _attach_statuses(serialize(cc))
    cc["lignes"] = _serialize_list(q(db, """
        SELECT cl.*, p.code AS produit_code, COALESCE(p.a_completer, FALSE) AS produit_a_completer
        FROM commande_client_lignes cl LEFT JOIN produits p ON p.id = cl.produit_id
        WHERE cl.commande_id=%s ORDER BY cl.id""", (cmd_id,)))
    # Linked production orders, with their delivery / invoicing state (traceability view)
    cc["ordres_fabrication"] = _serialize_list(q(db, """
        SELECT o.id, o.numero, o.statut, o.quantite,
               (SELECT bl.numero FROM bons_livraison bl WHERE bl.of_id = o.id ORDER BY bl.id DESC LIMIT 1) AS bl_numero,
               (SELECT bl.statut FROM bons_livraison bl WHERE bl.of_id = o.id ORDER BY bl.id DESC LIMIT 1) AS bl_statut,
               (SELECT COALESCE(SUM(COALESCE(bl.quantite_livree, 0)), 0) FROM bons_livraison bl
                  WHERE bl.of_id = o.id AND bl.statut IN ('LIVRE','LIVRE_PARTIEL')) AS quantite_livree,
               fo.numero AS facture_numero, fo.statut AS facture_statut, (fo.id IS NOT NULL) AS facture_emise
        FROM ordres_fabrication o
        LEFT JOIN LATERAL (SELECT f.id, f.numero, f.statut FROM factures f
                           WHERE f.statut <> 'ANNULEE' AND (f.of_id = o.id OR f.id IN (
                                 SELECT fl.facture_id FROM facture_lignes fl WHERE fl.of_id = o.id))
                           ORDER BY f.id DESC LIMIT 1) fo ON TRUE
        WHERE o.commande_id = %s AND o.statut <> 'CANCELLED'
        ORDER BY o.id
    """, (cmd_id,)))
    # Payments allocated to this order's invoices (document-flow tail)
    cc["encaissements"] = _serialize_list(q(db, """
        SELECT DISTINCT e.id, e.numero, e.methode, e.montant, e.date_paiement, e.statut,
               a.montant_affecte
        FROM encaissement_affectations a
        JOIN encaissements e ON e.id = a.encaissement_id
        JOIN factures f ON f.id = a.facture_id
        WHERE e.statut NOT IN ('REFUSE','ANNULE')
          AND (f.of_id IN (SELECT o.id FROM ordres_fabrication o WHERE o.commande_id = %s)
               OR f.id IN (SELECT bl.facture_id FROM bons_livraison bl WHERE bl.commande_id = %s)
               OR f.commande_id = %s)
        ORDER BY e.date_paiement DESC, e.id DESC
    """, (cmd_id, cmd_id, cmd_id)))
    # Sales from stock: the order's BLs (with their invoice) and what is left to deliver
    cc["bons_livraison"] = _serialize_list(q(db, """
        SELECT bl.id, bl.numero, bl.statut, bl.date_livraison, bl.montant_ht, bl.montant_ttc,
               f.numero AS facture_numero, f.statut AS facture_statut
        FROM bons_livraison bl
        LEFT JOIN factures f ON f.id = bl.facture_id AND f.statut <> 'ANNULEE'
        WHERE bl.commande_id = %s AND bl.type_bl = 'STOCK'
        ORDER BY bl.id
    """, (cmd_id,)))
    try:
        from routes.ventes_stock import commande_restes
        cc["restes"] = [{"id": r["id"], "designation": r["designation"], "quantite": float(r["quantite"]),
                         "livre": float(r["livre"]), "prevu": float(r["prevu"]), "reste": float(r["reste"])}
                        for r in commande_restes(db, cmd_id)]
    except Exception as e:
        logger.warning(f"restes commande {cmd_id}: {e}")
        cc["restes"] = []
    return cc


@router_cmd.post("", dependencies=[Depends(require_roles_decorator(SALES_ROLES))], status_code=201)
@atomic
def create_commande(data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    lignes, total_ht = _clean_lignes(data.get("lignes"))
    if not lignes:
        raise HTTPException(400, "Au moins une ligne est requise")
    # An order is confirmed at once: every line needs its agreed price (like sending a quote)
    zero = [l["designation"] for l in lignes if float(l.get("prix_unitaire_ht") or 0) <= 0]
    if zero:
        raise HTTPException(400, "Prix manquant sur : " + ", ".join(zero)
                                 + " — une commande confirmée ne peut pas avoir de ligne à 0")
    cfg = get_all_settings(db)
    client_id, client_nom = _resolve_client(db, data)
    if not client_id:
        raise HTTPException(400, "Choisissez un client enregistré pour la commande")
    date_commande = _iso_date(data.get("date_commande"), "Date de commande", date.today().isoformat())
    t = _doc_totals(db, cfg, client_id, lignes, date_commande)
    date_livraison = _iso_date(data.get("date_livraison_prevue"), "Date de livraison prévue")

    numero = temp_numero("CMD", db)
    head = q(db, """
        INSERT INTO commandes_client (numero, devis_id, client_id, client_nom, date_commande,
            date_livraison_prevue, montant_ht, montant_fodec, taux_tva, montant_tva, timbre,
            montant_ttc, statut, notes, created_by)
        VALUES (%s,NULL,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'CONFIRMEE',%s,%s) RETURNING *
    """, (numero, client_id, client_nom, date_commande,
          date_livraison, t["montant_ht"], t["montant_fodec"], t["taux_tva"],
          t["montant_tva"], t["timbre"], t["montant_ttc"], data.get("notes", ""), user.get("id")),
        fetch_one=True)
    cmd_id = head["id"]
    for l in lignes:
        _insert_line(db, "commande_client_lignes", "commande_id", cmd_id, l)
    # An order is the customer's agreement: articles typed as new become catalogue products now.
    saved = q(db, "SELECT * FROM commande_client_lignes WHERE commande_id=%s ORDER BY id", (cmd_id,)) or []
    produits_crees = _create_line_products(db, "commande_client_lignes", saved, [], user)
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="COMMANDE_CREATE", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=numero, user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Commande {numero} créée — {t['montant_ttc']:.3f} TND TTC")
    out = serialize(head)
    out["produits_crees"] = produits_crees
    out["produits_en_attente"] = _pending_new_products(saved)
    return out


@router_cmd.post("/{cmd_id}/produits", dependencies=[Depends(require_roles_decorator(SALES_ROLES))], status_code=201)
@atomic
def create_commande_products(cmd_id: int, request: Request, data: dict = None,
                             user=Depends(get_current_user), db=Depends(get_db)):
    """Add an order's new articles to the catalogue later: the order was entered by
    someone who may not create products (Finance), or a free-text line turns out to
    be a product. Lines typed as new products are created automatically; `nouveaux_produits`
    gives details for (or adds) other free-text lines. Managers only."""
    data = data or {}
    if (user or {}).get("role") not in PRODUCT_ROLES:
        raise HTTPException(403, "Créer des produits au catalogue est réservé aux responsables (Manager / Admin)")
    cc = q(db, "SELECT id, numero, devis_id FROM commandes_client WHERE id=%s FOR UPDATE", (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    lignes = q(db, "SELECT * FROM commande_client_lignes WHERE commande_id=%s ORDER BY id", (cmd_id,)) or []
    created = _create_line_products(db, "commande_client_lignes", lignes, data.get("nouveaux_produits") or [], user)
    if not created:
        raise HTTPException(400, "Aucun nouveau produit à créer sur cette commande")
    if cc.get("devis_id"):
        # Keep the quote's lines pointing at the same articles (same designation, still free text)
        for c in created:
            line = next((l for l in lignes if int(l["id"]) == c["ligne_id"]), None)
            if line:
                exe(db, """UPDATE devis_lignes SET produit_id=%s
                           WHERE devis_id=%s AND produit_id IS NULL AND designation=%s""",
                    (c["id"], cc["devis_id"], line["designation"]))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="COMMANDE_PRODUITS", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=cc["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"{len(created)} produit(s) ajouté(s) au catalogue depuis la commande {cc['numero']}")
    return {"produits_crees": created, "produits_en_attente": _pending_new_products(lignes)}


@router_cmd.post("/{cmd_id}/create-ofs", dependencies=[Depends(require_roles_decorator(SALES_ROLES))], status_code=201)
@atomic
def create_ofs_from_commande(cmd_id: int, request: Request,
                             user=Depends(get_current_user), db=Depends(get_db)):
    """Launch production for a sales order: create one OF per order line, each
    linked back to this commande (commande_id). Closes the order→production loop
    for orders born from a devis. Only allowed when the order has no OF yet."""
    # FOR UPDATE: a double click cannot launch production twice
    cc = q(db, "SELECT * FROM commandes_client WHERE id=%s FOR UPDATE", (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    if (cc.get("statut") or "").upper() == "ANNULEE":
        raise HTTPException(400, "Commande annulée — production impossible")
    existing = q(db, "SELECT COUNT(*) AS n FROM ordres_fabrication WHERE commande_id=%s AND statut<>'CANCELLED'",
                 (cmd_id,), fetch_one=True)
    if existing and int(existing.get("n") or 0) > 0:
        raise HTTPException(400, "Des ordres de fabrication existent déjà pour cette commande")
    lignes = q(db, "SELECT * FROM commande_client_lignes WHERE commande_id=%s ORDER BY id", (cmd_id,)) or []
    if not lignes:
        raise HTTPException(400, "Cette commande n'a aucune ligne")
    zero = [l.get("designation") or "?" for l in lignes
            if l.get("produit_id") and float(l.get("prix_unitaire_ht") or 0) <= 0]
    if zero:
        raise HTTPException(409, "Prix manquant sur : " + ", ".join(zero)
                                 + " — l'OF serait facturé 0. Corrigez le prix de la commande.")

    # Échéance des OF : date de livraison prévue de la commande, sinon +30 jours
    date_ech = cc.get("date_livraison_prevue")
    if hasattr(date_ech, "isoformat"):
        date_ech = date_ech.isoformat()
    if not date_ech:
        date_ech = (date.today() + timedelta(days=30)).isoformat()

    from models import OFCreate
    from routes.of.of import create_of_record

    created, skipped = [], []
    pids = sorted({l["produit_id"] for l in lignes if l.get("produit_id")})
    prods = {r["id"]: r for r in (q(db, "SELECT id, materiau_id, est_service FROM produits WHERE id = ANY(%s)",
                                    (pids,)) or [])} if pids else {}
    for l in lignes:
        pid = l.get("produit_id")
        if not pid:
            skipped.append(l.get("designation") or "ligne sans produit")
            continue
        prod = prods.get(pid) or {}
        if prod.get("est_service"):
            # A service (installation, transport…) is invoiced with the order, never manufactured
            skipped.append(l.get("designation") or f"produit #{pid}")
            continue
        if prod.get("materiau_id"):
            # Sold from stock: delivered by a stock BL, never manufactured
            skipped.append(l.get("designation") or f"produit #{pid}")
            continue
        try:
            qte_raw = float(l.get("quantite") or 0)
        except (TypeError, ValueError):
            qte_raw = 0
        if qte_raw <= 0:
            skipped.append(l.get("designation") or f"produit #{pid}")
            continue
        # Never manufacture less than ordered (2.5 → 3, not round()'s 2)
        qte = max(1, math.ceil(qte_raw - 1e-9))
        of_in = OFCreate(
            produit_id=pid, quantite=qte, client_id=cc.get("client_id"),
            commande_id=cmd_id, date_echeance=str(date_ech),
            notes=f"Issu de la commande {cc.get('numero')}",
        )
        # All or nothing: an error here rolls back every OF of this order (@atomic),
        # so the user can fix the cause and launch again.
        # The OF bills the price agreed on the order line, never the catalogue price.
        # When the ordered quantity is not whole (12.5 m → 13 made), the unit price is
        # spread so the OF's total stays the order line's total.
        # A decimal quantity (12,5 m → 13 made) is invoiced as ordered: 12,5 × the order's price.
        pu = float(l.get("prix_unitaire_ht") or 0)
        res = create_of_record(of_in, user, db, request, prix_unitaire_vente=pu)
        if abs(qte - qte_raw) > 1e-9 and isinstance(res, dict) and res.get("id"):
            exe(db, "UPDATE ordres_fabrication SET quantite_facturee=%s WHERE id=%s", (l.get("quantite"), res["id"]))
            # its delivery note (created with the OF) delivers what was ordered
            exe(db, "UPDATE bons_livraison SET quantite=%s WHERE of_id=%s AND quantite_livree IS NULL",
                (l.get("quantite"), res["id"]))
        created.append(res.get("numero") if isinstance(res, dict) else None)
    if not created:
        raise HTTPException(400, "Rien à fabriquer : les lignes de cette commande sont livrées depuis le stock "
                                 "ou sont des prestations")

    uid, unom, urole = _user_fields(user)
    log_activity(db, action="COMMANDE_LAUNCH_PROD", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=cc.get("numero"), user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"{len(created)} OF créé(s) depuis la commande {cc.get('numero')}")
    return {"created": [c for c in created if c], "skipped": skipped, "count": len([c for c in created if c])}


@router_cmd.post("/{cmd_id}/resync-amount", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def resync_commande_amount_endpoint(cmd_id: int, db=Depends(get_db)):
    """Recalculate an auto-generated order's amount from its OF prices (after the
    OF has been priced via 'Définir prix')."""
    ok = resync_commande_amount(db, cmd_id)
    if not ok:
        raise HTTPException(400, "Montant non recalculable (commande non auto-générée ou OF non chiffré)")
    cc = q(db, "SELECT montant_ttc FROM commandes_client WHERE id=%s", (cmd_id,), fetch_one=True)
    return {"ok": True, "montant_ttc": float((cc or {}).get("montant_ttc") or 0)}


@router_cmd.put("/{cmd_id}/statut", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
@atomic
def update_commande_statut(cmd_id: int, data: dict, request: Request,
                           user=Depends(get_current_user), db=Depends(get_db)):
    """Manual order status. Cancelling (reason required) cancels the OFs not started yet and
    the draft delivery notes; it is refused while an OF is running or done, or an invoice exists."""
    statut = (data.get("statut") or "").upper()
    if statut not in CMD_STATUTS:
        raise HTTPException(400, f"Statut invalide: {', '.join(sorted(CMD_STATUTS))}")
    cc = q(db, "SELECT numero, statut FROM commandes_client WHERE id=%s FOR UPDATE", (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    check_version(db, "commandes_client", cmd_id, request)
    current = (cc["statut"] or "CONFIRMEE").upper()
    if statut != current and statut not in CMD_TRANSITIONS.get(current, set()):
        raise HTTPException(409, f"Passage de la commande de {current} à {statut} impossible")
    uid, unom, urole = _user_fields(user)
    summary = f"Statut: {cc['statut']} → {statut}"
    if statut == "ANNULEE" and current != "ANNULEE":
        reason = (data.get("reason") or data.get("motif") or "").strip()
        if len(reason) < 5:
            raise HTTPException(400, "Motif d'annulation obligatoire (5 caractères minimum)")
        running = q(db, """SELECT numero, statut FROM ordres_fabrication
                           WHERE commande_id=%s AND statut IN ('IN_PROGRESS','COMPLETED') ORDER BY id""",
                    (cmd_id,)) or []
        if running:
            raise HTTPException(409, "Production engagée : " + ", ".join(
                f"{o['numero']} ({'en cours' if o['statut'] == 'IN_PROGRESS' else 'terminé'})" for o in running)
                + " — arrêtez ou annulez ces OF d'abord")
        billed = q(db, "SELECT numero FROM factures WHERE commande_id=%s AND statut<>'ANNULEE' ORDER BY id",
                   (cmd_id,)) or []
        if billed:
            raise HTTPException(409, "Commande facturée (" + ", ".join(f["numero"] for f in billed)
                                     + ") : faites un avoir au lieu d'annuler")
        delivered = q(db, """SELECT numero FROM bons_livraison WHERE commande_id=%s
                             AND statut IN ('LIVRE','LIVRE_PARTIEL') ORDER BY id""", (cmd_id,)) or []
        if delivered:
            raise HTTPException(409, "Marchandise déjà livrée (" + ", ".join(b["numero"] for b in delivered)
                                     + ") : annulez d'abord le bon de livraison")
        from routes.of.of import _cancel_of_cascade
        ofs = q(db, "SELECT id, numero FROM ordres_fabrication WHERE commande_id=%s AND statut IN ('DRAFT','APPROVED')",
                (cmd_id,)) or []
        from database import cancel_document
        for o in ofs:
            why = f"Commande {cc['numero']} annulée — {reason}"
            cancel_document(db, table="ordres_fabrication", doc_id=o["id"], reason=why)
            _cancel_of_cascade(db, o["id"], o["numero"], uid, unom, why)
        bls = q(db, """UPDATE bons_livraison SET statut='ANNULE',
                         notes=COALESCE(notes,'') || %s
                       WHERE commande_id=%s AND statut NOT IN ('LIVRE','LIVRE_PARTIEL','ANNULE')
                       RETURNING numero""", (f" [Commande {cc['numero']} annulée — {reason}]", cmd_id)) or []
        if isinstance(bls, dict):
            bls = [bls]
        summary += f" — motif : {reason}"
        if ofs:
            summary += f" — OF annulés : {', '.join(o['numero'] for o in ofs)}"
        if bls:
            summary += f" — BL annulés : {', '.join(b['numero'] for b in bls)}"
    exe(db, "UPDATE commandes_client SET statut=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s", (statut, cmd_id))
    log_activity(db, action="COMMANDE_STATUT", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=cc["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=summary)
    return {"ok": True, "statut": statut}


@router_cmd.delete("/{cmd_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
@atomic
def delete_commande(cmd_id: int, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    cc = q(db, "SELECT numero, devis_id FROM commandes_client WHERE id=%s", (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    busy = q(db, """SELECT (SELECT COUNT(*) FROM ordres_fabrication WHERE commande_id=%s AND statut<>'CANCELLED')
                         + (SELECT COUNT(*) FROM bons_livraison WHERE commande_id=%s) AS n""",
             (cmd_id, cmd_id), fetch_one=True)
    if busy and int(busy.get("n") or 0) > 0:
        raise HTTPException(409, "Cette commande a des ordres de fabrication ou des bons de livraison : "
                                 "annulez-la au lieu de la supprimer")
    exe(db, "DELETE FROM commandes_client WHERE id=%s", (cmd_id,))
    if cc.get("devis_id"):
        # The quote is accepted again (not "converted" with no order behind it)
        exe(db, "UPDATE devis SET statut='ACCEPTE', updated_at=CURRENT_TIMESTAMP WHERE id=%s AND statut='CONVERTI'",
            (cc["devis_id"],))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="COMMANDE_DELETE", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=cc["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Commande {cc['numero']} supprimée")
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  PDF GENERATION — shared helpers
# ════════════════════════════════════════════════════════════════

def _pdf_colors(cfg=None):
    """Document palette; RED (accent) and HEAD (table header) follow Paramètres ›
    Personnalisation des documents."""
    from pdf_branding import branding
    b = branding(cfg)
    return {
        "RED":    colors.HexColor(b["accent"]),
        "HEAD":   colors.HexColor(b["head"]),
        "DARK":   colors.HexColor("#111111"),
        "GRAY":   colors.HexColor("#6B7280"),
        "LIGHT":  colors.HexColor("#F9FAFB"),
        "WHITE":  colors.white,
        "BORDER": colors.HexColor("#E5E7EB"),
        "GREEN":  colors.HexColor("#16a34a"),
    }


def _draw_lettres(c, W, y_cur, text, co):
    """The amount in words, wrapped inside the page margins (long amounts take 2-3 lines)."""
    from reportlab.lib.utils import simpleSplit
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9)
    lines = simpleSplit(text, "Helvetica-Bold", 9, W - 30 * mm)
    for i, ln in enumerate(lines):
        c.drawString(15 * mm, y_cur - 8 * mm - i * 4.2 * mm, ln)
    return y_cur - 12 * mm - (len(lines) - 1) * 4.2 * mm


def _fr_num(v, dec=3):
    """13969.287 -> '13 969,287' (French grouping, as on the screen)."""
    try:
        txt = f"{float(v or 0):,.{dec}f}"
    except (TypeError, ValueError):
        return str(v or "")
    return txt.replace(",", " ").replace(".", ",")


def _fr_date(v):
    """'2026-11-02' -> '02/11/2026' (anything else unchanged)."""
    t = str(v or "")[:10]
    return f"{t[8:10]}/{t[5:7]}/{t[0:4]}" if len(t) == 10 and t[4] == "-" else (t or "—")


def _draw_fit(c, x, y, text, font, size, width, min_size=6):
    """Draw text whole: shrink the font to fit, cut with an ellipsis only below min_size."""
    from pdf_arabic import string_width
    from pdf_facture import fit
    while size > min_size and string_width(text, font, size) > width:
        size -= 0.5
    c.setFont(font, size)
    c.drawString(x, y, fit(text, font, size, width))


def _doc_recap(doc, lignes, cfg):
    """VAT recap of a stored quote / order (one row per rate) from its lines' own taxes;
    None for an older document whose lines carry no rate (one rate for the whole document)."""
    if not lignes or any(l.get("taux_tva") is None for l in lignes):
        return None
    from fiscal import totaux_document
    _, fodec_rate, _ = _rates(cfg)
    t = totaux_document([dict(l) for l in lignes], doc.get("taux_tva") or 19, fodec_rate, 0)
    return [{"taux_tva": float(g["taux_tva"]), "montant_tva": float(g["montant_tva"])} for g in t["tva_recap"]]


def _draw_client_block(c, W, y, cl, co):
    """Left panel = client info, right panel = document totals band."""
    c.setFillColor(co["LIGHT"]); c.rect(0, y, W, 22*mm, fill=1, stroke=0)
    c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.5)
    c.line(0, y, W, y); c.line(0, y + 22*mm, W, y + 22*mm)
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Bold", 7)
    c.drawString(15*mm, y + 18*mm, "CLIENT")
    c.setFillColor(co["DARK"])
    _draw_fit(c, 15*mm, y + 13*mm, str(cl.get("nom") or "—"), "Helvetica-Bold", 10, W - 30*mm)
    c.setFillColor(co["GRAY"])
    addr_parts = [p for p in [cl.get("adresse"), cl.get("ville"), cl.get("pays")] if p]
    _draw_fit(c, 15*mm, y + 8*mm, " · ".join(addr_parts) if addr_parts else "—", "Helvetica", 7.5, W - 30*mm)
    mf = cl.get("matricule_fiscal") or cl.get("client_mf")
    tel = cl.get("telephone") or cl.get("client_tel")
    right_parts = [p for p in [f"MF: {mf}" if mf else None, f"Tél: {tel}" if tel else None] if p]
    c.drawString(15*mm, y + 4*mm, " · ".join(right_parts) if right_parts else "")


def _draw_lines_table(c, W, y_cur, lignes, co, SAFE_Y, new_page_fn, taux_def=None, sans_tva=False):
    """Render line-items table (with each line's VAT rate); returns updated y_cur."""
    cols = [15*mm, 88*mm, 108*mm, 140*mm, 160*mm]
    hdrs = ["DÉSIGNATION", "QTÉ", "PRIX UNIT. HT", "TVA", "TOTAL HT"]
    c.setFillColor(co["HEAD"]); c.rect(15*mm, y_cur - 6*mm, W - 30*mm, 8*mm, fill=1, stroke=0)
    for i, h in enumerate(hdrs):
        c.setFillColor(co["WHITE"]); c.setFont("Helvetica-Bold", 7)
        c.drawString(cols[i] + 2*mm, y_cur - 3*mm, h)
    y_cur -= 6*mm
    for idx, l in enumerate(lignes):
        if y_cur < SAFE_Y:
            y_cur = new_page_fn()
            c.setFillColor(co["HEAD"]); c.rect(15*mm, y_cur - 6*mm, W - 30*mm, 8*mm, fill=1, stroke=0)
            for i, h in enumerate(hdrs):
                c.setFillColor(co["WHITE"]); c.setFont("Helvetica-Bold", 7)
                c.drawString(cols[i] + 2*mm, y_cur - 3*mm, h)
            y_cur -= 6*mm
        from pdf_facture import wrap
        text = wrap(str(l.get("designation") or "—"), "Helvetica", 8, cols[1] - cols[0] - 4*mm)
        rh = max(8*mm, (len(text) * 3.6 + 4.4) * mm); y_cur -= rh
        if idx % 2 == 0:
            c.setFillColor(co["LIGHT"]); c.rect(15*mm, y_cur, W - 30*mm, rh, fill=1, stroke=0)
        qte  = float(l.get("quantite") or 0)
        pu   = float(l.get("prix_unitaire_ht") or 0)
        tot  = float(l.get("montant_ht") if l.get("montant_ht") is not None else r3(D(qte) * D(pu)))
        top = y_cur + rh - 5.5*mm
        c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
        for k, t in enumerate(text):
            c.drawString(cols[0] + 2*mm, top - k * 3.6*mm, t)
        c.drawString(cols[1] + 2*mm, top, _fr_num(qte, 3).rstrip("0").rstrip(","))
        c.drawString(cols[2] + 2*mm, top, f"{_fr_num(pu)} TND")
        # a customer exempt of VAT (export, suspension…): the document carries no VAT at all
        taux = 0 if sans_tva else (l.get("taux_tva") if l.get("taux_tva") is not None else taux_def)
        c.drawString(cols[3] + 2*mm, top, f"{float(taux):g} %" if taux is not None else "—")
        c.setFont("Helvetica-Bold", 8)
        c.drawString(cols[4] + 2*mm, top, f"{_fr_num(tot)} TND")
        c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.3)
        c.line(15*mm, y_cur, W - 15*mm, y_cur)
    return y_cur


def _draw_totals_block(c, W, y_cur, totals, cfg, co):
    """Render the fiscal totals box (HT / Fodec / TVA / Timbre / TTC)."""
    bx = W - 85*mm
    fodec_rate = float(cfg.get("fodec_rate", 1))
    tva_rate   = float(totals.get("taux_tva", cfg.get("tva_rate", 19)))
    recap = totals.get("tva_recap") or [{"taux_tva": tva_rate, "montant_tva": totals["montant_tva"]}]
    rows = [("Total HT", f"{_fr_num(totals['montant_ht'])} TND", co["LIGHT"], co["DARK"])]
    if float(totals["montant_fodec"] or 0):
        rows.append((f"Fodec ({fodec_rate:g}%)", f"{_fr_num(totals['montant_fodec'])} TND", co["LIGHT"], co["GRAY"]))
    for g in recap:
        rows.append((f"TVA ({float(g['taux_tva']):g}%)", f"{_fr_num(g['montant_tva'])} TND", co["LIGHT"], co["GRAY"]))
    if float(totals["timbre"] or 0):
        rows.append(("Timbre", f"{_fr_num(totals['timbre'])} TND", co["LIGHT"], co["GRAY"]))
    rows.append(("TOTAL TTC", f"{_fr_num(totals['montant_ttc'])} TND", co["WHITE"], co["DARK"]))
    for lbl, val, bg, fg in rows:
        is_ttc = lbl == "TOTAL TTC"
        rh = 11*mm if is_ttc else 9*mm
        c.setFillColor(bg); c.rect(bx, y_cur - rh, W - 15*mm - bx, rh, fill=1, stroke=0)
        if is_ttc:
            c.setStrokeColor(co["DARK"]); c.setLineWidth(1.2)
            c.rect(bx, y_cur - rh, W - 15*mm - bx, rh, fill=0, stroke=1)
        else:
            c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.4)
            c.line(bx, y_cur - rh, W - 15*mm, y_cur - rh)
        c.setFillColor(fg); c.setFont("Helvetica-Bold", 11 if is_ttc else 9)
        c.drawString(bx + 3*mm, y_cur - rh + 3*mm, lbl)
        c.drawRightString(W - 17*mm, y_cur - rh + 3*mm, val)
        y_cur -= rh
    return y_cur


def _draw_mention(c, W, y_cur, db, doc, co):
    """The customer's VAT regime mention (export, exempt, suspension) under the totals."""
    if not doc.get("client_id"):
        return y_cur
    from fiscal import client_regime
    from pdf_facture import wrap
    mention = client_regime(db, doc["client_id"], doc.get("date_devis") or doc.get("date_commande"),
                            strict=False).get("mention")
    if not mention:
        return y_cur
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Oblique", 8)
    for t in wrap(mention, "Helvetica-Oblique", 8, W - 30*mm):
        y_cur -= 4.5*mm
        c.drawString(15*mm, y_cur, t)
    return y_cur


def _draw_notes(c, y_cur, notes, co):
    if not notes:
        return y_cur
    y_cur -= 6*mm
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Bold", 7); c.drawString(15*mm, y_cur, "NOTES")
    y_cur -= 5*mm
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
    for line in str(notes).splitlines():
        c.drawString(15*mm, y_cur, line[:100]); y_cur -= 5*mm
    return y_cur


def _draw_signature(c, W, y_cur, co, label="Signature & Cachet"):
    y_sig = y_cur - 14*mm
    c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.5)
    c.roundRect(W - 75*mm, y_sig - 22*mm, 60*mm, 22*mm, 3, fill=0, stroke=1)
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8)
    c.drawCentredString(W - 45*mm, y_sig - 6*mm, label[:40])
    c.line(W - 70*mm, y_sig - 18*mm, W - 20*mm, y_sig - 18*mm)


def _load_cfg(db):
    from pdf_branding import load_logo
    cfg = get_all_settings(db)
    cfg["_logo"] = load_logo(db)
    return cfg, {
        "nom":    cfg.get("societe_nom",       "SOFEM"),
        "tag":    cfg.get("societe_tagline",   "Partenaire des Briqueteries"),
        "addr":   cfg.get("societe_adresse",   "Route Sidi Salem 2.5KM"),
        "ville":  cfg.get("societe_ville",     "Sfax"),
        "tel":    cfg.get("societe_telephone", "+216 74 469 181"),
        "mf":     company_ids(cfg),
        "web":    cfg.get("societe_website",   "sofem-tn.com"),
        "pied":   cfg.get("pdf_pied_custom",   ""),
    }


# ════════════════════════════════════════════════════════════════
#  PDF — DEVIS
# ════════════════════════════════════════════════════════════════

@router.get("/{devis_id}/pdf")
def get_devis_pdf(devis_id: int, user=Depends(require_pdf_roles(SALES_ROLES)), db=Depends(get_db)):
    d = q(db, """
        SELECT d.*, COALESCE(c.nom, d.client_nom) AS client_name,
               c.adresse, c.ville, c.telephone, c.matricule_fiscal
        FROM devis d LEFT JOIN clients c ON c.id = d.client_id
        WHERE d.id = %s
    """, (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    d = serialize(d)
    lignes = serialize(q(db, "SELECT * FROM devis_lignes WHERE devis_id=%s ORDER BY id", (devis_id,))) or []

    cfg, s = _load_cfg(db)
    co = _pdf_colors(cfg)
    W, H = A4
    buf = io.BytesIO()
    now = _fr_date(d.get("date_devis")) if d.get("date_devis") else datetime.now().strftime("%d/%m/%Y")
    numero = d["numero"]

    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"Devis {numero}")
    c.setAuthor(s["nom"])
    c.setSubject("Devis de vente — SOFEM MES")

    FOOTER_H = 14*mm
    SAFE_Y   = FOOTER_H + 30*mm
    page_num = [1]

    def _footer(): draw_footer(c, W, colors, numero, now, s["nom"], s["tag"], s["addr"], s["ville"], s["web"], s["mf"], s["pied"])
    def _new_page():
        _footer(); c.showPage(); page_num[0] += 1
        c.setFillColor(co["LIGHT"]); c.rect(0, H - 12*mm, W, 12*mm, fill=1, stroke=0)
        c.setFillColor(co["RED"]);   c.rect(0, H - 13*mm, W, 1*mm,  fill=1, stroke=0)
        c.setFillColor(co["DARK"]);  c.setFont("Helvetica-Bold", 9)
        c.drawString(15*mm, H - 8*mm, f"{s['nom']}  ·  DEVIS {numero}  (suite)")
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 7)
        c.drawRightString(W - 15*mm, H - 8*mm, f"Page {page_num[0]}")
        return H - 18*mm

    draw_header(c, W, H, colors, "DEVIS", numero, now, cfg=cfg)

    # Client band
    y = H - 63*mm
    client_info = {
        "nom": d.get("client_name") or d.get("client_nom") or "—",
        "adresse": d.get("adresse"), "ville": d.get("ville"),
        "telephone": d.get("telephone"), "matricule_fiscal": d.get("matricule_fiscal"),
    }
    _draw_client_block(c, W, y, client_info, co)

    # KPI band: dates only
    y_kpi = y - 18*mm
    kpis = [
        ("DATE",     now,                                co["DARK"]),
        ("VALIDITÉ", _fr_date(d.get("date_validite")),  co["DARK"]),
    ]
    bw = (W - 30*mm) / 2
    for i, (lbl, val, col) in enumerate(kpis):
        bx = 15*mm + i*bw
        c.setFillColor(co["LIGHT"]); c.roundRect(bx, y_kpi, bw - 3*mm, 14*mm, 3, fill=1, stroke=0)
        c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.4)
        c.roundRect(bx, y_kpi, bw - 3*mm, 14*mm, 3, fill=0, stroke=1)
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Bold", 7); c.drawString(bx + 3*mm, y_kpi + 10*mm, lbl)
        c.setFillColor(col); c.setFont("Helvetica-Bold", 11);       c.drawString(bx + 3*mm, y_kpi + 4*mm, val)

    y_cur = y_kpi - 12*mm

    # Section title
    c.setFillColor(co["RED"]); c.rect(15*mm, y_cur - 0.5*mm, 3*mm, 5*mm, fill=1, stroke=0)
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9); c.drawString(20*mm, y_cur, "LIGNES DE DEVIS")
    y_cur -= 10*mm

    y_cur = _draw_lines_table(c, W, y_cur, lignes, co, SAFE_Y, _new_page,
                              d.get("taux_tva") if d.get("taux_tva") is not None else cfg.get("tva_rate", 19),
                              sans_tva=float(d.get("montant_ht") or 0) > 0 and not float(d.get("montant_tva") or 0))

    # Totals
    if y_cur < 80*mm: y_cur = _new_page()
    y_cur -= 10*mm
    totals = {
        "montant_ht":    float(d.get("montant_ht") or 0),
        "montant_fodec": float(d.get("montant_fodec") or 0),
        "taux_tva":      float(d["taux_tva"]) if d.get("taux_tva") is not None else float(cfg.get("tva_rate", 19)),
        "montant_tva":   float(d.get("montant_tva") or 0),
        "timbre":        float(d.get("timbre") or 0),
        "montant_ttc":   float(d.get("montant_ttc") or 0),
        "tva_recap":     _doc_recap(d, lignes, cfg),
    }
    y_cur = _draw_totals_block(c, W, y_cur, totals, cfg, co)
    y_cur = _draw_mention(c, W, y_cur, db, d, co)

    # Amount in words
    try:
        lettres = montant_en_toutes_lettres_fr(totals["montant_ttc"])
        y_cur = _draw_lettres(c, W, y_cur, f"Arrêtée la présente offre à la somme de : {lettres}", co)
    except Exception:
        swallow()

    y_cur = _draw_notes(c, y_cur, d.get("notes"), co)
    _draw_signature(c, W, y_cur, co)
    _footer()
    c.save(); buf.seek(0)
    return StreamingResponse(io.BytesIO(buf.read()), media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{numero}.pdf"'})


# ════════════════════════════════════════════════════════════════
#  PDF — COMMANDE CLIENT
# ════════════════════════════════════════════════════════════════

@router_cmd.get("/{cmd_id}/pdf")
def get_commande_pdf(cmd_id: int, user=Depends(require_pdf_roles(SALES_ROLES)), db=Depends(get_db)):
    cc = q(db, """
        SELECT cc.*, COALESCE(c.nom, cc.client_nom) AS client_name,
               c.adresse, c.ville, c.telephone, c.matricule_fiscal,
               dv.numero AS devis_numero
        FROM commandes_client cc
        LEFT JOIN clients c ON c.id = cc.client_id
        LEFT JOIN devis dv  ON dv.id = cc.devis_id
        WHERE cc.id = %s
    """, (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    cc = serialize(cc)
    lignes = serialize(q(db, "SELECT * FROM commande_client_lignes WHERE commande_id=%s ORDER BY id", (cmd_id,))) or []

    cfg, s = _load_cfg(db)
    co = _pdf_colors(cfg)
    W, H = A4
    buf = io.BytesIO()
    now = _fr_date(cc.get("date_commande")) if cc.get("date_commande") else datetime.now().strftime("%d/%m/%Y")
    numero = cc["numero"]

    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"Commande {numero}")
    c.setAuthor(s["nom"])
    c.setSubject("Commande client — SOFEM MES")

    FOOTER_H = 14*mm
    SAFE_Y   = FOOTER_H + 30*mm
    page_num = [1]

    def _footer(): draw_footer(c, W, colors, numero, now, s["nom"], s["tag"], s["addr"], s["ville"], s["web"], s["mf"], s["pied"])
    def _new_page():
        _footer(); c.showPage(); page_num[0] += 1
        c.setFillColor(co["LIGHT"]); c.rect(0, H - 12*mm, W, 12*mm, fill=1, stroke=0)
        c.setFillColor(co["RED"]);   c.rect(0, H - 13*mm, W, 1*mm,  fill=1, stroke=0)
        c.setFillColor(co["DARK"]);  c.setFont("Helvetica-Bold", 9)
        c.drawString(15*mm, H - 8*mm, f"{s['nom']}  ·  COMMANDE {numero}  (suite)")
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 7)
        c.drawRightString(W - 15*mm, H - 8*mm, f"Page {page_num[0]}")
        return H - 18*mm

    draw_header(c, W, H, colors, "COMMANDE", numero, now, cfg=cfg)

    # Client band
    y = H - 63*mm
    client_info = {
        "nom": cc.get("client_name") or cc.get("client_nom") or "—",
        "adresse": cc.get("adresse"), "ville": cc.get("ville"),
        "telephone": cc.get("telephone"), "matricule_fiscal": cc.get("matricule_fiscal"),
    }
    _draw_client_block(c, W, y, client_info, co)

    # KPI band
    y_kpi = y - 18*mm
    cmd_statut_labels = {"CONFIRMEE": "Confirmée", "EN_PRODUCTION": "En production",
                         "LIVREE": "Livrée", "FACTUREE": "Facturée", "ANNULEE": "Annulée"}
    devis_ref = cc.get("devis_numero") or "—"
    livraison = _fr_date(cc.get("date_livraison_prevue"))
    kpis = [
        ("DATE COMMANDE", now,                                                             co["DARK"]),
        ("LIVRAISON PRÉVUE", livraison,                                                    co["DARK"]),
        ("DEVIS REF.",    devis_ref,                                                       co["GRAY"]),
    ]
    bw = (W - 30*mm) / 3
    for i, (lbl, val, col) in enumerate(kpis):
        bx = 15*mm + i*bw
        c.setFillColor(co["LIGHT"]); c.roundRect(bx, y_kpi, bw - 3*mm, 14*mm, 3, fill=1, stroke=0)
        c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.4)
        c.roundRect(bx, y_kpi, bw - 3*mm, 14*mm, 3, fill=0, stroke=1)
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Bold", 7); c.drawString(bx + 3*mm, y_kpi + 10*mm, lbl)
        c.setFillColor(col); c.setFont("Helvetica-Bold", 11 if len(val) < 15 else 9); c.drawString(bx + 3*mm, y_kpi + 4*mm, val)

    # Statut badge line
    statut_lbl = cmd_statut_labels.get(cc.get("statut", ""), cc.get("statut", "—"))
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8)
    c.drawRightString(W - 15*mm, y_kpi + 4*mm, f"Statut: {statut_lbl}")

    y_cur = y_kpi - 12*mm

    # Section title
    c.setFillColor(co["RED"]); c.rect(15*mm, y_cur - 0.5*mm, 3*mm, 5*mm, fill=1, stroke=0)
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9); c.drawString(20*mm, y_cur, "LIGNES DE COMMANDE")
    y_cur -= 10*mm

    y_cur = _draw_lines_table(c, W, y_cur, lignes, co, SAFE_Y, _new_page,
                              cc.get("taux_tva") if cc.get("taux_tva") is not None else cfg.get("tva_rate", 19),
                              sans_tva=float(cc.get("montant_ht") or 0) > 0 and not float(cc.get("montant_tva") or 0))

    # Totals
    if y_cur < 80*mm: y_cur = _new_page()
    y_cur -= 10*mm
    totals = {
        "montant_ht":    float(cc.get("montant_ht") or 0),
        "montant_fodec": float(cc.get("montant_fodec") or 0),
        "taux_tva":      float(cc["taux_tva"]) if cc.get("taux_tva") is not None else float(cfg.get("tva_rate", 19)),
        "montant_tva":   float(cc.get("montant_tva") or 0),
        "timbre":        float(cc.get("timbre") or 0),
        "montant_ttc":   float(cc.get("montant_ttc") or 0),
        "tva_recap":     _doc_recap(cc, lignes, cfg),
    }
    y_cur = _draw_totals_block(c, W, y_cur, totals, cfg, co)
    y_cur = _draw_mention(c, W, y_cur, db, cc, co)

    try:
        lettres = montant_en_toutes_lettres_fr(totals["montant_ttc"])
        y_cur = _draw_lettres(c, W, y_cur, f"Arrêtée la présente commande à la somme de : {lettres}", co)
    except Exception:
        swallow()

    y_cur = _draw_notes(c, y_cur, cc.get("notes"), co)
    _draw_signature(c, W, y_cur, co)
    _footer()
    c.save(); buf.seek(0)
    return StreamingResponse(io.BytesIO(buf.read()), media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{numero}.pdf"'})


# ════════════════════════════════════════════════════════════════
#  PDF PREVIEW of an unsaved quote / order (nothing is stored)
# ════════════════════════════════════════════════════════════════

PREVIEW_NUMERO = "APERÇU"


@router.post("/preview/pdf", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def preview_devis_pdf(data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Render the quote being typed exactly as it will print, without saving it."""
    def run():
        head = create_devis(data, request, user=user, db=db)
        exe(db, "UPDATE devis SET numero=%s WHERE id=%s", (PREVIEW_NUMERO, head["id"]))
        return get_devis_pdf(head["id"], user=user, db=db)
    return preview_rollback(db, run)


@router_cmd.post("/preview/pdf", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def preview_commande_pdf(data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    def run():
        head = create_commande(data, request, user=user, db=db)
        exe(db, "UPDATE commandes_client SET numero=%s WHERE id=%s", (PREVIEW_NUMERO, head["id"]))
        return get_commande_pdf(head["id"], user=user, db=db)
    return preview_rollback(db, run)


# ════════════════════════════════════════════════════════════════
#  PDF — FACTURE PROFORMA (from a quote or a customer order)
# ════════════════════════════════════════════════════════════════

def _proforma_response(db, doc, lignes, ref, date_doc):
    from pdf_branding import apply_template
    from pdf_facture import proforma_from, render
    if not lignes:
        raise HTTPException(400, "Document sans lignes")
    cfg, s = _load_cfg(db)
    cfg = apply_template(db, cfg, client_id=doc.get("client_id"))
    mention = None
    if doc.get("client_id"):
        from fiscal import client_regime
        mention = client_regime(db, doc["client_id"], date_doc, strict=False).get("mention")
    f = proforma_from(doc, lignes, ref, date_doc, _rates(cfg)[1], mention)
    buf = render(f, cfg, s)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="{f["numero"]}.pdf"'})


_LINES_WITH_CODE = """SELECT l.*, p.code AS produit_code, p.unite FROM {table} l
                      LEFT JOIN produits p ON p.id = l.produit_id WHERE l.{col}=%s ORDER BY l.id"""


@router.get("/{devis_id}/proforma/pdf")
def get_devis_proforma_pdf(devis_id: int, user=Depends(require_pdf_roles(SALES_ROLES)), db=Depends(get_db)):
    """The quote printed as a pro-forma invoice (nothing is recorded)."""
    d = q(db, """SELECT d.*, COALESCE(c.nom, d.client_nom) AS client_name,
                        c.adresse, c.ville, c.pays, c.telephone, c.matricule_fiscal
                 FROM devis d LEFT JOIN clients c ON c.id = d.client_id WHERE d.id = %s""",
          (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    d = serialize(d)
    lignes = serialize(q(db, _LINES_WITH_CODE.format(table="devis_lignes", col="devis_id"), (devis_id,))) or []
    return _proforma_response(db, d, lignes, f"Devis : {d['numero']}", d.get("date_devis"))


@router_cmd.get("/{cmd_id}/proforma/pdf")
def get_commande_proforma_pdf(cmd_id: int, user=Depends(require_pdf_roles(SALES_ROLES)), db=Depends(get_db)):
    """The customer order printed as a pro-forma invoice (nothing is recorded)."""
    cc = q(db, """SELECT cc.*, COALESCE(c.nom, cc.client_nom) AS client_name,
                         c.adresse, c.ville, c.telephone, c.matricule_fiscal
                  FROM commandes_client cc LEFT JOIN clients c ON c.id = cc.client_id WHERE cc.id = %s""",
           (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    cc = serialize(cc)
    lignes = serialize(q(db, _LINES_WITH_CODE.format(table="commande_client_lignes", col="commande_id"), (cmd_id,))) or []
    return _proforma_response(db, cc, lignes, f"Commande : {cc['numero']}", cc.get("date_commande"))
