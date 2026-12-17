"""
ATP — Available-To-Promise (material availability).

Combines on-hand stock with open demand (active OF bill-of-materials) and open
supply (purchase-order lines not yet received):

    available  = on_hand − reserved
    projected  = on_hand − reserved + incoming

Read-only and additive — purely aggregates existing tables. Used to answer
"can I promise this quantity?" at order / production entry.
"""
import logging
from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, serialize
from auth import require_any_role

logger = logging.getLogger("sofem-atp")
router = APIRouter(prefix="/api/atp", tags=["atp"])

# OF statuses that no longer reserve material (terminal). Mixed FR/EN exist in the
# codebase, so we exclude a broad set to avoid over-reserving.
_OF_DONE = ("TERMINE", "TERMINEE", "ANNULE", "ANNULEE", "CANCELLED", "COMPLETED", "LIVRE")
# BC statuses still expected to bring stock in.
_BC_OPEN = ("DRAFT", "ENVOYE")

_BASE = f"""
    SELECT m.id, m.code, m.nom, m.unite, m.stock_minimum,
           COALESCE(m.stock_actuel, 0) AS on_hand,
           -- material already taken out of stock for a started OF is not reserved again
           COALESCE((SELECT SUM(GREATEST(ob.quantite_planifiee - COALESCE((
                         SELECT SUM(ms.quantite) FROM mouvements_stock ms
                         WHERE ms.of_id = o.id AND ms.materiau_id = ob.materiau_id AND ms.type = 'SORTIE'), 0), 0))
                     FROM of_bom ob
                     JOIN ordres_fabrication o ON o.id = ob.of_id
                     WHERE ob.materiau_id = m.id
                       AND o.statut NOT IN {_OF_DONE}), 0) AS reserved,
           COALESCE((SELECT SUM(bl.quantite) FROM bc_lignes bl
                     JOIN bons_commande bc ON bc.id = bl.bc_id
                     WHERE bl.materiau_id = m.id
                       AND bc.statut IN {_BC_OPEN}), 0) AS incoming
    FROM materiaux m
"""


def _enrich(r):
    on_hand = float(r.get("on_hand") or 0)
    reserved = float(r.get("reserved") or 0)
    incoming = float(r.get("incoming") or 0)
    r["on_hand"] = round(on_hand, 3)
    r["reserved"] = round(reserved, 3)
    r["incoming"] = round(incoming, 3)
    r["available"] = round(on_hand - reserved, 3)
    r["projected"] = round(on_hand - reserved + incoming, 3)
    r["stock_minimum"] = float(r.get("stock_minimum") or 0) if r.get("stock_minimum") is not None else 0
    return r


@router.get("/overview", dependencies=[Depends(require_any_role)])
def overview(only_constrained: bool = False, db=Depends(get_db)):
    """Per-material availability. only_constrained=true → just the at-risk ones."""
    rows = serialize(q(db, _BASE + " WHERE m.actif = TRUE ORDER BY m.nom"))
    rows = [rows] if isinstance(rows, dict) else (rows or [])
    rows = [_enrich(r) for r in rows]
    if only_constrained:
        rows = [r for r in rows if r["available"] < 0 or r["projected"] < 0]
    return rows


@router.get("/check", dependencies=[Depends(require_any_role)])
def check(materiau_id: int, quantity: float = 0, db=Depends(get_db)):
    """Can we promise `quantity` of a material — now (available) and after incoming."""
    row = q(db, _BASE + " WHERE m.id = %s", (materiau_id,), fetch_one=True)
    if not row:
        raise HTTPException(404, "Matériau introuvable")
    r = _enrich(serialize(row))
    qty = float(quantity or 0)
    r["requested"] = round(qty, 3)
    r["can_promise_now"] = r["available"] >= qty - 0.001
    r["can_promise_projected"] = r["projected"] >= qty - 0.001
    r["shortfall"] = round(max(0.0, qty - r["available"]), 3)
    return r
