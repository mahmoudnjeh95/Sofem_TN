"""Sales document chain: quote → customer order → delivery notes → invoices.

GET /api/document-chain/{kind}/{id}, kind in devis | commande | bl | facture.
GET /api/document-chain/achat/{kind}/{id} does the same for purchasing documents.
Used by the document-flow bar shown at the top of each sales document. Read-only.
"""

from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, serialize
from auth import require_roles_decorator

router = APIRouter(prefix="/api/document-chain", tags=["document-chain"])

# Same roles as quotes, customer orders and invoices (routes/devis.py, routes/factures.py).
SALES_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
KINDS = {"devis", "commande", "bl", "facture"}


def _rows(db, sql, params):
    return [serialize(r) for r in (q(db, sql, params) or [])]


def _one(db, sql, params):
    r = q(db, sql, params, fetch_one=True)
    return serialize(r) if r else None


@router.get("/{kind}/{doc_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def get_document_chain(kind: str, doc_id: int, db=Depends(get_db)):
    if kind not in KINDS:
        raise HTTPException(400, "Type de document inconnu")

    devis = commande = None
    bls: list = []
    factures: list = []

    # 1. Find the customer order the document belongs to (if any).
    commande_id = None
    if kind == "devis":
        devis = _one(db, "SELECT id, numero, statut FROM devis WHERE id=%s", (doc_id,))
        if not devis:
            raise HTTPException(404, "Devis introuvable")
        r = _one(db, """SELECT id FROM commandes_client WHERE devis_id=%s
                        ORDER BY (statut='ANNULEE'), id DESC LIMIT 1""", (doc_id,))
        commande_id = r["id"] if r else None
    elif kind == "commande":
        commande_id = doc_id
    elif kind == "bl":
        bl = _one(db, "SELECT id, commande_id FROM bons_livraison WHERE id=%s", (doc_id,))
        if not bl:
            raise HTTPException(404, "BL introuvable")
        commande_id = bl.get("commande_id")
        if not commande_id:
            bls = _rows(db, "SELECT id, numero, statut, facture_id FROM bons_livraison WHERE id=%s", (doc_id,))
    else:
        fac = _one(db, "SELECT id, of_id, commande_id FROM factures WHERE id=%s", (doc_id,))
        if not fac:
            raise HTTPException(404, "Facture introuvable")
        # A down-payment invoice carries its order directly.
        r = {"commande_id": fac["commande_id"]} if fac.get("commande_id") else None
        r = r or _one(db, "SELECT commande_id FROM bons_livraison WHERE facture_id=%s AND commande_id IS NOT NULL LIMIT 1", (doc_id,))
        if not r and fac.get("of_id"):
            r = _one(db, "SELECT commande_id FROM ordres_fabrication WHERE id=%s", (fac["of_id"],))
        commande_id = r.get("commande_id") if r else None
        if not commande_id:
            bls = _rows(db, "SELECT id, numero, statut, facture_id FROM bons_livraison WHERE facture_id=%s ORDER BY id", (doc_id,))
            factures = _rows(db, "SELECT id, numero, statut FROM factures WHERE id=%s", (doc_id,))

    # 2. From the order, gather the quote, its delivery notes and their invoices.
    if commande_id:
        commande = _one(db, "SELECT id, numero, statut, devis_id FROM commandes_client WHERE id=%s", (commande_id,))
        if not commande and kind == "commande":
            raise HTTPException(404, "Commande introuvable")
    if commande:
        if not devis and commande.get("devis_id"):
            devis = _one(db, "SELECT id, numero, statut FROM devis WHERE id=%s", (commande["devis_id"],))
        bls = _rows(db, """SELECT id, numero, statut, facture_id FROM bons_livraison
                           WHERE commande_id=%s ORDER BY id""", (commande["id"],))
        factures = _rows(db, """
            SELECT DISTINCT f.id, f.numero, f.statut FROM factures f
            WHERE f.id IN (SELECT facture_id FROM bons_livraison WHERE commande_id=%s AND facture_id IS NOT NULL)
               OR f.of_id IN (SELECT id FROM ordres_fabrication WHERE commande_id=%s)
               OR f.commande_id = %s
            ORDER BY f.id""", (commande["id"], commande["id"], commande["id"]))
        commande.pop("devis_id", None)
    elif not factures and bls:
        ids = sorted({b["facture_id"] for b in bls if b.get("facture_id")})
        if ids:
            factures = _rows(db, "SELECT id, numero, statut FROM factures WHERE id = ANY(%s) ORDER BY id", (ids,))
    for b in bls:
        b.pop("facture_id", None)

    live = [f for f in factures if f.get("statut") != "ANNULEE"]
    paye = bool(live) and all(f.get("statut") == "PAYEE" for f in live)
    if paye and commande:
        # an order is settled only once it is fully invoiced (a paid down payment is not enough)
        r = _one(db, """SELECT cc.montant_ttc,
                               (SELECT COALESCE(SUM(montant_ttc), 0) FROM factures WHERE id = ANY(%s)) AS facture
                        FROM commandes_client cc WHERE cc.id=%s""", ([f["id"] for f in live], commande["id"]))
        paye = bool(r) and float(r["facture"] or 0) >= float(r["montant_ttc"] or 0) - 0.001
    return {
        "devis": devis,
        "commande": commande,
        "bls": bls,
        "factures": factures,
        "paye": paye,
    }


# ─── Purchasing chain ────────────────────────────────────────────────────────
# purchase request (DA) → request for quote (DP) → purchase order (BC)
#   → goods receipts (BR) → supplier invoices (FA) → paid.
# GET /api/document-chain/achat/{kind}/{id}, kind in da | dp | bc | br | fa.

# Same roles that may open purchase orders, receipts and supplier invoices (access_policy.py):
# supervisors and workshop chiefs see the request lists, not the purchasing documents.
PURCHASE_ROLES = ["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]
PURCHASE_KINDS = {
    "da": ("demandes_achat", "Demande d'achat introuvable"),
    "dp": ("demandes_prix", "Demande de prix introuvable"),
    "bc": ("bons_commande", "Bon de commande introuvable"),
    "br": ("bons_reception", "Bon de réception introuvable"),
    "fa": ("factures_achat", "Facture fournisseur introuvable"),
}


@router.get("/achat/{kind}/{doc_id}", dependencies=[Depends(require_roles_decorator(PURCHASE_ROLES))])
def get_purchase_chain(kind: str, doc_id: int, db=Depends(get_db)):
    if kind not in PURCHASE_KINDS:
        raise HTTPException(400, "Type de document inconnu")
    table, missing = PURCHASE_KINDS[kind]
    me = _one(db, f"SELECT id, numero, statut FROM {table} WHERE id=%s", (doc_id,))
    if not me:
        raise HTTPException(404, missing)

    # 1. The purchase orders this document belongs to.
    if kind == "da":
        # ordered directly, or through a price request (the link is then on the order line)
        bc_sql, bc_params = "da_id=%s OR id IN (SELECT bc_id FROM bc_lignes WHERE da_id=%s)", (doc_id, doc_id)
    elif kind == "dp":
        bc_sql, bc_params = "demande_prix_id=%s", (doc_id,)
    elif kind == "bc":
        bc_sql, bc_params = "id=%s", (doc_id,)
    elif kind == "br":
        bc_sql, bc_params = "id=(SELECT bc_id FROM bons_reception WHERE id=%s)", (doc_id,)
    else:
        bc_sql = "id=(SELECT bc_id FROM factures_achat WHERE id=%s) OR id IN (SELECT bc_id FROM bons_reception WHERE fa_id=%s)"
        bc_params = (doc_id, doc_id)
    bcs = _rows(db, f"SELECT id, numero, statut, da_id, demande_prix_id FROM bons_commande WHERE {bc_sql} ORDER BY id", bc_params)
    bc_ids = [b["id"] for b in bcs]

    # 2. Upstream (requests) and downstream (receipts, invoices) of those orders.
    by_line = _rows(db, "SELECT DISTINCT da_id FROM bc_lignes WHERE bc_id = ANY(%s) AND da_id IS NOT NULL", (bc_ids,)) if bc_ids else []
    da_ids = sorted({b["da_id"] for b in [*bcs, *by_line] if b.get("da_id")})
    dp_ids = sorted({b["demande_prix_id"] for b in bcs if b.get("demande_prix_id")})
    # A price request not ordered yet is linked to its purchase requests by its lines.
    if kind == "dp":
        asked = _rows(db, "SELECT DISTINCT da_id FROM demande_prix_lignes WHERE dp_id=%s AND da_id IS NOT NULL", (doc_id,))
        da_ids = sorted({*da_ids, *(r["da_id"] for r in asked)})
    elif kind == "da":
        asked = _rows(db, """SELECT DISTINCT l.dp_id FROM demande_prix_lignes l JOIN demandes_prix d ON d.id = l.dp_id
                             WHERE l.da_id=%s AND d.statut <> 'ANNULEE'""", (doc_id,))
        dp_ids = sorted({*dp_ids, *(r["dp_id"] for r in asked)})
    das = _rows(db, "SELECT id, numero, statut FROM demandes_achat WHERE id = ANY(%s) ORDER BY id", (da_ids,)) if da_ids else []
    dps = _rows(db, "SELECT id, numero, statut FROM demandes_prix WHERE id = ANY(%s) ORDER BY id", (dp_ids,)) if dp_ids else []
    brs = _rows(db, "SELECT id, numero, statut FROM bons_reception WHERE bc_id = ANY(%s) ORDER BY id", (bc_ids,)) if bc_ids else []
    fas = _rows(db, """
        SELECT id, numero, statut FROM factures_achat
        WHERE bc_id = ANY(%s) OR id IN (SELECT fa_id FROM bons_reception WHERE bc_id = ANY(%s) AND fa_id IS NOT NULL)
        ORDER BY id""", (bc_ids, bc_ids)) if bc_ids else []

    # A document with no order yet (a fresh request, a direct supplier invoice…) still shows itself.
    groups = {"da": das, "dp": dps, "bc": bcs, "br": brs, "fa": fas}
    if not any(d["id"] == doc_id for d in groups[kind]):
        groups[kind].append(me)
    for b in bcs:
        b.pop("da_id", None)
        b.pop("demande_prix_id", None)

    live = [f for f in fas if f.get("statut") not in ("ANNULEE", "ANNULE")]
    return {
        "das": das, "dps": dps, "bcs": bcs, "brs": brs, "fas": fas,
        "paye": bool(live) and all(f.get("statut") == "PAYEE" for f in live),
    }
