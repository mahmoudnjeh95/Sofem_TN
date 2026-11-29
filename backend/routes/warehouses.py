"""
Stock foundation — warehouses, bins and the shared quant model.

Additive layer over the existing inventory: `materiaux.stock_actuel` remains the
running total, while `stock_quants` give a per-warehouse / per-bin / per-lot
breakdown that ATP, warehouse management and batch/serial traceability build on.
This module is read + master-data CRUD for now (no movement re-posting yet).
"""
import logging
from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize, log_activity, atomic
from auth import require_any_role, require_manager_or_admin, get_current_user

logger = logging.getLogger("sofem-warehouses")
router = APIRouter(prefix="/api/warehouses", tags=["warehouses"])


def _list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    return [rows] if isinstance(rows, dict) else (rows if isinstance(rows, list) else [])


@router.get("", dependencies=[Depends(require_any_role)])
def list_warehouses(db=Depends(get_db)):
    """Warehouses with bin count and total on-hand quantity."""
    return _list(q(db, """
        SELECT w.*,
               (SELECT COUNT(*) FROM bins b WHERE b.warehouse_id = w.id) AS nb_bins,
               COALESCE((SELECT SUM(quantity) FROM stock_quants q WHERE q.warehouse_id = w.id), 0) AS qte_totale
        FROM warehouses w ORDER BY w.is_default DESC, w.code
    """))


@router.post("", dependencies=[Depends(require_manager_or_admin)], status_code=201)
@atomic
def create_warehouse(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    code = (data.get("code") or "").strip().upper()
    nom = (data.get("nom") or "").strip()
    if not code or not nom:
        raise HTTPException(400, "Code et nom requis")
    if q(db, "SELECT 1 FROM warehouses WHERE code=%s", (code,), fetch_one=True):
        raise HTTPException(400, f"Entrepôt {code} existe déjà")
    is_default = bool(data.get("is_default"))
    if is_default:
        exe(db, "UPDATE warehouses SET is_default=FALSE WHERE is_default=TRUE")
    w = q(db, """INSERT INTO warehouses (code, nom, adresse, is_default)
                 VALUES (%s,%s,%s,%s) RETURNING *""",
          (code, nom, data.get("adresse"), is_default), fetch_one=True)
    log_activity(db, action="CREATE", entity_type="WAREHOUSE", entity_id=w["id"],
                 entity_numero=code, user_id=user.get("id"),
                 user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 user_role=user.get("role"), changes_summary=f"Entrepôt {code} créé")
    return serialize(w)


@router.get("/{wid}/bins", dependencies=[Depends(require_any_role)])
def list_bins(wid: int, db=Depends(get_db)):
    return _list(q(db, """
        SELECT b.*, COALESCE((SELECT SUM(quantity) FROM stock_quants q WHERE q.bin_id = b.id), 0) AS qte
        FROM bins b WHERE b.warehouse_id=%s ORDER BY b.zone NULLS LAST, b.code
    """, (wid,)))


@router.post("/{wid}/bins", dependencies=[Depends(require_manager_or_admin)], status_code=201)
def create_bin(wid: int, data: dict, db=Depends(get_db)):
    if not q(db, "SELECT 1 FROM warehouses WHERE id=%s", (wid,), fetch_one=True):
        raise HTTPException(404, "Entrepôt introuvable")
    code = (data.get("code") or "").strip().upper()
    if not code:
        raise HTTPException(400, "Code emplacement requis")
    if q(db, "SELECT 1 FROM bins WHERE warehouse_id=%s AND code=%s", (wid, code), fetch_one=True):
        raise HTTPException(400, f"Emplacement {code} existe déjà dans cet entrepôt")
    b = q(db, """INSERT INTO bins (warehouse_id, code, zone, description)
                 VALUES (%s,%s,%s,%s) RETURNING *""",
          (wid, code, (data.get("zone") or "").strip().upper() or None, data.get("description")),
          fetch_one=True)
    return serialize(b)


@router.get("/stock/by-material/{materiau_id}", dependencies=[Depends(require_any_role)])
def stock_by_material(materiau_id: int, db=Depends(get_db)):
    """On-hand breakdown for one material across warehouses / bins / lots."""
    rows = _list(q(db, """
        SELECT q.id, q.quantity, q.unit_cost, q.lot_number, q.serial_number, q.expires_at,
               w.code AS warehouse_code, w.nom AS warehouse_nom,
               b.code AS bin_code, b.zone AS bin_zone
        FROM stock_quants q
        JOIN warehouses w ON w.id = q.warehouse_id
        LEFT JOIN bins b ON b.id = q.bin_id
        WHERE q.materiau_id=%s AND q.quantity <> 0
        ORDER BY w.code, b.code
    """, (materiau_id,)))
    total = round(sum(float(r.get("quantity") or 0) for r in rows), 3)
    return {"quants": rows, "total": total}


EPS = 0.001


@router.post("/quants/transfer", dependencies=[Depends(require_any_role)], status_code=201)
@atomic
def transfer_quant(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Move quantity from one quant to another location/lot (total-neutral relocation).

    Reassigning a lot/serial = a transfer whose destination carries the new lot. The
    overall on-hand (materiaux.stock_actuel) is unchanged, so this never conflicts
    with the existing receipt/consumption flows — it only redistributes the breakdown.
    """
    src = q(db, "SELECT * FROM stock_quants WHERE id=%s", (data.get("quant_id"),), fetch_one=True)
    if not src:
        raise HTTPException(404, "Quant source introuvable")
    try:
        qty = round(float(data.get("quantity") or 0), 3)
    except (TypeError, ValueError):
        qty = 0
    if qty <= 0:
        raise HTTPException(400, "Quantité invalide")
    if qty > float(src["quantity"]) + EPS:
        raise HTTPException(400, f"Quantité demandée ({qty}) > disponible ({src['quantity']})")

    to_wh = data.get("to_warehouse_id") or src["warehouse_id"]
    to_bin = data.get("to_bin_id") if data.get("to_bin_id") not in ("", None) else None
    to_lot = (data.get("to_lot") or "").strip() or src.get("lot_number")
    to_serial = src.get("serial_number")
    if not q(db, "SELECT 1 FROM warehouses WHERE id=%s", (to_wh,), fetch_one=True):
        raise HTTPException(404, "Entrepôt destination introuvable")
    if to_bin and not q(db, "SELECT 1 FROM bins WHERE id=%s AND warehouse_id=%s", (to_bin, to_wh), fetch_one=True):
        raise HTTPException(400, "Emplacement destination invalide pour cet entrepôt")

    # Decrement source
    exe(db, "UPDATE stock_quants SET quantity = quantity - %s, updated_at=CURRENT_TIMESTAMP WHERE id=%s",
        (qty, src["id"]))
    # Upsert destination (IS NOT DISTINCT FROM matches NULL bin/lot/serial correctly)
    dest = q(db, """SELECT id FROM stock_quants
                    WHERE materiau_id=%s AND warehouse_id=%s
                      AND bin_id IS NOT DISTINCT FROM %s
                      AND lot_number IS NOT DISTINCT FROM %s
                      AND serial_number IS NOT DISTINCT FROM %s""",
             (src["materiau_id"], to_wh, to_bin, to_lot, to_serial), fetch_one=True)
    if dest:
        exe(db, "UPDATE stock_quants SET quantity = quantity + %s, updated_at=CURRENT_TIMESTAMP WHERE id=%s",
            (qty, dest["id"]))
    else:
        exe(db, """INSERT INTO stock_quants (materiau_id, warehouse_id, bin_id, lot_number,
                       serial_number, quantity, unit_cost) VALUES (%s,%s,%s,%s,%s,%s,%s)""",
            (src["materiau_id"], to_wh, to_bin, to_lot, to_serial, qty, src["unit_cost"]))

    move_type = "ASSIGN" if (to_lot and to_lot != src.get("lot_number")) else "TRANSFER"
    exe(db, """INSERT INTO stock_quant_moves (materiau_id, type, from_warehouse_id, from_bin_id,
                   from_lot, from_serial, to_warehouse_id, to_bin_id, to_lot, to_serial,
                   quantity, unit_cost, reference, user_id, user_nom)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
        (src["materiau_id"], move_type, src["warehouse_id"], src["bin_id"], src.get("lot_number"),
         src.get("serial_number"), to_wh, to_bin, to_lot, to_serial, qty, src["unit_cost"],
         (data.get("reference") or "").strip() or None, user.get("id"),
         f"{user.get('prenom','')} {user.get('nom','')}".strip()))
    # Clean up emptied source quant
    exe(db, "DELETE FROM stock_quants WHERE id=%s AND quantity <= %s", (src["id"], EPS))
    return {"ok": True, "type": move_type, "quantity": qty}


@router.get("/lots/trace", dependencies=[Depends(require_any_role)])
def trace_lot(lot: str, db=Depends(get_db)):
    """Where a lot currently sits + its relocation history (batch traceability)."""
    lot = (lot or "").strip()
    if not lot:
        raise HTTPException(400, "Numéro de lot requis")
    quants = _list(q(db, """
        SELECT q.quantity, q.unit_cost, q.expires_at, m.code AS materiau_code, m.nom AS materiau_nom,
               w.code AS warehouse_code, b.code AS bin_code, b.zone AS bin_zone
        FROM stock_quants q
        JOIN materiaux m ON m.id = q.materiau_id
        JOIN warehouses w ON w.id = q.warehouse_id
        LEFT JOIN bins b ON b.id = q.bin_id
        WHERE q.lot_number = %s AND q.quantity <> 0
        ORDER BY w.code, b.code
    """, (lot,)))
    moves = _list(q(db, """
        SELECT mv.type, mv.quantity, mv.created_at, mv.user_nom, mv.reference,
               m.code AS materiau_code,
               fw.code AS from_wh, fb.code AS from_bin, mv.from_lot,
               tw.code AS to_wh, tb.code AS to_bin, mv.to_lot
        FROM stock_quant_moves mv
        JOIN materiaux m ON m.id = mv.materiau_id
        LEFT JOIN warehouses fw ON fw.id = mv.from_warehouse_id
        LEFT JOIN bins fb ON fb.id = mv.from_bin_id
        LEFT JOIN warehouses tw ON tw.id = mv.to_warehouse_id
        LEFT JOIN bins tb ON tb.id = mv.to_bin_id
        WHERE mv.to_lot = %s OR mv.from_lot = %s
        ORDER BY mv.created_at DESC
    """, (lot, lot)))
    total = round(sum(float(r.get("quantity") or 0) for r in quants), 3)
    return {"lot": lot, "total_on_hand": total, "quants": quants, "moves": moves}


@router.get("/stock/overview", dependencies=[Depends(require_any_role)])
def stock_overview(warehouse_id: int = None, db=Depends(get_db)):
    """All on-hand quants joined with material + location names (warehouse view)."""
    sql = """
        SELECT q.id, m.code AS materiau_code, m.nom AS materiau_nom, m.unite,
               q.quantity, q.unit_cost, q.lot_number, q.serial_number,
               w.code AS warehouse_code, b.code AS bin_code, b.zone AS bin_zone
        FROM stock_quants q
        JOIN materiaux m ON m.id = q.materiau_id
        JOIN warehouses w ON w.id = q.warehouse_id
        LEFT JOIN bins b ON b.id = q.bin_id
        WHERE q.quantity <> 0
    """
    params = ()
    if warehouse_id:
        sql += " AND q.warehouse_id=%s"
        params = (warehouse_id,)
    sql += " ORDER BY w.code, m.nom"
    return _list(q(db, sql, params))
