"""
Variant configuration — characteristics, values and the configurator.

A configurable product has characteristics (COULEUR, TAILLE…), each with allowed
values. Configuring = choosing one value per characteristic, which yields:
  - variant_key  : normalised "CODE=VALUE;…" (ties into pricing.variant_key)
  - price_delta  : sum of the chosen options' deltas
  - bom_extra    : option-driven components (ties into MRP / BOM explosion)

When a base_price is supplied, the configurator runs the pricing engine on
(base + delta) with the variant_key, so the whole chain is demonstrated end-to-end.
"""
import logging
from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize, log_activity, atomic
from auth import require_any_role, require_manager_or_admin, get_current_user
from routes.pricing import compute_price

logger = logging.getLogger("sofem-variants")
router = APIRouter(prefix="/api/variants", tags=["variants"])


def _list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    return [rows] if isinstance(rows, dict) else (rows if isinstance(rows, list) else [])


@router.get("/all", dependencies=[Depends(require_any_role)])
def all_configs(db=Depends(get_db)):
    """All products with their characteristics + values (for the full-page view)."""
    prods = _list(q(db, """
        SELECT p.id, p.code, p.nom
        FROM produits p
        ORDER BY p.code
    """))
    chars_all = _list(q(db, """
        SELECT pc.*, cv.id AS val_id, cv.value, cv.label AS val_label,
               cv.price_delta, cv.materiau_id, cv.materiau_qty, cv.sequence AS val_seq
        FROM product_characteristics pc
        LEFT JOIN characteristic_values cv ON cv.characteristic_id = pc.id
        ORDER BY pc.produit_id, pc.sequence, pc.id, cv.sequence, cv.id
    """))
    # group by produit_id → characteristic
    from collections import defaultdict
    char_map = defaultdict(lambda: defaultdict(dict))
    char_order = defaultdict(list)
    val_order = defaultdict(list)
    for row in chars_all:
        pid = row["produit_id"]
        cid = row["id"]
        if cid not in char_map[pid]:
            char_map[pid][cid] = {k: row[k] for k in ("id","produit_id","code","label","sequence","required")}
            char_map[pid][cid]["values"] = []
            char_order[pid].append(cid)
        if row.get("val_id"):
            char_map[pid][cid]["values"].append({
                "id": row["val_id"], "value": row["value"], "label": row["val_label"],
                "price_delta": row["price_delta"], "materiau_id": row["materiau_id"],
                "materiau_qty": row["materiau_qty"],
            })
    result = []
    for p in prods:
        pid = p["id"]
        chars = [char_map[pid][cid] for cid in char_order.get(pid, [])]
        result.append({"id": pid, "code": p["code"], "nom": p["nom"], "characteristics": chars})
    return result


@router.get("/product/{produit_id}/config", dependencies=[Depends(require_any_role)])
def product_config(produit_id: int, db=Depends(get_db)):
    """Characteristics + their values for a product (drives the configurator UI)."""
    chars = _list(q(db, """SELECT * FROM product_characteristics
                           WHERE produit_id=%s ORDER BY sequence, id""", (produit_id,)))
    for c in chars:
        c["values"] = _list(q(db, """SELECT * FROM characteristic_values
                                     WHERE characteristic_id=%s ORDER BY sequence, id""", (c["id"],)))
    return {"produit_id": produit_id, "characteristics": chars}


@router.post("/characteristics", dependencies=[Depends(require_manager_or_admin)], status_code=201)
@atomic
def add_characteristic(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    pid = data.get("produit_id")
    code = (data.get("code") or "").strip().upper()
    if not pid or not code:
        raise HTTPException(400, "produit_id et code requis")
    if q(db, "SELECT 1 FROM product_characteristics WHERE produit_id=%s AND code=%s", (pid, code), fetch_one=True):
        raise HTTPException(400, f"Caractéristique {code} existe déjà")
    rec = q(db, """INSERT INTO product_characteristics (produit_id, code, label, sequence, required)
                   VALUES (%s,%s,%s,%s,%s) RETURNING *""",
            (pid, code, (data.get("label") or code), int(data.get("sequence") or 0),
             bool(data.get("required", True))), fetch_one=True)
    exe(db, "UPDATE produits SET is_configurable=TRUE WHERE id=%s", (pid,))
    log_activity(db, action="CREATE", entity_type="PRODUCT_CHARACTERISTIC", entity_id=rec["id"],
                 user_id=user.get("id"),
                 user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 user_role=user.get("role"), changes_summary=f"Caractéristique {code} sur produit {pid}")
    return serialize(rec)


@router.post("/values", dependencies=[Depends(require_manager_or_admin)], status_code=201)
def add_value(data: dict, db=Depends(get_db)):
    cid = data.get("characteristic_id")
    val = (data.get("value") or "").strip()
    if not cid or not val:
        raise HTTPException(400, "characteristic_id et value requis")
    if not q(db, "SELECT 1 FROM product_characteristics WHERE id=%s", (cid,), fetch_one=True):
        raise HTTPException(404, "Caractéristique introuvable")
    rec = q(db, """INSERT INTO characteristic_values
                   (characteristic_id, value, label, price_delta, materiau_id, materiau_qty, sequence)
                   VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
            (cid, val.upper(), (data.get("label") or val), float(data.get("price_delta") or 0),
             data.get("materiau_id") or None, float(data.get("materiau_qty") or 0),
             int(data.get("sequence") or 0)), fetch_one=True)
    return serialize(rec)


@router.delete("/characteristics/{cid}", dependencies=[Depends(require_manager_or_admin)])
def delete_characteristic(cid: int, db=Depends(get_db)):
    if not q(db, "SELECT 1 FROM product_characteristics WHERE id=%s", (cid,), fetch_one=True):
        raise HTTPException(404, "Caractéristique introuvable")
    exe(db, "DELETE FROM product_characteristics WHERE id=%s", (cid,))  # values cascade
    return {"ok": True}


@router.delete("/values/{vid}", dependencies=[Depends(require_manager_or_admin)])
def delete_value(vid: int, db=Depends(get_db)):
    exe(db, "DELETE FROM characteristic_values WHERE id=%s", (vid,))
    return {"ok": True}


def resolve_variant(db, produit_id, selections):
    """Resolve option selections → {variant_key, price_delta, bom_extra}.

    Single source of truth for the configurator UI, OF creation and devis/commande
    lines. Raises HTTPException(400) on a missing-required or invalid value.
    """
    selections = selections or {}
    chars = _list(q(db, """SELECT * FROM product_characteristics
                           WHERE produit_id=%s ORDER BY sequence, id""", (produit_id,)))
    parts, price_delta, bom_extra = [], 0.0, []
    for c in chars:
        chosen = selections.get(c["code"]) or selections.get(c["code"].lower())
        if not chosen:
            if c.get("required"):
                raise HTTPException(400, f"Caractéristique requise non choisie: {c['code']}")
            continue
        chosen = str(chosen).strip().upper()
        v = q(db, """SELECT * FROM characteristic_values
                     WHERE characteristic_id=%s AND UPPER(value)=%s""",
              (c["id"], chosen), fetch_one=True)
        if not v:
            raise HTTPException(400, f"Valeur invalide pour {c['code']}: {chosen}")
        parts.append(f"{c['code']}={chosen}")
        price_delta += float(v.get("price_delta") or 0)
        if v.get("materiau_id"):
            bom_extra.append({"materiau_id": v["materiau_id"], "quantity": float(v.get("materiau_qty") or 0)})
    return {
        "variant_key": ";".join(parts),
        "price_delta": round(price_delta, 3),
        "bom_extra": bom_extra,
    }


@router.post("/configure", dependencies=[Depends(require_any_role)])
def configure(data: dict, db=Depends(get_db)):
    """Resolve a configuration → variant_key + price_delta + extra BOM (+ price)."""
    pid = data.get("produit_id")
    if not pid:
        raise HTTPException(400, "produit_id requis")
    result = resolve_variant(db, pid, data.get("selections") or {})
    # End-to-end tie-in: if a base price is given, run the pricing engine.
    if data.get("base_price") is not None:
        base = float(data.get("base_price") or 0) + result["price_delta"]
        result["pricing"] = compute_price(
            db, produit_id=pid, client_id=data.get("client_id"),
            quantity=data.get("quantity") or 1, base_price=base, variant_key=result["variant_key"],
        )
    return result
