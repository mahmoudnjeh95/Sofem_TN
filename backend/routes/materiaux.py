"""SOFEM MES v10.0 — Materiaux Routes with ISO 9001 Logging"""

from fastapi import APIRouter, Depends, HTTPException, Request
from datetime import datetime
import json
import logging
from database import get_db, q, exe, serialize, soft_delete, log_activity, log_price_change, cancel_document, check_document_locked
from auth import require_any_role, require_manager_or_admin, get_current_user
from models import MateriauCreate, MateriauUpdate, MouvementCreate, DeactivateRequest, CancelRequest

logger = logging.getLogger("sofem-mes")

router = APIRouter(prefix="/api/materiaux", tags=["materiaux"])


@router.get("", dependencies=[Depends(require_any_role)])
def list_materiaux(show_inactive: bool = False, db=Depends(get_db)):
    """List materials. Active only by default. Pass ?show_inactive=true for all."""
    base = "" if show_inactive else "WHERE actif=TRUE OR actif IS NULL"
    return serialize(q(db, f"""
        SELECT *,
            (stock_actuel < stock_minimum) alerte,
            ROUND(CASE WHEN stock_minimum>0 THEN stock_actuel/stock_minimum*100 ELSE 100 END,0) pct_stock
        FROM materiaux
        {base}
        ORDER BY nom
    """))


@router.post("", status_code=201, dependencies=[Depends(require_manager_or_admin)])
def create_materiau(data: MateriauCreate, request: Request,
                    user=Depends(get_current_user), db=Depends(get_db)):
    # Auto-generate MAT-xxx code if not provided
    if not data.code:
        last = q(db, "SELECT code FROM materiaux WHERE code LIKE 'MAT-%' ORDER BY id DESC LIMIT 1", fetch_one=True)
        try:
            n = int(last["code"].split("-")[1]) + 1 if last else 1
        except: n = 1
        data.code = f"MAT-{str(n).zfill(3)}"

    mid = exe(db, """
        INSERT INTO materiaux (code,nom,unite,stock_actuel,stock_minimum,fournisseur,prix_unitaire)
        VALUES (%s,%s,%s,%s,%s,%s,%s)
    """, (data.code, data.nom, data.unite, data.stock_actuel,
          data.stock_minimum, data.fournisseur, data.prix_unitaire))

    log_activity(
        db,
        action        = "CREATE",
        entity_type   = "MATERIAU",
        entity_id     = mid,
        entity_numero = data.code,
        user_id       = user.get("id"),
        user_nom      = f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        new_value     = data.dict(),
        detail        = f"Matériau {data.code} — {data.nom} créé",
        ip_address    = request.client.host if request.client else None,
    )
    return {"id": mid, "code": data.code, "message": "Matériau créé"}


@router.post("/mouvement", dependencies=[Depends(require_any_role)])
def mouvement_stock(data: MouvementCreate, request: Request,
                    user=Depends(get_current_user), db=Depends(get_db)):
    mat = q(db, "SELECT stock_actuel, nom, code FROM materiaux WHERE id=%s", (data.materiau_id,), fetch_one=True)
    if not mat: raise HTTPException(404, "Matériau non trouvé")
    avant = float(mat["stock_actuel"])
    apres = avant + data.quantite if data.type=="ENTREE" \
        else avant - data.quantite if data.type=="SORTIE" \
        else data.quantite
    if apres < 0:
        raise HTTPException(400, f"Stock insuffisant (disponible: {avant})")

    exe(db, "UPDATE materiaux SET stock_actuel=%s WHERE id=%s", (apres, data.materiau_id))
    exe(db, """
        INSERT INTO mouvements_stock
            (materiau_id,of_id,type,quantite,stock_avant,stock_apres,motif)
        VALUES (%s,%s,%s,%s,%s,%s,%s)
    """, (data.materiau_id, data.of_id, data.type, data.quantite, avant, apres, data.motif))

    log_activity(
        db,
        action        = "STOCK_MOVEMENT",
        entity_type   = "MATERIAU",
        entity_id     = data.materiau_id,
        entity_numero = mat.get("code"),
        user_id       = user.get("id"),
        user_nom      = f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        old_value     = {"stock": avant},
        new_value     = {"stock": apres, "type": data.type, "quantite": data.quantite},
        detail        = f"{data.type} {data.quantite} — {mat.get('nom')} ({avant}→{apres})",
        ip_address    = request.client.host if request.client else None,
    )
    return {"message": "Mouvement enregistré", "stock_avant": avant, "stock_apres": apres}


@router.get("/mouvements", dependencies=[Depends(require_any_role)])
def historique(limit: int = 50, db=Depends(get_db)):
    return serialize(q(db, """
        SELECT ms.*, m.nom materiau_nom, m.unite, o.numero of_numero
        FROM mouvements_stock ms
        JOIN materiaux m ON ms.materiau_id=m.id
        LEFT JOIN ordres_fabrication o ON ms.of_id=o.id
        ORDER BY ms.created_at DESC LIMIT %s
    """, (limit,)))


@router.put("/{mat_id}", dependencies=[Depends(require_manager_or_admin)])
def update_materiau(mat_id: int, data: MateriauUpdate, request: Request,
                    user=Depends(get_current_user), db=Depends(get_db)):
    mat = q(db, "SELECT * FROM materiaux WHERE id=%s", (mat_id,), fetch_one=True)
    if not mat: raise HTTPException(404, "Matériau non trouvé")

    fields, vals = [], []
    for f, v in data.dict(exclude_none=True).items():
        fields.append(f"{f}=%s"); vals.append(v)
    if fields:
        vals.append(mat_id)
        exe(db, f"UPDATE materiaux SET {','.join(fields)} WHERE id=%s", vals)

    log_activity(
        db,
        action        = "UPDATE",
        entity_type   = "MATERIAU",
        entity_id     = mat_id,
        entity_numero = mat.get("code"),
        user_id       = user.get("id"),
        user_nom      = f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        old_value     = {f: mat.get(f) for f in data.dict(exclude_none=True).keys()},
        new_value     = data.dict(exclude_none=True),
        detail        = f"Matériau {mat.get('code')} mis à jour",
        ip_address    = request.client.host if request.client else None,
    )
    return {"message": "Matériau mis à jour"}


@router.put("/{mat_id}/prix", dependencies=[Depends(require_manager_or_admin)])
def update_materiau_price(mat_id: int, new_price: float = 0, reason: str = "",
                          request: Request = None, user=Depends(get_current_user),
                          db=Depends(get_db)):
    """
    Update material price with ISO 9001 compliant logging.
    
    Tracks:
    - Old → New price
    - User who made the change
    - Reason for change
    - IP address and timestamp
    - Affected documents (invoices and work orders)
    
    Prevents price changes on locked documents.
    """
    mat = q(db, "SELECT * FROM materiaux WHERE id=%s", (mat_id,), fetch_one=True)
    if not mat:
        raise HTTPException(404, "Matériau non trouvé")
    
    old_price = float(mat.get("prix_unitaire", 0))
    new_price = float(new_price)
    
    if old_price == new_price:
        return {"message": "Prix identique — aucune mise à jour"}
    
    # Get user details
    user_nom = f"{user.get('prenom','')} {user.get('nom','')}".strip()
    user_email = user.get('email', '')
    user_role = user.get('role', '')
    ip_address = request.client.host if request and request.client else None
    
    # ─ Check for locked documents ─────────────────────────────────────────
    # Find all OFs and invoices using this material that might be locked
    locked_docs = q(db, """
        SELECT DISTINCT of.id, of.numero, of.statut, of.is_locked
        FROM ordres_fabrication of
        JOIN of_bom obom ON of.id = obom.of_id
        WHERE obom.materiau_id = %s AND of.is_locked = TRUE
    """, (mat_id,))
    
    if locked_docs:
        logger_msg = f"Cannot update price: {len(locked_docs)} locked documents depend on this material"
        log_activity(
            db,
            action='PRICE_CHANGE_BLOCKED',
            entity_type='MATERIAU',
            entity_id=mat_id,
            entity_numero=mat.get("code"),
            user_id=user.get("id"),
            user_nom=user_nom,
            user_email=user_email,
            user_role=user_role,
            ip_address=ip_address,
            reason=f"Locked documents prevent change: {json.dumps([d['numero'] for d in locked_docs])}"
        )
        raise HTTPException(409, logger_msg)
    
    # ─ Update material price ─────────────────────────────────────────────
    exe(db, "UPDATE materiaux SET prix_unitaire=%s WHERE id=%s", (new_price, mat_id))
    
    # ─ Log price change with full traceability ──────────────────────────
    log_price_change(
        db,
        entity_type='MATERIAU',
        entity_id=mat_id,
        entity_code=mat.get("code"),
        entity_nom=mat.get("nom"),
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
        entity_type='MATERIAU',
        entity_id=mat_id,
        entity_numero=mat.get("code"),
        user_id=user.get("id"),
        user_nom=user_nom,
        user_email=user_email,
        user_role=user_role,
        ip_address=ip_address,
        old_value={"prix_unitaire": old_price},
        new_value={"prix_unitaire": new_price},
        changes_summary=f"Prix change: {old_price} → {new_price} TND ({((new_price-old_price)/old_price*100):+.1f}%)",
        reason=reason or "Changement tarifaire",
        application_module='MATERIAUX.PRIX'
    )
    
    return {
        "message": f"Prix mis à jour: {old_price} → {new_price} TND",
        "prix_ancien": old_price,
        "prix_nouveau": new_price,
        "pourcentage_change": ((new_price - old_price) / old_price * 100) if old_price > 0 else 0
    }



@router.get("/{mat_id}/prix-historique", dependencies=[Depends(require_any_role)])
def get_prix_historique(mat_id: int, db=Depends(get_db)):
    """Get price change history for a material."""
    mat = q(db, "SELECT * FROM materiaux WHERE id=%s", (mat_id,), fetch_one=True)
    if not mat:
        raise HTTPException(404, "Matériau non trouvé")
    
    history = serialize(q(db, """
        SELECT ph.*, 
               (u.prenom||' '||u.nom) changed_by_nom
        FROM prix_historique ph
        LEFT JOIN users u ON ph.changed_by = u.id
        WHERE ph.entity_type='MATERIAU' AND ph.entity_id = %s
        ORDER BY ph.date_changement DESC, ph.id DESC
    """, (mat_id,)))
    
    return history


@router.delete("/{mat_id}", dependencies=[Depends(require_manager_or_admin)])
def deactivate_materiau(mat_id: int, data: DeactivateRequest,
                        request: Request, user=Depends(get_current_user),
                        db=Depends(get_db)):
    """
    ISO 9001 — materiaux are never physically deleted.
    They are deactivated. Materials used in active OFs cannot be deactivated.
    """
    mat = q(db, "SELECT * FROM materiaux WHERE id=%s", (mat_id,), fetch_one=True)
    if not mat: raise HTTPException(404, "Matériau non trouvé")

    # Check active OFs
    active = q(db, """
        SELECT COUNT(*) n FROM of_bom ob
        JOIN ordres_fabrication o ON o.id = ob.of_id
        WHERE ob.materiau_id=%s AND o.statut NOT IN ('COMPLETED','CANCELLED')
    """, (mat_id,), fetch_one=True)
    if active and active["n"] > 0:
        raise HTTPException(400,
            f"Matériau utilisé dans {active['n']} OF(s) actif(s) — impossible de désactiver")

    soft_delete(
        db,
        table         = "materiaux",
        record_id     = mat_id,
        user_id       = user.get("id"),
        user_nom      = f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        reason        = data.reason,
        entity_type   = "MATERIAU",
        entity_numero = mat.get("code"),
    )
    return {"message": f"Matériau {mat.get('code')} désactivé"}
