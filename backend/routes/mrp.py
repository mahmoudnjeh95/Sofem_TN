"""
MRP — Material Requirements Planning (planning worktable).

Quantity-based net-requirements calculation (no time buckets yet):

    net = on_hand + incoming − reserved
    if net < reorder_point  →  suggest a purchase requisition for the deficit,
                               rounded up to a multiple of reorder_qty (lot size)

Read-only and additive: it produces *suggestions* only. Converting a suggestion
into a real demande d'achat (DA) is a later slice. Demand = active OF bills of
material (already exploded per OF); supply = open purchase-order lines.
"""
import logging
import math
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, serialize, temp_numero, finalize_number, log_activity, transaction, atomic
from auth import require_any_role, require_roles_decorator, get_current_user

logger = logging.getLogger("sofem-mrp")
router = APIRouter(prefix="/api/mrp", tags=["mrp"])

DA_ROLES = ["ADMIN", "MANAGER", "WAREHOUSE_MANAGER", "CHEF_ATELIER"]

EPS = 0.001
_OF_DONE = ("TERMINE", "TERMINEE", "ANNULE", "ANNULEE", "CANCELLED", "COMPLETED", "LIVRE")
_BC_OPEN = ("DRAFT", "ENVOYE")
# Purchase requests asked for but not yet turned into an order (an ORDERED request is
# already counted through its order's lines).
_DA_OPEN = ("DRAFT", "PENDING", "EN_ATTENTE", "APPROVED")

_SQL = f"""
    SELECT m.id, m.code, m.nom, m.unite,
           COALESCE(m.stock_actuel, 0)   AS on_hand,
           COALESCE(m.reorder_point, 0)  AS reorder_point,
           COALESCE(m.stock_minimum, 0)  AS stock_minimum,
           COALESCE(m.reorder_qty, 0)    AS reorder_qty,
           -- supplier to reorder from: the main one on the material, else the supplier of the last
           -- (non-cancelled) purchase order line, else the free-text supplier of the material sheet
           COALESCE(sp.fournisseur_id, sl.fournisseur_id) AS fournisseur_id,
           COALESCE(sp.nom, sl.nom, NULLIF(m.fournisseur, '')) AS fournisseur_nom,
           CASE WHEN sp.fournisseur_id IS NOT NULL THEN 'PRINCIPAL' WHEN sl.fournisseur_id IS NOT NULL THEN 'DERNIER_BC'
                WHEN NULLIF(m.fournisseur, '') IS NOT NULL THEN 'FICHE' END AS fournisseur_source,
           -- still to be taken out of stock: an OF whose material already left the stock at
           -- start (SORTIE movement) is already in on_hand, it must not be counted twice
           COALESCE((SELECT SUM(GREATEST(ob.quantite_planifiee - COALESCE((
                         SELECT SUM(ms.quantite) FROM mouvements_stock ms
                         WHERE ms.of_id = o.id AND ms.materiau_id = ob.materiau_id AND ms.type = 'SORTIE'), 0), 0))
                     FROM of_bom ob
                     JOIN ordres_fabrication o ON o.id = ob.of_id
                     WHERE ob.materiau_id = m.id AND o.statut NOT IN {_OF_DONE}), 0) AS reserved,
           COALESCE((SELECT SUM(bl.quantite) FROM bc_lignes bl
                     JOIN bons_commande bc ON bc.id = bl.bc_id
                     WHERE bl.materiau_id = m.id AND bc.statut IN {_BC_OPEN}), 0) AS incoming,
           COALESCE((SELECT SUM(da.quantite) FROM demandes_achat da
                     WHERE da.materiau_id = m.id AND da.statut IN {_DA_OPEN}), 0) AS requested
    FROM materiaux m
    LEFT JOIN LATERAL (SELECT f.id AS fournisseur_id, f.nom FROM materiau_fournisseurs mf
                       JOIN fournisseurs f ON f.id = mf.fournisseur_id
                       WHERE mf.materiau_id = m.id AND mf.principal ORDER BY mf.id LIMIT 1) sp ON TRUE
    LEFT JOIN LATERAL (SELECT f.id AS fournisseur_id, f.nom FROM bc_lignes bl
                       JOIN bons_commande bc ON bc.id = bl.bc_id
                       JOIN fournisseurs f ON f.id = bc.fournisseur_id
                       WHERE bl.materiau_id = m.id AND bc.statut NOT IN ('ANNULE', 'CANCELLED')
                       ORDER BY bc.date_commande DESC NULLS LAST, bc.id DESC LIMIT 1) sl ON TRUE
    WHERE m.actif = TRUE ORDER BY m.nom
"""


def _plan_row(r):
    on_hand = float(r.get("on_hand") or 0)
    reserved = float(r.get("reserved") or 0)
    incoming = float(r.get("incoming") or 0)
    requested = float(r.get("requested") or 0)   # open purchase requests: already asked for
    # No reorder point set: the minimum stock is the threshold, as on the stock screens.
    rop = float(r.get("reorder_point") or 0) or float(r.get("stock_minimum") or 0)
    roq = float(r.get("reorder_qty") or 0)
    net = round(on_hand + incoming + requested - reserved, 3)
    # Trigger: net falls below the reorder point (or below zero when no ROP set).
    deficit = round(rop - net, 3)
    suggested = 0.0
    if deficit > EPS:
        suggested = math.ceil(deficit / roq) * roq if roq > EPS else deficit
        suggested = round(suggested, 3)
    return {
        "id": r["id"], "code": r.get("code"), "nom": r.get("nom"), "unite": r.get("unite"),
        "on_hand": round(on_hand, 3), "reserved": round(reserved, 3), "incoming": round(incoming, 3),
        "requested": round(requested, 3),
        "reorder_point": round(rop, 3), "reorder_qty": round(roq, 3), "net": net,
        "fournisseur_id": r.get("fournisseur_id"), "fournisseur_nom": r.get("fournisseur_nom"),
        "fournisseur_source": r.get("fournisseur_source"),
        "suggested_qty": suggested, "action": "PURCHASE" if suggested > EPS else None,
    }


@router.get("/run", dependencies=[Depends(require_any_role)])
def run(include_ok: bool = False, db=Depends(get_db)):
    """Run the MRP calc. By default returns only materials needing a purchase."""
    rows = serialize(q(db, _SQL))
    rows = [rows] if isinstance(rows, dict) else (rows or [])
    plan = [_plan_row(r) for r in rows]
    suggestions = [p for p in plan if p["action"]]
    result = plan if include_ok else suggestions
    return {
        "rows": result,
        "nb_suggestions": len(suggestions),
        "total_materials": len(plan),
    }


def _create_da(db, user, materiau_id, quantite, fournisseur_id=None, notes=None):
    """Create one demande d'achat from an MRP suggestion (1 DA = 1 material)."""
    mat = q(db, "SELECT nom, unite FROM materiaux WHERE id=%s", (materiau_id,), fetch_one=True)
    if not mat:
        raise HTTPException(404, f"Matériau {materiau_id} introuvable")
    try:
        qty = round(float(quantite or 0), 3)
    except (TypeError, ValueError):
        qty = 0
    if qty <= 0:
        raise HTTPException(400, "Quantité invalide")
    tmp = temp_numero("DA", db)
    row = q(db, """
        INSERT INTO demandes_achat
          (numero, materiau_id, fournisseur_id, description, objet, quantite, unite, urgence, notes, demandeur_id)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id
    """, (tmp, materiau_id, fournisseur_id, mat.get("nom"), "Réapprovisionnement (MRP)",
          qty, mat.get("unite"), "NORMALE", notes or "Généré depuis le calcul MRP",
          user.get("id")), fetch_one=True)
    da_id = row["id"]
    numero = finalize_number(db, "demandes_achat", "numero", da_id, "DA", datetime.now().year)
    log_activity(db, "CREATE", "DA", da_id, numero, user.get("id"),
                 f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 changes_summary=f"DA {numero} créée (MRP) — {mat.get('nom')} ×{qty}")
    return {"id": da_id, "numero": numero, "materiau_id": materiau_id, "quantite": qty}


@router.post("/create-da", dependencies=[Depends(require_roles_decorator(DA_ROLES))], status_code=201)
@atomic
def create_da_from_suggestion(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Turn a single MRP suggestion into a demande d'achat."""
    return _create_da(db, user, data.get("materiau_id"), data.get("quantite"),
                      data.get("fournisseur_id") or None, data.get("notes"))


@router.post("/create-da-bulk", dependencies=[Depends(require_roles_decorator(DA_ROLES))], status_code=201)
def create_da_bulk(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Create a DA for each line (used by 'créer toutes les DA')."""
    created = []
    for l in (data.get("lines") or []):
        try:
            # One transaction per DA: a skipped/failed line leaves no half-written DA behind.
            with transaction(db):
                created.append(_create_da(db, user, l.get("materiau_id"), l.get("quantite"),
                                          l.get("fournisseur_id") or None, l.get("notes")))
        except HTTPException as e:
            logger.warning(f"MRP bulk DA skipped materiau {l.get('materiau_id')}: {e.detail}")
    return {"created": len(created), "das": created}
