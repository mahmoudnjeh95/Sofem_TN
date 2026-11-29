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
import json
import logging
from datetime import datetime, timedelta, date

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from database import get_db, q, exe, serialize, temp_numero, log_activity, atomic
from auth import require_roles_decorator, get_current_user, get_pdf_user
from routes.settings import get_all_settings
from routes.facture import draw_header, draw_footer, montant_en_toutes_lettres_fr

logger = logging.getLogger("sofem-devis")
router = APIRouter(prefix="/api/devis", tags=["devis"])
router_cmd = APIRouter(prefix="/api/commandes-client", tags=["commandes-client"])

SALES_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
DEVIS_STATUTS = {"BROUILLON", "ENVOYE", "ACCEPTE", "REFUSE", "EXPIRE", "CONVERTI"}
CMD_STATUTS = {"CONFIRMEE", "EN_PRODUCTION", "LIVREE", "FACTUREE", "ANNULEE"}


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


def _compute_totals(ht, cfg):
    """Same math as the invoice generator: TVA on (HT + FODEC), plus timbre."""
    tva_rate, fodec_rate, timbre = _rates(cfg)
    ht = round(float(ht or 0), 3)
    fodec = round(ht * (fodec_rate / 100), 3)
    tva = round((ht + fodec) * (tva_rate / 100), 3)
    ttc = round(ht + fodec + tva + timbre, 3)
    return {
        "montant_ht": ht, "montant_fodec": fodec, "taux_tva": tva_rate,
        "montant_tva": tva, "timbre": timbre, "montant_ttc": ttc,
    }


def _clean_lignes(raw):
    """Normalise incoming line items and compute each line's HT."""
    out = []
    total_ht = 0.0
    for l in (raw or []):
        designation = (l.get("designation") or "").strip()
        if not designation:
            continue
        try:
            qte = float(l.get("quantite") or 0)
        except Exception:
            qte = 0.0
        try:
            pu = float(l.get("prix_unitaire_ht") or 0)
        except Exception:
            pu = 0.0
        montant = round(qte * pu, 3)
        total_ht += montant
        out.append({
            "produit_id": l.get("produit_id") or None,
            "designation": designation,
            "quantite": qte,
            "prix_unitaire_ht": pu,
            "montant_ht": montant,
            # Configure-to-order snapshot (pu already includes the variant delta).
            "variant_key": (l.get("variant_key") or None),
            "variant_selections": l.get("selections") or l.get("variant_selections") or None,
            "variant_price_delta": float(l.get("variant_price_delta") or 0),
        })
    return out, round(total_ht, 3)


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
                WHERE o.statut IN ('APPROVED','IN_PROGRESS','COMPLETED')), 0)              AS qty_started,
            COALESCE(SUM(COALESCE((
                SELECT COALESCE(SUM(CASE
                         WHEN bl.statut = 'LIVRE'         THEN COALESCE(bl.quantite_livree, bl.quantite, o.quantite)
                         WHEN bl.statut = 'LIVRE_PARTIEL' THEN COALESCE(bl.quantite_livree, 0)
                         ELSE 0 END), 0)
                FROM bons_livraison bl WHERE bl.of_id = o.id), 0)), 0)                     AS qty_delivered,
            COALESCE(SUM(o.quantite) FILTER (
                WHERE EXISTS (SELECT 1 FROM factures f
                              WHERE f.of_id = o.id AND f.statut <> 'ANNULEE')), 0)         AS qty_invoiced,
            COALESCE(SUM((SELECT COALESCE(SUM(f.montant_ttc), 0) FROM factures f
                          WHERE f.of_id = o.id AND f.statut <> 'ANNULEE')), 0)             AS invoiced_ttc,
            COALESCE(SUM((SELECT COALESCE(SUM(f.montant_paye), 0) FROM factures f
                          WHERE f.of_id = o.id AND f.statut <> 'ANNULEE')), 0)             AS paid_amount,
            MAX((SELECT MAX(bl.date_livraison) FROM bons_livraison bl
                 WHERE bl.of_id = o.id AND bl.statut IN ('LIVRE','LIVRE_PARTIEL')))        AS date_livraison_reelle,
            MAX((SELECT MAX(f.date_facture) FROM factures f
                 WHERE f.of_id = o.id AND f.statut <> 'ANNULEE'))                          AS date_facturation
        FROM ordres_fabrication o
        WHERE o.commande_id = cc.id AND o.statut <> 'CANCELLED'
    ) agg ON TRUE
    LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(cl.quantite), 0) AS qty_ordered
        FROM commande_client_lignes cl WHERE cl.commande_id = cc.id
    ) ord ON TRUE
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
                "(agg.qty_started + stk.qty_delivered) AS qty_started, "
                "(agg.qty_delivered + stk.qty_delivered) AS qty_delivered, "
                "(agg.qty_invoiced + stk.qty_invoiced) AS qty_invoiced, "
                "(agg.invoiced_ttc + stk.invoiced_ttc) AS invoiced_ttc, "
                "(agg.paid_amount + stk.paid_amount) AS paid_amount, "
                "GREATEST(agg.date_livraison_reelle, stk.date_livraison_reelle) AS date_livraison_reelle, "
                "GREATEST(agg.date_facturation, stk.date_facturation) AS date_facturation")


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
    if invoiced_ttc <= eps:
        paie = "NON_PAYE"
    elif paid_amount >= invoiced_ttc - eps:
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
    elif prod in ("EN_PRODUCTION", "PARTIELLEMENT_LIVRE"):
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
    total_ht = round(qte * pu, 3)
    cfg = get_all_settings(db)
    t = _compute_totals(total_ht, cfg)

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
    exe(db, """INSERT INTO commande_client_lignes (commande_id, produit_id, designation,
                quantite, prix_unitaire_ht, montant_ht) VALUES (%s,%s,%s,%s,%s,%s)""",
        (cmd_id, of.get("produit_id"), designation, qte, pu, total_ht))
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
        pass
    return cmd_id


def resync_commande_amount(db, commande_id):
    """Recompute an auto-generated (OF-first) order's amount from its linked OFs'
    current snapshot prices. Used when an OF that was unpriced at backfill time
    finally gets a price ("Définir prix"). Only touches auto_from_of orders so
    devis/manual orders keep their agreed amounts. Returns True if updated."""
    if not commande_id:
        return False
    cc = q(db, "SELECT id, auto_from_of FROM commandes_client WHERE id=%s", (commande_id,), fetch_one=True)
    if not cc or not cc.get("auto_from_of"):
        return False
    row = q(db, """
        SELECT COALESCE(SUM(o.quantite * COALESCE(o.produit_prix_snapshot, 0)), 0) AS ht
        FROM ordres_fabrication o
        WHERE o.commande_id = %s AND o.statut <> 'CANCELLED'
    """, (commande_id,), fetch_one=True)
    total_ht = round(float((row or {}).get("ht") or 0), 3)
    if total_ht <= 0:
        return False
    cfg = get_all_settings(db)
    t = _compute_totals(total_ht, cfg)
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
            exe(db, "UPDATE commande_client_lignes SET prix_unitaire_ht=%s, montant_ht=%s WHERE id=%s",
                (pu, round(qte * pu, 3), lignes[0]["id"]))
    return True


# ════════════════════════════════════════════════════════════════
#  DEVIS (quotations)
# ════════════════════════════════════════════════════════════════

@router.get("", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def list_devis(statut: str = None, client_id: int = None, search: str = None, db=Depends(get_db)):
    # Auto-expire: flip BROUILLON/ENVOYE devis whose validity date has passed
    exe(db, """
        UPDATE devis SET statut='EXPIRE', updated_at=CURRENT_TIMESTAMP
        WHERE statut IN ('BROUILLON','ENVOYE')
          AND date_validite IS NOT NULL
          AND date_validite < CURRENT_DATE
    """)
    query = """
        SELECT d.*, COALESCE(c.nom, d.client_nom, 'Inconnu') AS client_name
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
        params.extend([f"%{search}%", f"%{search}%"])
    query += " ORDER BY d.date_devis DESC, d.id DESC"
    return _serialize_list(q(db, query, params))


@router.get("/{devis_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def get_devis(devis_id: int, db=Depends(get_db)):
    d = q(db, """
        SELECT d.*, COALESCE(c.nom, d.client_nom, 'Inconnu') AS client_name
        FROM devis d LEFT JOIN clients c ON c.id = d.client_id WHERE d.id=%s
    """, (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    d = serialize(d)
    d["lignes"] = _serialize_list(q(db, "SELECT * FROM devis_lignes WHERE devis_id=%s ORDER BY id", (devis_id,)))
    return d


@router.post("", dependencies=[Depends(require_roles_decorator(SALES_ROLES))], status_code=201)
@atomic
def create_devis(data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    lignes, total_ht = _clean_lignes(data.get("lignes"))
    if not lignes:
        raise HTTPException(400, "Au moins une ligne est requise")
    cfg = get_all_settings(db)
    t = _compute_totals(total_ht, cfg)

    client_id = data.get("client_id") or None
    client_nom = data.get("client_nom")
    if client_id and not client_nom:
        c = q(db, "SELECT nom FROM clients WHERE id=%s", (client_id,), fetch_one=True)
        client_nom = c.get("nom") if c else None

    date_devis = data.get("date_devis") or date.today().isoformat()
    if data.get("date_validite"):
        date_validite = data["date_validite"]
    else:
        try:
            base = datetime.fromisoformat(str(date_devis)).date()
        except Exception:
            base = date.today()
        date_validite = (base + timedelta(days=30)).isoformat()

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
        exe(db, """INSERT INTO devis_lignes (devis_id, produit_id, designation, quantite, prix_unitaire_ht, montant_ht,
                       variant_key, variant_selections, variant_price_delta)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (devis_id, l["produit_id"], l["designation"], l["quantite"], l["prix_unitaire_ht"], l["montant_ht"],
             l.get("variant_key"),
             json.dumps(l["variant_selections"]) if l.get("variant_selections") else None,
             l.get("variant_price_delta") or 0))

    uid, unom, urole = _user_fields(user)
    log_activity(db, action="DEVIS_CREATE", entity_type="DEVIS", entity_id=devis_id,
                 entity_numero=numero, user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Devis {numero} créé — {t['montant_ttc']:.3f} TND TTC")
    return serialize(head)


@router.put("/{devis_id}/statut", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def update_devis_statut(devis_id: int, data: dict, request: Request,
                        user=Depends(get_current_user), db=Depends(get_db)):
    statut = (data.get("statut") or "").upper()
    if statut not in DEVIS_STATUTS:
        raise HTTPException(400, f"Statut invalide: {', '.join(sorted(DEVIS_STATUTS))}")
    d = q(db, "SELECT numero, statut FROM devis WHERE id=%s", (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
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
    d = q(db, "SELECT numero FROM devis WHERE id=%s", (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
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
    d = q(db, "SELECT * FROM devis WHERE id=%s", (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    # Idempotent: if already converted, return the existing sales order rather
    # than erroring — lets the "launch production" flow safely convert-or-get.
    if d["statut"] == "CONVERTI":
        existing = q(db, "SELECT * FROM commandes_client WHERE devis_id=%s ORDER BY id DESC LIMIT 1",
                     (devis_id,), fetch_one=True)
        if existing:
            return serialize(existing)
    lignes = q(db, "SELECT * FROM devis_lignes WHERE devis_id=%s ORDER BY id", (devis_id,)) or []

    numero = temp_numero("CMD", db)
    head = q(db, """
        INSERT INTO commandes_client (numero, devis_id, client_id, client_nom, date_commande,
            date_livraison_prevue, montant_ht, montant_fodec, taux_tva, montant_tva, timbre,
            montant_ttc, statut, notes, created_by)
        VALUES (%s,%s,%s,%s,CURRENT_DATE,%s,%s,%s,%s,%s,%s,%s,'CONFIRMEE',%s,%s) RETURNING *
    """, (numero, devis_id, d.get("client_id"), d.get("client_nom"),
          data.get("date_livraison_prevue"), d["montant_ht"], d["montant_fodec"],
          d["taux_tva"], d["montant_tva"], d["timbre"], d["montant_ttc"],
          data.get("notes", d.get("notes", "")), user.get("id")), fetch_one=True)
    cmd_id = head["id"]
    for l in lignes:
        exe(db, """INSERT INTO commande_client_lignes (commande_id, produit_id, designation, quantite, prix_unitaire_ht, montant_ht,
                       variant_key, variant_selections, variant_price_delta)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (cmd_id, l.get("produit_id"), l["designation"], l["quantite"], l["prix_unitaire_ht"], l["montant_ht"],
             l.get("variant_key"),
             json.dumps(l["variant_selections"]) if l.get("variant_selections") else None,
             l.get("variant_price_delta") or 0))

    exe(db, "UPDATE devis SET statut='CONVERTI', updated_at=CURRENT_TIMESTAMP WHERE id=%s", (devis_id,))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="DEVIS_CONVERT", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=numero, user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Commande {numero} créée depuis devis {d['numero']}")
    return serialize(head)


# ════════════════════════════════════════════════════════════════
#  COMMANDES CLIENT (sales orders)
# ════════════════════════════════════════════════════════════════

@router_cmd.get("", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def list_commandes(statut: str = None, client_id: int = None, search: str = None, db=Depends(get_db)):
    query = f"""
        SELECT cc.*, COALESCE(c.nom, cc.client_nom, 'Inconnu') AS client_name, dv.numero AS devis_numero,
               {_OF_AGG_COLS}
        FROM commandes_client cc
        LEFT JOIN clients c ON c.id = cc.client_id
        LEFT JOIN devis dv ON dv.id = cc.devis_id
        {_OF_AGG_SQL}
        WHERE 1=1
    """
    params = []
    if client_id:
        query += " AND cc.client_id=%s"; params.append(client_id)
    if search:
        query += " AND (cc.numero ILIKE %s OR COALESCE(c.nom,cc.client_nom) ILIKE %s)"
        params.extend([f"%{search}%", f"%{search}%"])
    query += " ORDER BY cc.date_commande DESC, cc.id DESC"
    rows = [_attach_statuses(r) for r in _serialize_list(q(db, query, params))]
    # Filter on the requested status against the derived dimensions, not the stored column
    if statut:
        s = statut.upper()
        rows = [r for r in rows if s in (r.get("statut_global"), r.get("statut_production"),
                                         r.get("statut_facturation"), r.get("statut_paiement"),
                                         r.get("statut"))]
    return rows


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
    cc["lignes"] = _serialize_list(q(db, "SELECT * FROM commande_client_lignes WHERE commande_id=%s ORDER BY id", (cmd_id,)))
    # Linked production orders, with their delivery / invoicing state (traceability view)
    cc["ordres_fabrication"] = _serialize_list(q(db, """
        SELECT o.id, o.numero, o.statut, o.quantite,
               (SELECT bl.numero FROM bons_livraison bl WHERE bl.of_id = o.id ORDER BY bl.id DESC LIMIT 1) AS bl_numero,
               (SELECT bl.statut FROM bons_livraison bl WHERE bl.of_id = o.id ORDER BY bl.id DESC LIMIT 1) AS bl_statut,
               (SELECT COALESCE(SUM(COALESCE(bl.quantite_livree, 0)), 0) FROM bons_livraison bl
                  WHERE bl.of_id = o.id AND bl.statut IN ('LIVRE','LIVRE_PARTIEL')) AS quantite_livree,
               (SELECT f.numero FROM factures f WHERE f.of_id = o.id AND f.statut <> 'ANNULEE' ORDER BY f.id DESC LIMIT 1) AS facture_numero,
               (SELECT f.statut FROM factures f WHERE f.of_id = o.id AND f.statut <> 'ANNULEE' ORDER BY f.id DESC LIMIT 1) AS facture_statut,
               EXISTS (SELECT 1 FROM factures f WHERE f.of_id = o.id AND f.statut <> 'ANNULEE') AS facture_emise
        FROM ordres_fabrication o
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
               OR f.id IN (SELECT bl.facture_id FROM bons_livraison bl WHERE bl.commande_id = %s))
        ORDER BY e.date_paiement DESC, e.id DESC
    """, (cmd_id, cmd_id)))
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
def create_commande(data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    lignes, total_ht = _clean_lignes(data.get("lignes"))
    if not lignes:
        raise HTTPException(400, "Au moins une ligne est requise")
    cfg = get_all_settings(db)
    t = _compute_totals(total_ht, cfg)
    client_id = data.get("client_id") or None
    client_nom = data.get("client_nom")
    if client_id and not client_nom:
        c = q(db, "SELECT nom FROM clients WHERE id=%s", (client_id,), fetch_one=True)
        client_nom = c.get("nom") if c else None

    numero = temp_numero("CMD", db)
    head = q(db, """
        INSERT INTO commandes_client (numero, devis_id, client_id, client_nom, date_commande,
            date_livraison_prevue, montant_ht, montant_fodec, taux_tva, montant_tva, timbre,
            montant_ttc, statut, notes, created_by)
        VALUES (%s,NULL,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'CONFIRMEE',%s,%s) RETURNING *
    """, (numero, client_id, client_nom, data.get("date_commande") or date.today().isoformat(),
          data.get("date_livraison_prevue"), t["montant_ht"], t["montant_fodec"], t["taux_tva"],
          t["montant_tva"], t["timbre"], t["montant_ttc"], data.get("notes", ""), user.get("id")),
        fetch_one=True)
    cmd_id = head["id"]
    for l in lignes:
        exe(db, """INSERT INTO commande_client_lignes (commande_id, produit_id, designation, quantite, prix_unitaire_ht, montant_ht,
                       variant_key, variant_selections, variant_price_delta)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (cmd_id, l["produit_id"], l["designation"], l["quantite"], l["prix_unitaire_ht"], l["montant_ht"],
             l.get("variant_key"),
             json.dumps(l["variant_selections"]) if l.get("variant_selections") else None,
             l.get("variant_price_delta") or 0))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="COMMANDE_CREATE", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=numero, user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Commande {numero} créée — {t['montant_ttc']:.3f} TND TTC")
    return serialize(head)


@router_cmd.post("/{cmd_id}/create-ofs", dependencies=[Depends(require_roles_decorator(SALES_ROLES))], status_code=201)
def create_ofs_from_commande(cmd_id: int, request: Request,
                             user=Depends(get_current_user), db=Depends(get_db)):
    """Launch production for a sales order: create one OF per order line, each
    linked back to this commande (commande_id). Closes the order→production loop
    for orders born from a devis. Only allowed when the order has no OF yet."""
    cc = q(db, "SELECT * FROM commandes_client WHERE id=%s", (cmd_id,), fetch_one=True)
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

    # Échéance des OF : date de livraison prévue de la commande, sinon +30 jours
    date_ech = cc.get("date_livraison_prevue")
    if hasattr(date_ech, "isoformat"):
        date_ech = date_ech.isoformat()
    if not date_ech:
        date_ech = (date.today() + timedelta(days=30)).isoformat()

    from models import OFCreate
    from routes.of.of import create_of

    created, skipped = [], []
    for l in lignes:
        pid = l.get("produit_id")
        if not pid:
            skipped.append(l.get("designation") or "ligne sans produit")
            continue
        try:
            qte = max(1, round(float(l.get("quantite") or 1)))
        except Exception:
            qte = 1
        of_in = OFCreate(
            produit_id=pid, quantite=qte, client_id=cc.get("client_id"),
            commande_id=cmd_id, date_echeance=str(date_ech),
            notes=f"Issu de la commande {cc.get('numero')}",
        )
        try:
            res = create_of(data=of_in, user=user, db=db, request=request)
            created.append(res.get("numero") if isinstance(res, dict) else None)
        except Exception as e:
            logger.warning(f"OF creation from CMD {cmd_id} line {l.get('id')} failed: {e}")
            skipped.append(l.get("designation") or f"produit #{pid}")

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
def update_commande_statut(cmd_id: int, data: dict, request: Request,
                           user=Depends(get_current_user), db=Depends(get_db)):
    statut = (data.get("statut") or "").upper()
    if statut not in CMD_STATUTS:
        raise HTTPException(400, f"Statut invalide: {', '.join(sorted(CMD_STATUTS))}")
    cc = q(db, "SELECT numero, statut FROM commandes_client WHERE id=%s", (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    exe(db, "UPDATE commandes_client SET statut=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s", (statut, cmd_id))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="COMMANDE_STATUT", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=cc["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Statut: {cc['statut']} → {statut}")
    return {"ok": True, "statut": statut}


@router_cmd.delete("/{cmd_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def delete_commande(cmd_id: int, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    cc = q(db, "SELECT numero FROM commandes_client WHERE id=%s", (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    exe(db, "DELETE FROM commandes_client WHERE id=%s", (cmd_id,))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="COMMANDE_DELETE", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=cc["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Commande {cc['numero']} supprimée")
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  PDF GENERATION — shared helpers
# ════════════════════════════════════════════════════════════════

def _pdf_colors():
    return {
        "RED":    colors.HexColor("#D42B2B"),
        "DARK":   colors.HexColor("#111111"),
        "GRAY":   colors.HexColor("#6B7280"),
        "LIGHT":  colors.HexColor("#F9FAFB"),
        "WHITE":  colors.white,
        "BORDER": colors.HexColor("#E5E7EB"),
        "GREEN":  colors.HexColor("#16a34a"),
    }


def _draw_client_block(c, W, y, cl, co):
    """Left panel = client info, right panel = document totals band."""
    c.setFillColor(co["LIGHT"]); c.rect(0, y, W, 22*mm, fill=1, stroke=0)
    c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.5)
    c.line(0, y, W, y); c.line(0, y + 22*mm, W, y + 22*mm)
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Bold", 7)
    c.drawString(15*mm, y + 18*mm, "CLIENT")
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 10)
    c.drawString(15*mm, y + 13*mm, str(cl.get("nom") or "—")[:40])
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 7.5)
    addr_parts = [p for p in [cl.get("adresse"), cl.get("ville")] if p]
    c.drawString(15*mm, y + 8*mm, " · ".join(addr_parts)[:55] if addr_parts else "—")
    mf = cl.get("matricule_fiscal") or cl.get("client_mf")
    tel = cl.get("telephone") or cl.get("client_tel")
    right_parts = [p for p in [f"MF: {mf}" if mf else None, f"Tél: {tel}" if tel else None] if p]
    c.drawString(15*mm, y + 4*mm, " · ".join(right_parts) if right_parts else "")


def _draw_lines_table(c, W, y_cur, lignes, co, SAFE_Y, new_page_fn):
    """Render line-items table; returns updated y_cur."""
    cols = [15*mm, 90*mm, 130*mm, 165*mm]
    hdrs = ["DÉSIGNATION", "QTÉ", "PRIX UNIT. HT", "TOTAL HT"]
    c.setFillColor(co["DARK"]); c.rect(15*mm, y_cur - 6*mm, W - 30*mm, 8*mm, fill=1, stroke=0)
    for i, h in enumerate(hdrs):
        c.setFillColor(co["WHITE"]); c.setFont("Helvetica-Bold", 7)
        c.drawString(cols[i] + 2*mm, y_cur - 3*mm, h)
    y_cur -= 6*mm
    for idx, l in enumerate(lignes):
        if y_cur < SAFE_Y:
            y_cur = new_page_fn()
            c.setFillColor(co["DARK"]); c.rect(15*mm, y_cur - 6*mm, W - 30*mm, 8*mm, fill=1, stroke=0)
            for i, h in enumerate(hdrs):
                c.setFillColor(co["WHITE"]); c.setFont("Helvetica-Bold", 7)
                c.drawString(cols[i] + 2*mm, y_cur - 3*mm, h)
            y_cur -= 6*mm
        rh = 8*mm; y_cur -= rh
        if idx % 2 == 0:
            c.setFillColor(co["LIGHT"]); c.rect(15*mm, y_cur, W - 30*mm, rh, fill=1, stroke=0)
        qte  = float(l.get("quantite") or 0)
        pu   = float(l.get("prix_unitaire_ht") or 0)
        tot  = round(qte * pu, 3)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
        c.drawString(cols[0] + 2*mm, y_cur + 2.5*mm, str(l.get("designation") or "—")[:50])
        c.drawString(cols[1] + 2*mm, y_cur + 2.5*mm, f"{qte:g}")
        c.drawString(cols[2] + 2*mm, y_cur + 2.5*mm, f"{pu:.3f} TND")
        c.setFont("Helvetica-Bold", 8)
        c.drawString(cols[3] + 2*mm, y_cur + 2.5*mm, f"{tot:.3f} TND")
        c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.3)
        c.line(15*mm, y_cur, W - 15*mm, y_cur)
    return y_cur


def _draw_totals_block(c, W, y_cur, totals, cfg, co):
    """Render the fiscal totals box (HT / Fodec / TVA / Timbre / TTC)."""
    bx = W - 85*mm
    fodec_rate = float(cfg.get("fodec_rate", 1))
    tva_rate   = float(cfg.get("tva_rate", 19))
    rows = [
        ("Total HT",              f"{totals['montant_ht']:.3f} TND",    co["LIGHT"], co["DARK"]),
        (f"Fodec ({fodec_rate:g}%)", f"{totals['montant_fodec']:.3f} TND", co["LIGHT"], co["GRAY"]),
        (f"TVA ({tva_rate:g}%)",     f"{totals['montant_tva']:.3f} TND",  co["LIGHT"], co["GRAY"]),
        ("Timbre",                f"{totals['timbre']:.3f} TND",         co["LIGHT"], co["GRAY"]),
        ("TOTAL TTC",             f"{totals['montant_ttc']:.3f} TND",    co["WHITE"], co["DARK"]),
    ]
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


def _draw_signature(c, W, y_cur, co):
    y_sig = y_cur - 14*mm
    c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.5)
    c.roundRect(W - 75*mm, y_sig - 22*mm, 60*mm, 22*mm, 3, fill=0, stroke=1)
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8)
    c.drawCentredString(W - 45*mm, y_sig - 6*mm, "Signature & Cachet")
    c.line(W - 70*mm, y_sig - 18*mm, W - 20*mm, y_sig - 18*mm)


def _load_cfg(db):
    cfg = get_all_settings(db)
    return cfg, {
        "nom":    cfg.get("societe_nom",       "SOFEM"),
        "tag":    cfg.get("societe_tagline",   "Partenaire des Briqueteries"),
        "addr":   cfg.get("societe_adresse",   "Route Sidi Salem 2.5KM"),
        "ville":  cfg.get("societe_ville",     "Sfax"),
        "tel":    cfg.get("societe_telephone", "+216 74 469 181"),
        "mf":     cfg.get("societe_mf",        "000000000/A/M/000"),
        "web":    cfg.get("societe_website",   "sofem-tn.com"),
        "pied":   cfg.get("pdf_pied_custom",   "SOFEM MES v6.0 · SMARTMOVE"),
    }


# ════════════════════════════════════════════════════════════════
#  PDF — DEVIS
# ════════════════════════════════════════════════════════════════

@router.get("/{devis_id}/pdf")
def get_devis_pdf(devis_id: int, user=Depends(get_pdf_user), db=Depends(get_db)):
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
    co = _pdf_colors()
    W, H = A4
    buf = io.BytesIO()
    now = datetime.now().strftime("%d / %m / %Y")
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

    draw_header(c, W, H, colors, "DEVIS", numero, now)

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
        ("DATE",     str(d.get("date_devis") or now)[:10],    co["DARK"]),
        ("VALIDITÉ", str(d.get("date_validite") or "—")[:10], co["DARK"]),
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

    y_cur = _draw_lines_table(c, W, y_cur, lignes, co, SAFE_Y, _new_page)

    # Totals
    if y_cur < 80*mm: y_cur = _new_page()
    y_cur -= 10*mm
    totals = {
        "montant_ht":    float(d.get("montant_ht") or 0),
        "montant_fodec": float(d.get("montant_fodec") or 0),
        "montant_tva":   float(d.get("montant_tva") or 0),
        "timbre":        float(d.get("timbre") or 0),
        "montant_ttc":   float(d.get("montant_ttc") or 0),
    }
    y_cur = _draw_totals_block(c, W, y_cur, totals, cfg, co)

    # Amount in words
    try:
        lettres = montant_en_toutes_lettres_fr(totals["montant_ttc"])
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9)
        c.drawString(15*mm, y_cur - 8*mm, f"Arrêtée la présente offre à la somme de: {lettres}")
        y_cur -= 12*mm
    except Exception:
        pass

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
def get_commande_pdf(cmd_id: int, user=Depends(get_pdf_user), db=Depends(get_db)):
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
    co = _pdf_colors()
    W, H = A4
    buf = io.BytesIO()
    now = datetime.now().strftime("%d / %m / %Y")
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

    draw_header(c, W, H, colors, "COMMANDE", numero, now)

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
    livraison = str(cc.get("date_livraison_prevue") or "—")[:10]
    kpis = [
        ("DATE COMMANDE", str(cc.get("date_commande") or now)[:10],                       co["DARK"]),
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

    y_cur = _draw_lines_table(c, W, y_cur, lignes, co, SAFE_Y, _new_page)

    # Totals
    if y_cur < 80*mm: y_cur = _new_page()
    y_cur -= 10*mm
    totals = {
        "montant_ht":    float(cc.get("montant_ht") or 0),
        "montant_fodec": float(cc.get("montant_fodec") or 0),
        "montant_tva":   float(cc.get("montant_tva") or 0),
        "timbre":        float(cc.get("timbre") or 0),
        "montant_ttc":   float(cc.get("montant_ttc") or 0),
    }
    y_cur = _draw_totals_block(c, W, y_cur, totals, cfg, co)

    try:
        lettres = montant_en_toutes_lettres_fr(totals["montant_ttc"])
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9)
        c.drawString(15*mm, y_cur - 8*mm, f"Arrêtée la présente commande à la somme de: {lettres}")
        y_cur -= 12*mm
    except Exception:
        pass

    y_cur = _draw_notes(c, y_cur, cc.get("notes"), co)
    _draw_signature(c, W, y_cur, co)
    _footer()
    c.save(); buf.seek(0)
    return StreamingResponse(io.BytesIO(buf.read()), media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{numero}.pdf"'})
