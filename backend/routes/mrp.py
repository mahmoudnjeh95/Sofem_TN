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
from fastapi import APIRouter, Depends
from database import get_db, q, serialize
from auth import require_any_role

logger = logging.getLogger("sofem-mrp")
router = APIRouter(prefix="/api/mrp", tags=["mrp"])

EPS = 0.001
_OF_DONE = ("TERMINE", "TERMINEE", "ANNULE", "ANNULEE", "CANCELLED", "COMPLETED", "LIVRE")
_BC_OPEN = ("DRAFT", "ENVOYE")

_SQL = f"""
    SELECT m.id, m.code, m.nom, m.unite,
           COALESCE(m.stock_actuel, 0)   AS on_hand,
           COALESCE(m.reorder_point, 0)  AS reorder_point,
           COALESCE(m.reorder_qty, 0)    AS reorder_qty,
           COALESCE((SELECT SUM(ob.quantite_planifiee) FROM of_bom ob
                     JOIN ordres_fabrication o ON o.id = ob.of_id
                     WHERE ob.materiau_id = m.id AND o.statut NOT IN {_OF_DONE}), 0) AS reserved,
           COALESCE((SELECT SUM(bl.quantite) FROM bc_lignes bl
                     JOIN bons_commande bc ON bc.id = bl.bc_id
                     WHERE bl.materiau_id = m.id AND bc.statut IN {_BC_OPEN}), 0) AS incoming
    FROM materiaux m WHERE m.actif = TRUE ORDER BY m.nom
"""


def _plan_row(r):
    on_hand = float(r.get("on_hand") or 0)
    reserved = float(r.get("reserved") or 0)
    incoming = float(r.get("incoming") or 0)
    rop = float(r.get("reorder_point") or 0)
    roq = float(r.get("reorder_qty") or 0)
    net = round(on_hand + incoming - reserved, 3)
    # Trigger: net falls below the reorder point (or below zero when no ROP set).
    deficit = round(rop - net, 3)
    suggested = 0.0
    if deficit > EPS:
        suggested = math.ceil(deficit / roq) * roq if roq > EPS else deficit
        suggested = round(suggested, 3)
    return {
        "id": r["id"], "code": r.get("code"), "nom": r.get("nom"), "unite": r.get("unite"),
        "on_hand": round(on_hand, 3), "reserved": round(reserved, 3), "incoming": round(incoming, 3),
        "reorder_point": round(rop, 3), "reorder_qty": round(roq, 3), "net": net,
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
