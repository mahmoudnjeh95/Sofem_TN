"""
Pricing procedure — condition records evaluated in sequence (SAP-style).

A line price is computed as:  base → REMISE_VOLUME → REMISE_CLIENT → MAJORATION.
Each condition record's scope fields (client_id / produit_id / materiau_id /
variant_key) are wildcards when NULL; the most specific match wins per condition
type. Discounts subtract, surcharges add; PERCENT applies to the running price.

Read + master-data CRUD + a quote endpoint usable at line entry. Additive — does
not change existing devis/facture math until a caller opts in via /quote.
"""
import logging
from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize, log_activity
from auth import require_any_role, require_manager_or_admin, get_current_user, require_roles_decorator

# Pricing page and quote form: sales (management, finance).
SALES_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
require_sales = require_roles_decorator(SALES_ROLES)

logger = logging.getLogger("sofem-pricing")
router = APIRouter(prefix="/api/pricing", tags=["pricing"])

TYPES = ["BASE", "REMISE_VOLUME", "REMISE_CLIENT", "MAJORATION"]
VALUE_TYPES = ["PERCENT", "AMOUNT"]
# Cascade order for the computation (BASE only seeds the starting price).
_CASCADE = ["REMISE_VOLUME", "REMISE_CLIENT", "MAJORATION"]
EPS = 0.001


def _list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    return [rows] if isinstance(rows, dict) else (rows if isinstance(rows, list) else [])


def _specificity(rec):
    """Higher = more specific (client+product beats product beats global)."""
    s = 0
    if rec.get("client_id") is not None:
        s += 4
    if rec.get("produit_id") is not None:
        s += 2
    if rec.get("materiau_id") is not None:
        s += 2
    if rec.get("variant_key"):
        s += 1
    return (s, float(rec.get("min_qty") or 0))


def compute_price(db, produit_id=None, materiau_id=None, client_id=None,
                  quantity=1, base_price=None, variant_key=None):
    """Compute a unit/total price from active condition records. Pure read."""
    qty = float(quantity or 0) or 1
    candidates = _list(q(db, """
        SELECT * FROM price_conditions
        WHERE actif = TRUE
          AND (client_id   IS NULL OR client_id   = %s)
          AND (produit_id  IS NULL OR produit_id  = %s)
          AND (materiau_id IS NULL OR materiau_id = %s)
          AND (variant_key IS NULL OR variant_key = %s)
          AND min_qty <= %s
          AND (valid_from IS NULL OR valid_from <= CURRENT_DATE)
          AND (valid_to   IS NULL OR valid_to   >= CURRENT_DATE)
    """, (client_id, produit_id, materiau_id, variant_key, qty)))

    def best(ctype):
        matches = [c for c in candidates if c.get("condition_type") == ctype]
        return max(matches, key=_specificity) if matches else None

    # Starting unit price: explicit base_price wins, else a BASE condition, else 0.
    unit = None
    if base_price is not None:
        try:
            unit = float(base_price)
        except (TypeError, ValueError):
            unit = None
    if unit is None:
        b = best("BASE")
        unit = float(b["value"]) if b else 0.0

    steps = [{"type": "BASE", "unit": round(unit, 3)}]
    for ctype in _CASCADE:
        rec = best(ctype)
        if not rec:
            continue
        val = float(rec.get("value") or 0)
        if rec.get("value_type") == "PERCENT":
            delta = unit * val / 100.0
        else:
            delta = val
        sign = -1 if ctype.startswith("REMISE") else 1
        unit = round(unit + sign * delta, 3)
        steps.append({
            "type": ctype, "value": val, "value_type": rec.get("value_type"),
            "delta": round(sign * delta, 3), "unit": round(unit, 3),
            "condition_id": rec.get("id"),
        })
    floored = unit < 0
    unit = max(0.0, round(unit, 3))
    out = {"unit_price": unit, "total": round(unit * qty, 3), "quantity": qty, "steps": steps}
    if floored or (unit == 0 and len(steps) > 1):
        out["warning"] = "Les conditions de prix ramènent ce prix à 0 : vérifiez-les"
    return out


@router.post("/quote", dependencies=[Depends(require_sales)])
def quote(data: dict, db=Depends(get_db)):
    """Compute a price for a line (produit/materiau, client, qty, optional base)."""
    return compute_price(
        db,
        produit_id=data.get("produit_id"), materiau_id=data.get("materiau_id"),
        client_id=data.get("client_id"), quantity=data.get("quantity") or 1,
        base_price=data.get("base_price"), variant_key=data.get("variant_key"),
    )


@router.get("/last-prices", dependencies=[Depends(require_sales)])
def last_prices(client_id: int, produit_ids: str, db=Depends(get_db)):
    """The last price this customer was charged for each product: its latest live order or issued invoice, discount deducted."""
    ids = sorted({int(x) for x in produit_ids.split(",") if x.strip().isdigit()})[:200]
    if not ids:
        return []
    return _list(q(db, """
        SELECT DISTINCT ON (x.produit_id) x.* FROM (
            SELECT l.produit_id, l.prix_unitaire_ht AS prix, l.quantite, cc.date_commande AS date, cc.numero, l.id, 0 AS rang
            FROM commande_client_lignes l JOIN commandes_client cc ON cc.id = l.commande_id
            WHERE cc.client_id = %(c)s AND cc.statut <> 'ANNULEE' AND l.produit_id = ANY(%(p)s) AND l.prix_unitaire_ht > 0
            UNION ALL
            SELECT l.produit_id, ROUND(l.prix_unitaire_ht * (1 - COALESCE(l.remise_pct, 0) / 100), 3), l.quantite, f.date_facture, f.numero, l.id, 1
            FROM facture_lignes l JOIN factures f ON f.id = l.facture_id
            WHERE f.client_id = %(c)s AND f.statut NOT IN ('BROUILLON','ANNULEE') AND l.produit_id = ANY(%(p)s) AND l.prix_unitaire_ht > 0
        ) x ORDER BY x.produit_id, x.date DESC, x.rang DESC, x.id DESC""", {"c": client_id, "p": ids}))


@router.get("/conditions", dependencies=[Depends(require_sales)])
def list_conditions(db=Depends(get_db)):
    return _list(q(db, """
        SELECT pc.*, c.nom AS client_nom
        FROM price_conditions pc LEFT JOIN clients c ON c.id = pc.client_id
        ORDER BY pc.condition_type, pc.id DESC
    """))


@router.post("/conditions", dependencies=[Depends(require_sales)], status_code=201)
def create_condition(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    ctype = (data.get("condition_type") or "").upper()
    if ctype not in TYPES:
        raise HTTPException(400, f"Type invalide: {', '.join(TYPES)}")
    vtype = (data.get("value_type") or "PERCENT").upper()
    if vtype not in VALUE_TYPES:
        raise HTTPException(400, "value_type doit être PERCENT ou AMOUNT")
    try:
        value = float(data.get("value") or 0)
        min_qty = float(data.get("min_qty") or 0)
    except (TypeError, ValueError):
        raise HTTPException(400, "Valeur invalide")
    if value < 0:
        raise HTTPException(400, "Valeur négative : choisissez une remise ou une majoration")
    if vtype == "PERCENT" and ctype.startswith("REMISE") and value >= 100:
        raise HTTPException(400, "Une remise doit être inférieure à 100 %")
    if min_qty < 0:
        raise HTTPException(400, "Quantité minimum négative")
    vf, vt = data.get("valid_from") or None, data.get("valid_to") or None
    if vf and vt and str(vt)[:10] < str(vf)[:10]:
        raise HTTPException(400, "La date de fin de validité est antérieure à la date de début")
    if vtype == "AMOUNT" and ctype.startswith("REMISE") and data.get("produit_id"):
        # a fixed discount at or above the product's price would sell it for nothing
        p = q(db, "SELECT nom, prix_vente_ht FROM produits WHERE id=%s", (data.get("produit_id"),), fetch_one=True)
        if p and float(p.get("prix_vente_ht") or 0) > 0 and value >= float(p["prix_vente_ht"]):
            raise HTTPException(400, f"Remise de {value:.3f} TND ≥ prix de « {p['nom']} » "
                                     f"({float(p['prix_vente_ht']):.3f} TND) : le prix tomberait à 0")
    rec = q(db, """INSERT INTO price_conditions
                   (condition_type, client_id, produit_id, materiau_id, variant_key,
                    min_qty, value_type, value, valid_from, valid_to, notes)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
            (ctype, data.get("client_id") or None, data.get("produit_id") or None,
             data.get("materiau_id") or None, (data.get("variant_key") or "").strip() or None,
             min_qty, vtype, value, vf, vt,
             (data.get("notes") or "").strip() or None), fetch_one=True)
    log_activity(db, action="CREATE", entity_type="PRICE_CONDITION", entity_id=rec["id"],
                 user_id=user.get("id"),
                 user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 user_role=user.get("role"), changes_summary=f"Condition prix {ctype} {value}{vtype}")
    return serialize(rec)


@router.delete("/conditions/{cond_id}", dependencies=[Depends(require_sales)])
def delete_condition(cond_id: int, db=Depends(get_db)):
    if not q(db, "SELECT 1 FROM price_conditions WHERE id=%s", (cond_id,), fetch_one=True):
        raise HTTPException(404, "Condition introuvable")
    exe(db, "DELETE FROM price_conditions WHERE id=%s", (cond_id,))
    return {"ok": True}
