"""Sales document chain: quote → customer order → delivery notes → invoices.

GET /api/document-chain/{kind}/{id}, kind in devis | commande | bl | facture.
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
        fac = _one(db, "SELECT id, of_id FROM factures WHERE id=%s", (doc_id,))
        if not fac:
            raise HTTPException(404, "Facture introuvable")
        r = _one(db, "SELECT commande_id FROM bons_livraison WHERE facture_id=%s AND commande_id IS NOT NULL LIMIT 1", (doc_id,))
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
            ORDER BY f.id""", (commande["id"], commande["id"]))
        commande.pop("devis_id", None)
    elif not factures and bls:
        ids = sorted({b["facture_id"] for b in bls if b.get("facture_id")})
        if ids:
            factures = _rows(db, "SELECT id, numero, statut FROM factures WHERE id = ANY(%s) ORDER BY id", (ids,))
    for b in bls:
        b.pop("facture_id", None)

    live = [f for f in factures if f.get("statut") != "ANNULEE"]
    return {
        "devis": devis,
        "commande": commande,
        "bls": bls,
        "factures": factures,
        "paye": bool(live) and all(f.get("statut") == "PAYEE" for f in live),
    }
