"""SOFEM MES v6.0 — Inventory Procurement Routes"""

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request

from auth import get_current_user, require_roles_decorator, require_manager_or_admin
from database import exe, finalize_number, get_db, log_activity, q, serialize, temp_numero, atomic
from models import InventoryPurchaseOrderCreate, InventoryRequisitionCreate

router = APIRouter(prefix="/api/inventory", tags=["inventory-procurement"])


def _as_list(rows):
    normalized = serialize(rows)
    if isinstance(normalized, dict):
        return [normalized]
    return normalized or []


@router.get("/reorder-suggestions", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER", "CHEF_ATELIER"]))])
def reorder_suggestions(db=Depends(get_db)):
    rows = q(db, """
        SELECT
            id, code, nom, unite, fournisseur,
            stock_actuel, stock_minimum, reorder_point, reorder_qty,
            ROUND(CASE
                WHEN COALESCE(NULLIF(reorder_point, 0), stock_minimum) > 0
                    THEN stock_actuel / COALESCE(NULLIF(reorder_point, 0), stock_minimum) * 100
                ELSE 100
            END, 0) AS pct_trigger,
            ROUND(COALESCE(NULLIF(reorder_qty, 0), GREATEST(stock_minimum * 2 - stock_actuel, 0)), 2) AS suggested_qty
        FROM materiaux
        WHERE stock_actuel <= COALESCE(NULLIF(reorder_point, 0), stock_minimum)
           OR stock_actuel <= stock_minimum
        ORDER BY pct_trigger ASC, nom ASC
        LIMIT 25
    """)
    normalized = serialize(rows)
    if isinstance(normalized, dict):
        return [normalized]
    return normalized or []


@router.get("/lots", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER", "CHEF_ATELIER"]))])
def inventory_lots(db=Depends(get_db)):
    rows = q(db, """
        SELECT sl.*, m.code materiau_code, m.nom materiau_nom, m.unite
        FROM stock_lots sl
        JOIN materiaux m ON m.id = sl.materiau_id
        ORDER BY sl.updated_at DESC, sl.id DESC
        LIMIT 50
    """)
    normalized = serialize(rows)
    if isinstance(normalized, dict):
        return [normalized]
    return normalized or []


@router.get("/procurement", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER", "CHEF_ATELIER", "FINANCE"]))])
def inventory_procurement(db=Depends(get_db)):
    requisitions = q(db, """
        SELECT da.id, da.numero da_numero, da.statut, da.quantite, da.unite, da.urgence,
               da.description, da.objet, da.notes, da.created_at,
               m.code materiau_code, m.nom materiau_nom,
               (d.prenom||' '||d.nom) demandeur_nom,
               bc.id bc_id, bc.numero bc_numero, bc.statut bc_statut,
               br.id br_id, br.numero br_numero, br.statut br_statut
        FROM demandes_achat da
        LEFT JOIN materiaux m ON m.id = da.materiau_id
        LEFT JOIN users d ON d.id = da.demandeur_id
        LEFT JOIN bons_commande bc ON bc.da_id = da.id
        LEFT JOIN bons_reception br ON br.bc_id = bc.id
        ORDER BY da.created_at DESC
        LIMIT 20
    """)

    purchase_orders = q(db, """
        SELECT bc.id, bc.numero bc_numero, bc.statut, bc.type, bc.notes, bc.created_at,
               bc.fournisseur, da.numero da_numero,
               COUNT(bcl.id) ligne_count,
               COALESCE(SUM(bcl.quantite), 0) quantite_totale
        FROM bons_commande bc
        LEFT JOIN demandes_achat da ON da.id = bc.da_id
        LEFT JOIN bc_lignes bcl ON bcl.bc_id = bc.id
        GROUP BY bc.id, da.numero
        ORDER BY bc.created_at DESC
        LIMIT 20
    """)

    receipts = q(db, """
        SELECT br.id, br.numero br_numero, br.statut, br.date_reception, br.posted_to_stock,
               br.warehouse_location, br.created_at, bc.numero bc_numero, bc.fournisseur
        FROM bons_reception br
        JOIN bons_commande bc ON bc.id = br.bc_id
        ORDER BY br.created_at DESC
        LIMIT 20
    """)

    return serialize({
        "requisitions": _as_list(requisitions),
        "purchase_orders": _as_list(purchase_orders),
        "receipts": _as_list(receipts),
    })


@router.post("/requisitions", status_code=201, dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER", "CHEF_ATELIER"]))])
@atomic
def create_inventory_requisition(
    data: InventoryRequisitionCreate,
    user=Depends(get_current_user),
    db=Depends(get_db),
    request: Request = None,
):
    year = datetime.now().year
    tmp = temp_numero("DA", db)
    da_row = q(db, """
        INSERT INTO demandes_achat
          (numero, of_id, materiau_id, description, objet, quantite, unite, urgence, notes, demandeur_id)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        RETURNING id
    """, (
        tmp,
        data.of_id,
        data.materiau_id,
        data.description,
        data.objet,
        data.quantite,
        data.unite,
        data.urgence,
        data.notes,
        data.demandeur_id or user.get("id"),   # demandeur_id references users(id)
    ), fetch_one=True)
    da_id = da_row["id"] if da_row else None
    if not da_id:
        raise HTTPException(500, "Impossible de créer la demande d'achat")

    numero = finalize_number(db, "demandes_achat", "numero", da_id, "DA", year)
    log_activity(
        db,
        action="CREATE",
        entity_type="DA",
        entity_id=da_id,
        entity_numero=numero,
        user_id=user.get("id"),
        user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        new_value=data.dict(),
        changes_summary=f"DA {numero} créée depuis Inventaire",
        ip_address=request.client.host if request and request.client else None,
    )
    return {"id": da_id, "da_numero": numero, "message": "Demande d'achat créée"}


@router.post("/purchase-orders", status_code=201, dependencies=[Depends(require_manager_or_admin)])
@atomic
def create_inventory_purchase_order(
    data: InventoryPurchaseOrderCreate,
    user=Depends(get_current_user),
    db=Depends(get_db),
    request: Request = None,
):
    year = datetime.now().year
    fournisseur = q(db, "SELECT id, nom FROM fournisseurs WHERE nom=%s", (data.fournisseur,), fetch_one=True)
    if not fournisseur:
        raise HTTPException(400, f"Fournisseur '{data.fournisseur}' non trouvé")

    tmp = temp_numero("BC", db)
    bc_row = q(db, """
        INSERT INTO bons_commande (numero, fournisseur_id, fournisseur, da_id, notes, source_module, type)
        VALUES (%s,%s,%s,%s,%s,%s,%s)
        RETURNING id
    """, (
        tmp,
        fournisseur["id"],
        fournisseur["nom"],
        data.da_id,
        data.notes,
        "INVENTORY",
        "STANDARD",
    ), fetch_one=True)
    bc_id = bc_row["id"] if bc_row else None
    if not bc_id:
        raise HTTPException(500, "Impossible de créer le bon de commande")

    numero = finalize_number(db, "bons_commande", "numero", bc_id, "BC", year)
    for ligne in data.lignes:
        exe(db, """
            INSERT INTO bc_lignes (bc_id, materiau_id, description, quantite, unite)
            VALUES (%s,%s,%s,%s,%s)
        """, (bc_id, ligne.materiau_id, ligne.description, ligne.quantite, ligne.unite))

    log_activity(
        db,
        action="CREATE",
        entity_type="BC",
        entity_id=bc_id,
        entity_numero=numero,
        user_id=user.get("id"),
        user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        new_value=data.dict(),
        changes_summary=f"BC {numero} créée depuis Inventaire",
        ip_address=request.client.host if request and request.client else None,
    )
    return {"id": bc_id, "bc_numero": numero, "message": "Bon de commande créé"}


@router.post("/receipts/{br_id}/post", dependencies=[Depends(require_manager_or_admin)])
@atomic
def post_inventory_receipt(
    br_id: int,
    payload: dict,
    user=Depends(get_current_user),
    db=Depends(get_db),
    request: Request = None,
):
    br = q(db, "SELECT * FROM bons_reception WHERE id=%s", (br_id,), fetch_one=True)
    if not br:
        raise HTTPException(404, "BR introuvable")
    if br.get("posted_to_stock"):
        raise HTTPException(409, "BR deja poste au stock")

    lines = q(db, """
        SELECT brl.id, brl.bc_ligne_id, brl.quantite_recue, brl.quantite_commandee,
               COALESCE(brl.prix_unitaire_snapshot, brl.prix_unitaire, 0) AS prix_unitaire,
               bcl.materiau_id, bcl.unite, m.nom materiau_nom, m.stock_actuel
        FROM br_lignes brl
        JOIN bc_lignes bcl ON bcl.id = brl.bc_ligne_id
        LEFT JOIN materiaux m ON m.id = bcl.materiau_id
        WHERE brl.br_id = %s
        ORDER BY brl.id
    """, (br_id,))
    if not lines:
        raise HTTPException(400, "BR sans lignes")

    reference = payload.get("reference") or br.get("numero")
    warehouse_location = payload.get("warehouse_location")
    received_by = payload.get("received_by") or user.get("id")
    lot_number = payload.get("lot_number")
    serial_number = payload.get("serial_number")
    unit_cost_override = payload.get("unit_cost")

    stock_updates = []
    for line in lines:
        material_id = line.get("materiau_id")
        quantity = float(payload.get("quantite_recue") or line.get("quantite_recue") or line.get("quantite_commandee") or 0)
        if not material_id or quantity <= 0:
            continue

        already_posted = q(db, """
            SELECT id FROM mouvements_stock
            WHERE document_type='BR' AND document_id=%s AND materiau_id=%s
            LIMIT 1
        """, (br_id, material_id), fetch_one=True)
        if already_posted:
            continue

        material = q(db, "SELECT stock_actuel FROM materiaux WHERE id=%s", (material_id,), fetch_one=True)
        if not material:
            continue

        before = float(material.get("stock_actuel") or 0)
        after = before + quantity
        unit_cost = float(unit_cost_override if unit_cost_override is not None else line.get("prix_unitaire") or 0)

        exe(db, "UPDATE materiaux SET stock_actuel=%s WHERE id=%s", (after, material_id))
        exe(db, """
            INSERT INTO mouvements_stock
              (materiau_id, type, quantite, stock_avant, stock_apres, motif,
               document_type, document_id, reference, lot_number, serial_number, unit_cost)
            VALUES (%s, 'ENTREE', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (
            material_id,
            quantity,
            before,
            after,
            f"Réception Inventaire {reference}",
            'BR',
            br_id,
            reference,
            lot_number,
            serial_number,
            unit_cost,
        ))

        if lot_number:
            exe(db, """
                INSERT INTO stock_lots (materiau_id, lot_number, serial_number, quantity, unit_cost, location)
                VALUES (%s,%s,%s,%s,%s,%s)
                ON CONFLICT (materiau_id, lot_number, serial_number)
                DO UPDATE SET
                  quantity = stock_lots.quantity + EXCLUDED.quantity,
                  unit_cost = EXCLUDED.unit_cost,
                  location = COALESCE(EXCLUDED.location, stock_lots.location),
                  updated_at = NOW()
            """, (material_id, lot_number, serial_number, quantity, unit_cost, warehouse_location))

        stock_updates.append({
            "materiau_id": material_id,
            "quantite": quantity,
            "stock_avant": before,
            "stock_apres": after,
        })

    exe(db, """
        UPDATE bons_reception
        SET posted_to_stock=TRUE,
            received_by=%s,
            warehouse_location=COALESCE(%s, warehouse_location),
            date_reception=COALESCE(date_reception, CURRENT_DATE)
        WHERE id=%s
    """, (received_by, warehouse_location, br_id))

    log_activity(
        db,
        action="POST_RECEIPT",
        entity_type="BR",
        entity_id=br_id,
        entity_numero=br.get("numero"),
        user_id=user.get("id"),
        user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        new_value={"posted_to_stock": True, "reference": reference, "updates": stock_updates},
        changes_summary=f"BR {br.get('numero')} posté au stock",
        ip_address=request.client.host if request and request.client else None,
    )

    return {"message": "Réception postée au stock", "updates": stock_updates}
