"""SOFEM MES v6.0 — OF BOM (per-OF material quantities)"""

from fastapi import APIRouter, Depends, HTTPException
from typing import List
from database import get_db, q, exe, serialize, atomic, log_activity
from auth import require_any_role, get_current_user
from routes.of.access import load_of_for
from models import BOMOverride
from routes.of import workflow_rules as rules

router = APIRouter(prefix="/api/of/{of_id}/bom", tags=["of-bom"])


@router.get("")
def get_of_bom(of_id: int, user=Depends(require_any_role), db=Depends(get_db)):
    load_of_for(db, of_id, user)
    return serialize(q(db, """
        SELECT ob.*, m.nom materiau_nom, m.code materiau_code,
               m.unite, m.stock_actuel, m.stock_minimum
        FROM of_bom ob JOIN materiaux m ON m.id = ob.materiau_id
        WHERE ob.of_id = %s ORDER BY m.nom
    """, (of_id,)))


@router.put("")
@atomic
def replace_of_bom(of_id: int, lines: List[BOMOverride],
                   user=Depends(get_current_user), db=Depends(get_db)):
    load_of_for(db, of_id, user, write=True)
    of = q(db, "SELECT id, numero, statut FROM ordres_fabrication WHERE id=%s FOR UPDATE", (of_id,), fetch_one=True)
    if of["statut"] in ("COMPLETED", "CANCELLED"):
        raise HTTPException(400, "Les matières d'un OF terminé ou annulé ne peuvent plus être modifiées")
    exe(db, "DELETE FROM of_bom WHERE of_id=%s", (of_id,))
    for b in lines:
        exe(db, """
            INSERT INTO of_bom (of_id,materiau_id,quantite_planifiee) VALUES (%s,%s,%s)
        """, (of_id, b.materiau_id, b.quantite_requise))
    moved = _sync_started_stock(db, of, user) if of["statut"] == "IN_PROGRESS" else []
    return {"message": f"BOM mis à jour — {len(lines)} ligne(s)", "mouvements": moved}


def _sync_started_stock(db, of, user):
    """Production has started, so its materials are already out of stock: make the stock
    follow the edited list. More (or a new material) goes out, less (or a removed one) comes back."""
    settings = rules.load_settings(db)
    if not rules.setting_on(settings, "stock_deduction_auto"):
        return []
    negatif_ok = rules.setting_on(settings, "stock_negatif_autorise")
    rows = q(db, """
        WITH planned AS (SELECT materiau_id, quantite_planifiee q FROM of_bom WHERE of_id=%s),
             taken AS (SELECT materiau_id,
                              SUM(CASE WHEN type='SORTIE' THEN quantite WHEN type='ENTREE' THEN -quantite ELSE 0 END) q
                       FROM mouvements_stock WHERE of_id=%s GROUP BY materiau_id)
        SELECT m.id, m.nom, m.unite, m.stock_actuel,
               COALESCE(p.q, 0) planned, COALESCE(t.q, 0) taken
        FROM materiaux m
        LEFT JOIN planned p ON p.materiau_id = m.id
        LEFT JOIN taken t ON t.materiau_id = m.id
        WHERE p.materiau_id IS NOT NULL OR t.materiau_id IS NOT NULL
        ORDER BY m.id
        FOR UPDATE OF m
    """, (of["id"], of["id"])) or []
    moved = []
    for r in rows:
        diff = round(float(r["planned"] or 0) - float(r["taken"] or 0), 3)
        if abs(diff) < 0.0005:
            continue
        avant = float(r["stock_actuel"] or 0)
        if diff > 0:
            typ, qte, apres = "SORTIE", diff, avant - diff
            if apres < 0 and not negatif_ok:
                raise HTTPException(400, f"Stock insuffisant pour « {r['nom']} » : "
                                         f"{f'{avant:g}'.replace('.', ',')} disponible(s), {f'{diff:g}'.replace('.', ',')} à sortir")
            motif = f"Sortie stock — matière ajoutée à l'OF {of['numero']} en cours"
        else:
            typ, qte, apres = "ENTREE", -diff, avant - diff
            motif = f"Retour stock — matière retirée de l'OF {of['numero']} en cours"
        exe(db, "UPDATE materiaux SET stock_actuel=%s WHERE id=%s", (apres, r["id"]))
        exe(db, """
            INSERT INTO mouvements_stock (materiau_id, of_id, type, quantite, stock_avant, stock_apres, motif)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (r["id"], of["id"], typ, qte, avant, apres, motif))
        moved.append({"materiau_nom": r["nom"], "type": typ, "quantite": qte, "unite": r.get("unite") or "pcs",
                      "stock_avant": avant, "stock_apres": apres})
    if moved:
        summary = "; ".join(f"{m['materiau_nom']} {'-' if m['type'] == 'SORTIE' else '+'}{m['quantite']:g}{m['unite']}" for m in moved)
        user = user if isinstance(user, dict) else {}
        log_activity(db, action="OF_MATERIALS_CHANGED_STOCK", entity_type="OF", entity_id=of["id"],
                     entity_numero=of["numero"], user_id=user.get("id"), user_email=user.get("email"),
                     user_role=user.get("role"), new_value={"mouvements": moved},
                     changes_summary=f"Matières modifiées en cours de production — {summary}"[:500],
                     reason="OF materials edited after start", application_module="stock_management")
    return moved


@router.post("", status_code=201)
def add_of_bom_line(of_id: int, data: BOMOverride,
                    user=Depends(get_current_user), db=Depends(get_db)):
    of = load_of_for(db, of_id, user, write=True)
    if of["statut"] in ("COMPLETED", "CANCELLED", "IN_PROGRESS"):
        raise HTTPException(400, "Modifiez les matières d'un OF en cours depuis la liste complète des matières")
    exe(db, """
        INSERT INTO of_bom (of_id,materiau_id,quantite_planifiee) VALUES (%s,%s,%s)
        ON CONFLICT (of_id, materiau_id) DO UPDATE SET quantite_planifiee=EXCLUDED.quantite_planifiee
    """, (of_id, data.materiau_id, data.quantite_requise))
    return {"message": "Ligne BOM ajoutée"}


@router.delete("/{mat_id}")
def delete_of_bom_line(of_id: int, mat_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    of = load_of_for(db, of_id, user, write=True)
    if of["statut"] in ("COMPLETED", "CANCELLED", "IN_PROGRESS"):
        raise HTTPException(400, "Modifiez les matières d'un OF en cours depuis la liste complète des matières")
    exe(db, "DELETE FROM of_bom WHERE of_id=%s AND materiau_id=%s", (of_id, mat_id))
    return {"message": "Ligne supprimée"}
