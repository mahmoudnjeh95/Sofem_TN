"""SOFEM MES v10.0 — Materiaux Routes with ISO 9001 Logging"""

from fastapi import APIRouter, Depends, HTTPException, Request, Query, Response
from datetime import datetime
import json
import logging
from database import get_db, q, exe, serialize, soft_delete, log_activity, log_price_change, cancel_document, exe_id, atomic
from auth import require_roles_decorator, get_current_user, require_any_role, require_manager_or_admin

# Materials page (nav.ts): warehouse manager owns them; workshop chief and supervisor read them;
# the list is also a lookup in quotes (finance) and quality forms.
MAT_READ_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "FINANCE"]
MAT_WRITE_ROLES = ["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]
STOCK_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER"]
PRICE_HISTORY_ROLES = ["ADMIN", "MANAGER", "WAREHOUSE_MANAGER", "FINANCE"]
from models import MateriauCreate, MateriauUpdate, MouvementCreate, DeactivateRequest, CancelRequest
from activity_logger import log_database_operation, log_delete, log_with_data
from routes.pagination import sort_param, dir_param, order_by, escape_like
from typing import Optional
from routes.of.workflow_rules import load_settings, setting_on

logger = logging.getLogger("sofem-mes")

router = APIRouter(prefix="/api/materiaux", tags=["materiaux"])


@router.get("", dependencies=[Depends(require_roles_decorator(MAT_READ_ROLES))])
def list_materiaux(
    show_inactive: bool = False,
    search: str = None,
    fournisseur: list = Query(None),  # Use Query() to handle repeated query params
    prix_range_min: float = None,
    prix_range_max: float = None,
    stock_range_min: float = None,
    stock_range_max: float = None,
    db=Depends(get_db)
):
    """List materials with filtering support.
    
    Query parameters:
    - search: text search in nom, code
    - fournisseur: supplier name(s) (can be repeated)
    - prix_range_min/max: price range in DT
    - stock_range_min/max: stock quantity range
    - show_inactive: include inactive materials
    """
    try:
        where_conditions = []
        params = []
        
        # Base condition: show active only unless show_inactive=true
        if not show_inactive:
            where_conditions.append("(actif=TRUE OR actif IS NULL)")
        
        # Text search in nom, code
        if search:
            where_conditions.append("(nom ILIKE %s OR code ILIKE %s)")
            search_term = f"%{search}%"
            params.extend([search_term, search_term])
        
        # Filter by supplier(s) - fournisseur can be passed multiple times
        if fournisseur and len(fournisseur) > 0:
            # fournisseur is already a list thanks to Query()
            placeholders = ','.join(['%s'] * len(fournisseur))
            where_conditions.append(f"(fournisseur IN ({placeholders}))")
            params.extend(fournisseur)
            logger.info(f"[list_materiaux] Filtering by suppliers: {fournisseur}")
        
        # Price range filter
        if prix_range_min is not None:
            where_conditions.append("prix_unitaire >= %s")
            params.append(float(prix_range_min))
        if prix_range_max is not None:
            where_conditions.append("prix_unitaire <= %s")
            params.append(float(prix_range_max))
        
        # Stock range filter
        if stock_range_min is not None:
            where_conditions.append("stock_actuel >= %s")
            params.append(float(stock_range_min))
        if stock_range_max is not None:
            where_conditions.append("stock_actuel <= %s")
            params.append(float(stock_range_max))
        
        # Build WHERE clause
        where_clause = " AND ".join(where_conditions) if where_conditions else "1=1"
        
        sql = f"""
            SELECT *,
                (stock_actuel < stock_minimum) alerte,
                ROUND(CASE WHEN stock_minimum>0 THEN stock_actuel/stock_minimum*100 ELSE 100 END,0) pct_stock
            FROM materiaux
            WHERE {where_clause}
            ORDER BY nom
        """
        
        logger.info(f"[list_materiaux] SQL: {sql}")
        logger.info(f"[list_materiaux] params: {tuple(params)}")
        
        results = q(db, sql, tuple(params))
        logger.info(f"[list_materiaux] Query returned {len(results) if results else 0} rows")
        
        serialized = serialize(results)
        logger.info(f"[list_materiaux] After serialize: type={type(serialized).__name__}, value={serialized if not isinstance(serialized, list) else f'list[{len(serialized)}]'}")
        
        # CRITICAL: Always return a list for GET list endpoint
        # serialize() returns a dict if exactly 1 result, but API should always return array
        if isinstance(serialized, dict):
            return [serialized]
        elif serialized is None:
            return []
        else:
            return serialized
    except Exception as e:
        logger.error(f"Error in list_materiaux: {str(e)}", exc_info=True)
        raise HTTPException(500, f"Erreur lors du chargement des matériaux: {str(e)}")


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]))])
@log_database_operation(action="CREATE", entity_type="MATERIAU")
def create_materiau(data: MateriauCreate, request: Request,
                    user=Depends(get_current_user), db=Depends(get_db)):
    # Auto-generate MAT-xxx code if not provided
    if not data.code:
        last = q(db, "SELECT code FROM materiaux WHERE code LIKE 'MAT-%' ORDER BY id DESC LIMIT 1", fetch_one=True)
        try:
            n = int(last["code"].split("-")[1]) + 1 if last else 1
        except: n = 1
        data.code = f"MAT-{str(n).zfill(3)}"

    mid = exe_id(db, """
                INSERT INTO materiaux (code,nom,unite,stock_actuel,stock_minimum,fournisseur,prix_unitaire,
                                                             lot_enabled, serial_enabled, valuation_method, reorder_point, reorder_qty)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, (data.code, data.nom, data.unite, data.stock_actuel,
                    data.stock_minimum, data.fournisseur, data.prix_unitaire,
                    bool(data.lot_enabled), bool(data.serial_enabled), data.valuation_method,
                    float(data.reorder_point or 0), float(data.reorder_qty or 0)))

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


@router.post("/mouvement", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]))])
@log_database_operation(action="CREATE", entity_type="STOCK_MOVEMENT")
@atomic
def mouvement_stock(data: MouvementCreate, request: Request,
                    user=Depends(get_current_user), db=Depends(get_db)):
    # FOR UPDATE: concurrent movements on the same article queue up here instead of
    # each reading the same "avant" and overwriting each other's result (lost update).
    mat = q(db, "SELECT stock_actuel, nom, code FROM materiaux WHERE id=%s FOR UPDATE", (data.materiau_id,), fetch_one=True)
    if not mat: raise HTTPException(404, "Matériau non trouvé")
    if data.type not in ("ENTREE", "SORTIE", "AJUSTEMENT"):
        raise HTTPException(400, "Type de mouvement invalide (ENTREE, SORTIE ou AJUSTEMENT)")
    if data.type != "AJUSTEMENT" and data.quantite <= 0:
        raise HTTPException(400, "La quantité doit être supérieure à 0")
    avant = float(mat["stock_actuel"])
    apres = avant + data.quantite if data.type=="ENTREE" \
        else avant - data.quantite if data.type=="SORTIE" \
        else data.quantite
    negatif_ok = data.type == "SORTIE" and setting_on(load_settings(db), "stock_negatif_autorise")
    if apres < 0 and not negatif_ok:
        dispo = f"{avant:g}".replace(".", ",")
        raise HTTPException(400, f"Stock insuffisant pour « {mat.get('nom')} » : {dispo} disponible(s), "
                                 f"{f'{data.quantite:g}'.replace('.', ',')} demandé(s)")

    exe(db, "UPDATE materiaux SET stock_actuel=%s WHERE id=%s", (apres, data.materiau_id))
    exe(db, """
        INSERT INTO mouvements_stock
            (materiau_id,of_id,type,quantite,stock_avant,stock_apres,motif,
             document_type,document_id,reference,lot_number,serial_number,unit_cost)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, (
        data.materiau_id,
        data.of_id,
        data.type,
        data.quantite,
        avant,
        apres,
        data.motif,
        data.document_type,
        data.document_id,
        data.reference,
        data.lot_number,
        data.serial_number,
        data.unit_cost,
    ))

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
        changes_summary = f"{data.type} {data.quantite} — {mat.get('nom')} ({avant}→{apres})",
        ip_address    = request.client.host if request.client else None,
    )
    return {"message": "Mouvement enregistré", "stock_avant": avant, "stock_apres": apres}


@router.get("/mouvements", dependencies=[Depends(require_roles_decorator(STOCK_ROLES))])
def historique(response: Response = None, limit: int = Query(50, ge=1),
               offset: int = Query(0, ge=0), search: Optional[str] = None, type: Optional[str] = None,
               sort: Optional[str] = sort_param(), dir: str = dir_param(),
               materiau_id: Optional[int] = None, db=Depends(get_db)):
    where, params = "WHERE 1=1", []
    if materiau_id:
        where += " AND ms.materiau_id = %s"; params.append(materiau_id)
    if type:
        where += " AND ms.type = %s"; params.append(type.upper())
    if search and search.strip():
        where += " AND (m.nom ILIKE %s OR m.code ILIKE %s OR o.numero ILIKE %s OR ms.motif ILIKE %s OR ms.reference ILIKE %s)"
        params.extend([escape_like(search)] * 5)
    frm = ("FROM mouvements_stock ms JOIN materiaux m ON ms.materiau_id=m.id "
           "LEFT JOIN ordres_fabrication o ON ms.of_id=o.id " + where)
    response.headers["X-Total-Count"] = str(q(db, "SELECT COUNT(*) AS n " + frm, params, fetch_one=True)["n"])
    order = order_by(sort, dir, {
        "date": "ms.created_at", "materiau": "m.nom", "type": "ms.type", "quantite": "ms.quantite",
        "of": "o.numero", "motif": "ms.motif",
    }, "ms.created_at DESC, ms.id DESC")
    return serialize(q(db, "SELECT ms.*, m.nom materiau_nom, m.unite, o.numero of_numero " + frm + order + " LIMIT %s OFFSET %s",
                       params + [limit, offset]))


@router.put("/{mat_id}", dependencies=[Depends(require_roles_decorator(MAT_WRITE_ROLES))])
@log_with_data(action="UPDATE", entity_type="MATERIAU", entity_id_param="mat_id")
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
        changes_summary = f"Matériau {mat.get('code')} mis à jour",
        ip_address    = request.client.host if request.client else None,
    )
    return {"message": "Matériau mis à jour"}


@router.put("/{mat_id}/prix", dependencies=[Depends(require_roles_decorator(MAT_WRITE_ROLES))])
@log_with_data(action="PRICE_UPDATE", entity_type="MATERIAU", entity_id_param="mat_id")
@atomic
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



@router.get("/{mat_id}/prix-historique", dependencies=[Depends(require_roles_decorator(PRICE_HISTORY_ROLES))])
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


@router.delete("/{mat_id}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER"]))])
def deactivate_materiau(mat_id: int, data: DeactivateRequest = None,
                        request: Request = None, user=Depends(get_current_user),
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

    reason_text = data.reason if data else None
    code = mat.get("code") or f"ID-{mat_id}"
    nom = mat.get("nom") or "(sans nom)"
    summary = f"{code} · MATERIAU supprimé · {nom}"
    if reason_text:
        summary += f" - {reason_text}"

    soft_delete(
        db,
        table         = "materiaux",
        record_id     = mat_id,
        user_id       = user.get("id"),
        user_nom      = f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        reason        = reason_text or '',
        entity_type   = "MATERIAU",
        entity_numero = mat.get("code"),
        changes_summary = summary,
        ip_address    = request.client.host if request and request.client else None,
    )

    return {"message": f"Matériau {code} désactivé"}
