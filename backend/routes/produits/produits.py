"""SOFEM MES v10.0 — Produits CRUD with ISO 9001 Logging"""

from fastapi import APIRouter, Depends, HTTPException, Request
from datetime import datetime
import json
import logging
from database import get_db, q, exe, serialize, log_activity, log_price_change, log_change, atomic
from auth import require_any_role, require_manager_or_admin, get_current_user
from models import ProduitCreate, ProduitUpdate, DeactivateRequest

logger = logging.getLogger("sofem-mes")

router = APIRouter(prefix="/api/produits", tags=["produits"])


def _migrate(db):
    """Idempotent: ensure famille + unite columns exist.

    Some deployments shipped the produits table with an English 'unit' column,
    but the frontend/models use the French 'unite' (like materiaux). Standardise
    on 'unite': rename the legacy column if present, else create it.
    """
    exe(db, "ALTER TABLE produits ADD COLUMN IF NOT EXISTS famille VARCHAR(100)")
    cols = {r["column_name"] for r in q(db,
        """SELECT column_name FROM information_schema.columns
           WHERE table_name='produits' AND column_name IN ('unit','unite')""")}
    if "unite" not in cols:
        if "unit" in cols:
            exe(db, "ALTER TABLE produits RENAME COLUMN unit TO unite")
        else:
            exe(db, "ALTER TABLE produits ADD COLUMN unite VARCHAR(50) DEFAULT 'pcs'")


def next_code(db) -> str:
    rows = q(db, "SELECT code FROM produits WHERE code LIKE 'SOFEM-%' ORDER BY id DESC LIMIT 1")
    last = 0
    if rows:
        try:
            last = int(rows[0]["code"].split("-")[-1])
        except (ValueError, IndexError) as e:
            logger.warning(f"Failed to parse product code: {e}")
    return f"SOFEM-{str(last+1).zfill(3)}"


def _code_mode(db) -> str:
    """Return 'AUTO' or 'MANUAL' from settings table."""
    row = q(db, "SELECT valeur FROM settings WHERE cle='produit_code_mode'", fetch_one=True)
    return (row.get("valeur") or "AUTO").upper() if row else "AUTO"


@router.get("", dependencies=[Depends(require_any_role)])
def list_produits(db=Depends(get_db)):
    _migrate(db)
    prods = q(db, "SELECT * FROM produits ORDER BY nom")
    for p in prods:
        p["bom"] = q(db, """
            SELECT b.*, m.nom materiau_nom, m.code materiau_code, m.unite
            FROM bom b JOIN materiaux m ON m.id = b.materiau_id
            WHERE b.produit_id = %s ORDER BY m.nom
        """, (p["id"],))
    return serialize(prods)


@router.get("/{pid}", dependencies=[Depends(require_any_role)])
def get_produit(pid: int, db=Depends(get_db)):
    p = q(db, "SELECT * FROM produits WHERE id=%s", (pid,), fetch_one=True)
    if not p: raise HTTPException(404, "Produit introuvable")
    p["bom"] = q(db, """
        SELECT b.*, m.nom materiau_nom, m.code materiau_code,
               m.unite, m.stock_actuel, m.stock_minimum
        FROM bom b JOIN materiaux m ON m.id = b.materiau_id
        WHERE b.produit_id = %s ORDER BY m.nom
    """, (pid,))
    return serialize(p)


@router.post("", status_code=201, dependencies=[Depends(require_manager_or_admin)])
def create_produit(data: ProduitCreate, db=Depends(get_db)):
    _migrate(db)
    mode = _code_mode(db)
    if mode == "MANUAL":
        code = (data.code_manuel or "").strip()
        if not code:
            raise HTTPException(400, "Code produit requis en mode Manuel")
        existing = q(db, "SELECT id FROM produits WHERE code=%s", (code,), fetch_one=True)
        if existing:
            raise HTTPException(400, f"Code {code} déjà utilisé")
    else:
        code = next_code(db)
    _check_sale_fields(db, data.materiau_id, data.taux_tva)
    row = q(db,
        """INSERT INTO produits (code,nom,description,prix_vente_ht,famille,unite,materiau_id,taux_tva,soumis_fodec)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (code, data.nom, data.description, data.prix_vente_ht, data.famille, data.unite or 'pcs',
         data.materiau_id, data.taux_tva, True if data.soumis_fodec is None else data.soumis_fodec),
        fetch_one=True)
    db.commit()
    return {"id": row["id"] if row else None, "code": code, "message": f"Produit créé — {code}"}


def _check_sale_fields(db, materiau_id, taux_tva):
    if materiau_id is not None and not q(db, "SELECT 1 FROM materiaux WHERE id=%s", (materiau_id,), fetch_one=True):
        raise HTTPException(400, "Article de stock introuvable")
    if taux_tva is not None and not (0 <= float(taux_tva) <= 100):
        raise HTTPException(400, "Taux de TVA invalide")


@router.put("/{pid}", dependencies=[Depends(require_manager_or_admin)])
def update_produit(pid: int, data: ProduitUpdate, request: Request = None,
                   user=Depends(get_current_user), db=Depends(get_db)):
    _migrate(db)
    before = q(db, "SELECT * FROM produits WHERE id=%s", (pid,), fetch_one=True)
    if not before:
        raise HTTPException(404, "Produit introuvable")
    before = serialize(before)

    changes = data.dict(exclude_none=True)
    # These two may be cleared on purpose (null = no stock article / company VAT)
    for k in ("materiau_id", "taux_tva"):
        if k in data.__fields_set__:
            changes[k] = getattr(data, k)
    _check_sale_fields(db, changes.get("materiau_id"), changes.get("taux_tva"))
    fields, vals = [], []
    for f, v in changes.items():
        fields.append(f"{f}=%s"); vals.append(v)
    if not fields: raise HTTPException(400, "Aucune donnée")
    vals.append(pid)
    exe(db, f"UPDATE produits SET {','.join(fields)} WHERE id=%s", vals)

    # ── Audit trail: keep history of every product modification ─────────────
    try:
        log_change(
            db, user=user or {}, entity_type="PRODUIT", entity_id=pid,
            entity_numero=before.get("code"),
            before={k: before.get(k) for k in changes},
            after=changes,
            action="UPDATE", module="PRODUITS", request=request,
        )
    except Exception as e:
        logger.warning(f"Failed to log product update {pid}: {e}")

    return {"message": "Produit mis à jour"}


@router.delete("/{pid}", dependencies=[Depends(require_manager_or_admin)])
@atomic
def delete_produit(pid: int, force: bool = False, data: DeactivateRequest = None,
                   request: Request = None, user=Depends(get_current_user),
                   db=Depends(get_db)):
    prod = q(db, "SELECT * FROM produits WHERE id=%s", (pid,), fetch_one=True)
    if not prod:
        raise HTTPException(404, "Produit introuvable")

    of_count = q(db,
        "SELECT COUNT(*) AS n FROM ordres_fabrication WHERE produit_id=%s", (pid,),
        fetch_one=True)
    of_count = int((of_count or {}).get("n", 0))

    if of_count > 0 and not force:
        raise HTTPException(
            409,
            f"Ce produit est lié à {of_count} ordre(s) de fabrication. "
            f"La suppression forcée est possible mais les OFs existants ne seront plus accessibles "
            f"dans la liste. Les factures PDF des OFs terminés avec snapshot restent générables."
        )

    reason_text = data.reason if data else None
    summary = f"PRODUIT supprimé · {prod.get('code')} · {prod.get('nom')}"
    if reason_text:
        summary += f" - {reason_text}"

    # Clear all FK references before deleting the product
    if of_count > 0:
        exe(db, "UPDATE ordres_fabrication SET produit_id = NULL WHERE produit_id = %s", (pid,))
        exe(db, "UPDATE of_invoice_snapshot SET produit_id = NULL WHERE produit_id = %s", (pid,))
    # BOM entries belong to this product — always remove them before deletion
    exe(db, "DELETE FROM bom WHERE produit_id = %s", (pid,))

    exe(db, "DELETE FROM produits WHERE id=%s", (pid,))

    log_activity(
        db,
        action="DELETE",
        entity_type="PRODUIT",
        entity_id=pid,
        entity_numero=prod.get("code"),
        user_id=user.get("id"),
        user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        reason=reason_text,
        changes_summary=summary,
        ip_address=request.client.host if request and request.client else None,
        application_module="produits"
    )

    return {"message": f"Produit {prod.get('code')} supprimé"}


@router.put("/{pid}/prix", dependencies=[Depends(require_manager_or_admin)])
@atomic
def update_produit_price(pid: int, new_price: float = 0, reason: str = "",
                         request: Request = None, user=Depends(get_current_user),
                         db=Depends(get_db)):
    """
    Update product selling price with ISO 9001 compliant logging.
    
    Tracks:
    - Old → New price
    - User who made the change
    - Reason for change
    - IP address and timestamp
    - Affected documents (invoices and work orders)
    """
    prod = q(db, "SELECT * FROM produits WHERE id=%s", (pid,), fetch_one=True)
    if not prod:
        raise HTTPException(404, "Produit non trouvé")
    
    old_price = float(prod.get("prix_vente_ht", 0))
    new_price = float(new_price)
    
    if old_price == new_price:
        return {"message": "Prix identique — aucune mise à jour"}
    
    # Get user details
    user_nom = f"{user.get('prenom','')} {user.get('nom','')}".strip()
    user_email = user.get('email', '')
    user_role = user.get('role', '')
    ip_address = request.client.host if request and request.client else None
    
    # ─ Update product price ──────────────────────────────────────────────
    exe(db, "UPDATE produits SET prix_vente_ht=%s WHERE id=%s", (new_price, pid))

    
    # ─ Log price change with full traceability ───────────────────────────
    log_price_change(
        db,
        entity_type='PRODUIT',
        entity_id=pid,
        entity_code=prod.get("code"),
        entity_nom=prod.get("nom"),
        price_ancien=old_price,
        price_nouveau=new_price,
        user_id=user.get("id"),
        user_nom=user_nom,
        reason=reason or "Changement tarifaire"
    )
    
    # ─ Log to audit trail ────────────────────────────────────────────────
    log_activity(
        db,
        action='PRICE_UPDATE',
        entity_type='PRODUIT',
        entity_id=pid,
        entity_numero=prod.get("code"),
        user_id=user.get("id"),
        user_nom=user_nom,
        user_email=user_email,
        user_role=user_role,
        ip_address=ip_address,
        old_value={"prix_vente_ht": old_price},
        new_value={"prix_vente_ht": new_price},
        changes_summary=f"Prix change: {old_price} → {new_price} TND ({((new_price-old_price)/old_price*100):+.1f}%)",
        reason=reason or "Changement tarifaire",
        application_module='PRODUITS.PRIX'
    )
    
    return {
        "message": f"Prix mis à jour: {old_price} → {new_price} TND",
        "prix_ancien": old_price,
        "prix_nouveau": new_price,
        "pourcentage_change": ((new_price - old_price) / old_price * 100) if old_price > 0 else 0
    }



@router.get("/{pid}/prix-historique", dependencies=[Depends(require_any_role)])
def get_prix_historique_produit(pid: int, db=Depends(get_db)):
    """Get price change history for a product."""
    prod = q(db, "SELECT * FROM produits WHERE id=%s", (pid,), fetch_one=True)
    if not prod:
        raise HTTPException(404, "Produit non trouvé")
    
    history = serialize(q(db, """
        SELECT ph.*, 
               (u.prenom||' '||u.nom) changed_by_nom
        FROM prix_historique ph
        LEFT JOIN users u ON ph.changed_by = u.id
        WHERE ph.entity_type='PRODUIT' AND ph.entity_id = %s
        ORDER BY ph.date_changement DESC, ph.id DESC
    """, (pid,)))
    
    return history
