"""SOFEM MES v10.0 — OF Core with ISO 9001 Snapshots & Audit Logging"""

import logging
import json
import base64
_logger = logging.getLogger("sofem-of")
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel

from database import get_db, q, exe, exe_raw, begin, commit, rollback, serialize, temp_numero, finalize_number, cancel_document, log_activity, create_document_snapshot, get_next_id, validate_and_get_id, atomic, exe_id, transaction
from safe_files import validate_upload, safe_file_response, clean_filename
from activity_logger import log_database_operation, log_status_transition, log_function_call, log_delete, log_with_data
from auth import require_any_role, require_manager_or_admin, require_roles_decorator, get_current_user
from access_policy import redact_for_role

# Who may change a work order (status, cancel). A workshop chief only changes the OFs he leads
# (_can_access_of), the same ones he sees in the list.
OF_WRITE_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER"]
from models import OFCreate, OFUpdate, BOMOverride, CancelRequest
from routes.settings import get_all_settings
from routes.variants import resolve_variant

logger = logging.getLogger("sofem-of")

router = APIRouter(prefix="/api/of", tags=["of"])


# ── Full OF fetch ─────────────────────────────────────────

def get_of_full(db, of_id):
    of = q(db, """
        SELECT o.*,
               p.nom produit_nom, p.code produit_code, p.prix_vente_ht produit_prix_actuel,
               (cp.prenom||' '||cp.nom) chef_projet_nom,
               c.nom client_nom, c.matricule_fiscal client_mf,
               c.adresse client_adresse, c.ville client_ville,
               c.telephone client_tel,
               cc.numero commande_numero
        FROM ordres_fabrication o
        JOIN produits p ON o.produit_id = p.id
        LEFT JOIN users cp ON cp.id = o.chef_projet_id
        LEFT JOIN clients c ON c.id = o.client_id
        LEFT JOIN commandes_client cc ON cc.id = o.commande_id
        WHERE o.id = %s
    """, (of_id,), fetch_one=True)
    if not of:
        return None
    of["operations"] = q(db, """
        SELECT op.id, op.of_id, op.ordre, op.nom as operation_nom, op.statut,
               op.debut, op.fin, op.duree_reelle, op.machine_id,
               COALESCE(op.mode_calcul_mo, 'AUTO') AS mode_calcul_mo,
               op.montant_mo_pcs, op.montant_mo_heure,
               m.id machine_id, m.nom machine_nom, m.code machine_code,
               COALESCE(array_to_string(array_agg(DISTINCT (o2.prenom || ' ' || o2.nom) ORDER BY (o2.prenom || ' ' || o2.nom)), ', '), '') operateurs_noms
        FROM of_operations op
        LEFT JOIN machines m ON m.id = op.machine_id
        LEFT JOIN op_operateurs oo ON oo.of_operation_id = op.id
        LEFT JOIN operateurs o2 ON o2.id = oo.operateur_id
        WHERE op.of_id = %s
        GROUP BY op.id, op.of_id, op.ordre, op.nom, op.statut, op.debut, op.fin, op.duree_reelle,
                 op.mode_calcul_mo, op.montant_mo_pcs, op.montant_mo_heure,
                 op.machine_id, m.id, m.nom, m.code
        ORDER BY op.ordre, op.id
    """, (of_id,))
    of["bom"] = q(db, """
        SELECT ob.*, m.nom materiau_nom, m.code materiau_code,
               m.unite, m.stock_actuel, ob.quantite_planifiee AS quantite_requise
        FROM of_bom ob JOIN materiaux m ON m.id = ob.materiau_id
        WHERE ob.of_id = %s ORDER BY m.nom
    """, (of_id,))
    return of


# ── Auto-create DAs for material shortfalls ───────────────

def auto_create_das(db, of_id, of_numero, produit_id, quantite, bom_overrides):
    """Always reads from of_bom table — must be called AFTER of_bom is saved."""
    year = datetime.now().year
    das = []
    saved = q(db, """
        SELECT ob.materiau_id, ob.quantite_planifiee
        FROM of_bom ob WHERE ob.of_id = %s
    """, (of_id,))
    if saved:
        lines = [{"materiau_id": r.get("materiau_id"),
                  "quantite_requise": float(r.get("quantite_planifiee") or 0)} for r in saved]
    else:
        raw = q(db, """
            SELECT materiau_id, quantite_par_unite * %s AS quantite_requise
            FROM bom WHERE produit_id = %s
        """, (quantite, produit_id))
        lines = [{"materiau_id": r.get("materiau_id"),
                  "quantite_requise": float(r.get("quantite_requise") or 0)} for r in raw]

    for line in lines:
        mat = q(db, "SELECT * FROM materiaux WHERE id=%s", (line["materiau_id"],), fetch_one=True)
        if not mat:
            continue
        try:
            needed  = float(line.get("quantite_requise") or 0)
            stock   = float(mat.get("stock_actuel") or 0)
            minimum = float(mat.get("stock_minimum") or 0)
            if stock >= needed:
                continue
            shortfall = needed - stock
            # Request only the shortfall needed for this OF (do not add safety stock or minimums)
            da_qty = round(shortfall, 3)
            urgence = "URGENT" if shortfall > stock * 0.5 else "NORMAL"

            # Check if DA already exists for this OF/material combination
            existing_da = q(db, """
                SELECT id FROM demandes_achat 
                WHERE of_id = %s AND materiau_id = %s AND statut != 'CANCELLED'
                LIMIT 1
            """, (of_id, mat.get("id")), fetch_one=True)
            if existing_da:
                continue  # Skip if DA already exists for this material

            # Race-free DA numbering: insert with temp, finalize with id
            tmp = temp_numero("DA", db)
            da_row = q(db, """
                INSERT INTO demandes_achat
                  (numero, of_id, materiau_id, description, quantite, unite, urgence, statut, notes)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'PENDING', %s)
                RETURNING id
            """, (tmp, of_id, mat.get("id"),
                  f"Auto — {mat.get('nom', '—')} pour {of_numero}",
                  da_qty, mat.get("unite", "pcs"), urgence,
                  f"Stock:{stock} | Requis:{needed} | Manque:{shortfall}"), fetch_one=True)
            da_id = da_row["id"] if da_row else None
            if not da_id:
                continue
            da_num = finalize_number(db, "demandes_achat", "numero", da_id, "DA", year)
            das.append({"da_numero": da_num, "materiau": mat.get("nom", "—"), "quantite": da_qty})
        except (ValueError, TypeError):
            pass  # Skip if quantites invalid
    return das


def _user_role(user: dict) -> str:
    return str((user or {}).get("role") or "").upper()


def _user_numeric_id(user: dict) -> Optional[int]:
    raw = (user or {}).get("sub") or (user or {}).get("id")
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


def _can_access_of(db, of_row: dict, user: dict) -> bool:
    role = _user_role(user)
    user_id = _user_numeric_id(user)

    if role in ("ADMIN", "MANAGER", "SUPERVISOR"):
        return True

    if role == "CHEF_ATELIER":
        return user_id is not None and int(of_row.get("chef_projet_id") or 0) == user_id

    if role == "OPERATOR":
        operateur_id = (user or {}).get("operateur_id")
        if not operateur_id:
            return False
        linked = q(db, """
            SELECT 1
            FROM of_operations op
            JOIN op_operateurs oo ON oo.of_operation_id = op.id
            WHERE op.of_id = %s AND oo.operateur_id = %s
            LIMIT 1
        """, (of_row.get("id"), operateur_id), fetch_one=True)
        return bool(linked)

    return True


# ── LATE COUNT (menu badge) ───────────────────────────────
# Declared before "/{of_id}", which would otherwise capture "late-count".

@router.get("/late-count")
def late_of_count(user=Depends(require_any_role), db=Depends(get_db)):
    """Open work orders past their due date: same rule as `retard` on the dashboard and `isLate` on the OF list."""
    row = q(db, """
        SELECT COUNT(*) AS n FROM ordres_fabrication
        WHERE date_echeance < CURRENT_DATE AND statut NOT IN ('COMPLETED', 'CANCELLED')
    """, fetch_one=True)
    return {"count": int((row or {}).get("n") or 0)}


# ── LIST OF ───────────────────────────────────────────────

@router.get("")
def list_of(statut: Optional[str] = None, priorite: Optional[str] = None,
            client: Optional[str] = None,
            limit: int = 100, offset: int = 0,
            user=Depends(require_any_role), db=Depends(get_db)):
    """
    Returns a paginated list of OFs.
    Default limit reduced to 100 (was 500). Use offset for pagination.
    Operations are fetched in ONE batched query — not one per OF.
    """
    sql = """
        SELECT o.*,
               COALESCE(p.nom, '[Produit supprimé]') produit_nom,
               COALESCE(p.code, '—') produit_code,
               COALESCE(p.prix_vente_ht, 0) produit_prix_actuel,
               COALESCE(ois.produit_prix_unitaire, 0) invoice_snapshot_prix,
               (cp.prenom||' '||cp.nom) chef_projet_nom,
               c.nom client_nom, c.matricule_fiscal client_mf,
               bl.numero bl_numero, bl.statut bl_statut, bl.id bl_id
        FROM ordres_fabrication o
        LEFT JOIN produits p ON o.produit_id = p.id
        LEFT JOIN of_invoice_snapshot ois ON ois.of_id = o.id
        LEFT JOIN users cp ON cp.id = o.chef_projet_id
        LEFT JOIN clients c ON c.id = o.client_id
        LEFT JOIN bons_livraison bl ON bl.of_id = o.id
        WHERE 1=1
    """
    params = []
    role = _user_role(user)
    user_id = _user_numeric_id(user)
    if role == "CHEF_ATELIER" and user_id is not None:
        sql += " AND o.chef_projet_id=%s"
        params.append(user_id)
    elif role == "OPERATOR":
        if not (user or {}).get("operateur_id"):
            return []          # an operator account not linked to an operator sees no work order
        sql += " AND EXISTS (SELECT 1 FROM of_operations op JOIN op_operateurs oo ON oo.of_operation_id = op.id WHERE op.of_id = o.id AND oo.operateur_id=%s)"
        params.append(user.get("operateur_id"))
    if statut:   sql += " AND o.statut=%s";   params.append(statut)
    if priorite: sql += " AND o.priorite=%s"; params.append(priorite)
    if client:   sql += " AND o.client_id=%s";   params.append(int(client))
    sql += f" ORDER BY o.created_at DESC LIMIT {int(limit)} OFFSET {int(offset)}"
    ofs = q(db, sql, params)

    if not ofs:
        # Ensure consistent JSON shape for empty results: return an empty list
        return []

    # ── Batch-fetch all operations in ONE query (eliminates N+1) ──
    of_ids = [of["id"] for of in ofs]
    placeholders = ",".join(["%s"] * len(of_ids))
    all_ops = q(db, f"""
        SELECT op.id, op.of_id, op.ordre, op.nom operation_nom, op.statut,
               op.debut, op.fin, op.duree_reelle, op.machine_id,
               m.nom machine_nom,
               COALESCE(array_to_string(array_agg(DISTINCT oo.operateur_id::text ORDER BY oo.operateur_id::text), ','), '') operateur_ids,
               COALESCE(
                   array_to_string(array_agg(DISTINCT (o2.prenom || ' ' || o2.nom) ORDER BY o2.prenom || ' ' || o2.nom), ', '),
                   ''
               ) operateurs_noms
        FROM of_operations op
        LEFT JOIN machines m ON m.id = op.machine_id
        LEFT JOIN op_operateurs oo ON oo.of_operation_id = op.id
        LEFT JOIN operateurs o2 ON o2.id = oo.operateur_id
        WHERE op.of_id IN ({placeholders})
        GROUP BY op.id, op.of_id, op.ordre, op.nom, op.statut,
                 op.debut, op.fin, op.duree_reelle, op.machine_id, m.nom
        ORDER BY op.of_id, op.ordre, op.id
    """, of_ids)

    # Group by of_id in Python — O(n) single pass
    ops_by_of: dict = {}
    for op in all_ops:
        ops_by_of.setdefault(op["of_id"], []).append(op)

    for of in ofs:
        of["operations"] = ops_by_of.get(of["id"], [])

    # Serialize results and guarantee we always return a JSON array
    serialized = serialize(ofs)
    if serialized is None:
        return []
    if isinstance(serialized, dict):
        serialized = [serialized]
    return redact_for_role(serialized, role)


# ── GET single OF ─────────────────────────────────────────

@router.get("/{of_id}")
def get_of(of_id: int, user=Depends(require_any_role), db=Depends(get_db)):
    of = get_of_full(db, of_id)
    if not of:
        raise HTTPException(404, "OF non trouvé")
    if not _can_access_of(db, of, user):
        raise HTTPException(403, "Accès refusé pour cet OF")

    # CRITICAL: Freeze price for legacy OFs on first view
    # This ensures old OFs created before frozen pricing feature get their price locked
    current_snapshot = float(of.get("produit_prix_snapshot") or 0)
    current_price = float(of.get("produit_prix_actuel") or 0)
    
    if current_snapshot <= 0 and current_price > 0:
        # Lock the current product price as frozen snapshot
        exe(db, "UPDATE ordres_fabrication SET produit_prix_snapshot=%s WHERE id=%s",
            (current_price, of_id))
        of["produit_prix_snapshot"] = current_price
        logger.info(f"Froze price for legacy OF {of_id}: {current_price}")

    # Cost summary
    try:
        bom = q(db, """
            SELECT ob.quantite_planifiee, m.prix_unitaire
            FROM of_bom ob JOIN materiaux m ON m.id = ob.materiau_id
            WHERE ob.of_id = %s
        """, (of_id,))
        total_mat = sum(float(b.get("quantite_planifiee") or 0) * float(b.get("prix_unitaire") or 0) for b in bom)

        ops = q(db, """
            SELECT op.id, op.duree_reelle, op.nom operation_nom,
                   COALESCE(array_to_string(array_agg(DISTINCT o2.taux_horaire::text), ','), '') taux_h,
                   COALESCE(array_to_string(array_agg(DISTINCT o2.taux_piece::text), ','), '') taux_p,
                   COALESCE(array_to_string(array_agg(DISTINCT o2.type_taux::text), ','), '') type_t
            FROM of_operations op
            LEFT JOIN op_operateurs oo ON oo.of_operation_id = op.id
            LEFT JOIN operateurs o2 ON o2.id = oo.operateur_id
            WHERE op.of_id = %s 
            GROUP BY op.id, op.duree_reelle, op.nom
        """, (of_id,))
        qte = int(of.get("quantite", 1))
        total_mo = 0
        for op in ops:
            dur = float(op.get("duree_reelle") or 0) / 60
            mult = 1 if "autocad" in str(op.get("operation_nom", "")).lower() else qte
            try:
                th = float((op.get("taux_h") or "0").split(",")[0])
                tp = float((op.get("taux_p") or "0").split(",")[0])
                tt = (op.get("type_t") or "HORAIRE").split(",")[0]
                if tt == "HORAIRE":   total_mo += dur * mult * th
                elif tt == "PIECE":   total_mo += mult * tp
                else:                 total_mo += dur * mult * th + mult * tp
            except Exception as e:
                logger.warning(f"Cost calc error for op in OF {of_id}: {e}")

        st_cost = float(of.get("sous_traitant_cout") or 0)
        of["cout_matieres"]       = round(total_mat, 3)
        of["cout_main_oeuvre"]    = round(total_mo, 3)
        of["cout_sous_traitance"] = round(st_cost, 3)
        of["cout_revient"]        = round(total_mat + total_mo + st_cost, 3)
    except Exception as e:
        logger.warning(f"Cost summary failed for OF {of_id}: {e}")

    return redact_for_role(serialize(of), _user_role(user))


# ── CREATE OF ─────────────────────────────────────────────

@router.post("", status_code=201, dependencies=[Depends(require_manager_or_admin)])
@log_database_operation(action="CREATE", entity_type="OF")
@atomic
def create_of(data: OFCreate, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    year = datetime.now().year

    # Get product info (including current price for snapshot)
    produit = q(db, "SELECT * FROM produits WHERE id=%s", (data.produit_id,), fetch_one=True)
    if not produit:
        raise HTTPException(404, "Produit non trouvé")
    
    produit_prix_snapshot = float(produit.get("prix_vente_ht", 0))

    # ── Variant (configure-to-order) snapshot ──────────────────────────────
    # Resolve the chosen options once: variant_key (ties to pricing), a price
    # delta folded into the price snapshot, and option-driven extra components
    # folded into the OF BOM below. The variant lives on this OF, not in product
    # master data — no SKU explosion, no per-variant stock.
    variant_key, variant_price_delta, variant_bom_extra = None, 0.0, []
    if produit.get("is_configurable") and data.selections:
        rv = resolve_variant(db, data.produit_id, data.selections)
        variant_key = rv["variant_key"] or None
        variant_price_delta = rv["price_delta"]
        produit_prix_snapshot += variant_price_delta
        variant_bom_extra = [(e["materiau_id"], float(e["quantity"]) * data.quantite)
                             for e in rv["bom_extra"] if e.get("materiau_id")]
    elif data.variant_key:
        variant_key = data.variant_key
    variant_selections_json = json.dumps(data.selections) if data.selections else None

    # ── Race-free OF numbering: check next ID, insert with auto-increment ──
    next_expected_id = get_next_id(db, "ordres_fabrication")
    _logger.debug(f"Creating OF: next expected ID = {next_expected_id}")
    
    tmp = temp_numero("OF", db)
    of_row = q(db, """
        INSERT INTO ordres_fabrication
          (numero, produit_id, quantite, priorite, statut,
           chef_projet_id, client_id, plan_numero,
           atelier, date_echeance, notes,
           sous_traitant, sous_traitant_op, sous_traitant_cout,
           produit_prix_snapshot,
           variant_key, variant_selections, variant_price_delta)
        VALUES (%s,%s,%s,%s,'DRAFT',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        RETURNING id
    """, (tmp, data.produit_id, data.quantite, data.priorite,
          data.chef_projet_id, data.client_id, data.plan_numero,
          data.atelier, data.date_echeance, data.notes,
          data.sous_traitant, data.sous_traitant_op, data.sous_traitant_cout,
          produit_prix_snapshot,
          variant_key, variant_selections_json, variant_price_delta), fetch_one=True)
    of_id = of_row["id"] if of_row else None
    if not of_id:
        raise ValueError("Failed to create OF record")
    
    # ── Validate ID is sequential (MAX+1) ──
    validate_and_get_id(db, "ordres_fabrication", of_id)
    numero = finalize_number(db, "ordres_fabrication", "numero", of_id, "OF", year)

    # Dynamic operations
    for i, op in enumerate(data.operations):
        op_row = q(db, """
            INSERT INTO of_operations (of_id, ordre, nom, machine_id, statut)
            VALUES (%s,%s,%s,%s,'PENDING')
            RETURNING id
        """, (of_id, op.ordre if op.ordre else i + 1, op.operation_nom, op.machine_id), fetch_one=True)
        op_id = op_row["id"] if op_row else None
        if op_id:
            for oper_id in op.operateur_ids:
                exe(db, "INSERT INTO op_operateurs (of_operation_id, operateur_id) VALUES (%s,%s) ON CONFLICT DO NOTHING",
                    (op_id, oper_id))

    # BOM
    bom_src = data.bom_overrides if data.bom_overrides else []
    if not bom_src:
        raw = q(db, "SELECT materiau_id, quantite_par_unite*%s qr FROM bom WHERE produit_id=%s",
                (data.quantite, data.produit_id))
        try:
            bom_src = [BOMOverride(materiau_id=r.get("materiau_id"),
                                   quantite_requise=float(r.get("qr") or 0)) for r in raw]
        except (ValueError, TypeError):
            bom_src = []
    else:
        # Frontend sends `bom_overrides` as total planned quantities for the OF
        # Do not multiply again by `data.quantite` to avoid double-counting.
        bom_src = [BOMOverride(
            materiau_id=b.materiau_id,
            quantite_requise=round(float(b.quantite_requise), 6)
        ) for b in bom_src]

    # ── Fold variant option-driven components into the BOM (aggregate by materiau)
    if variant_bom_extra:
        agg = {}
        for b in bom_src:
            if b.materiau_id:
                agg[b.materiau_id] = agg.get(b.materiau_id, 0.0) + float(b.quantite_requise)
        for mid, qte in variant_bom_extra:
            agg[mid] = agg.get(mid, 0.0) + qte
        bom_src = [BOMOverride(materiau_id=mid, quantite_requise=round(qte, 6))
                   for mid, qte in agg.items()]

    # ── SAVE BOM TO of_bom TABLE ──
    # This allows the detail modal to display materials correctly
    for bom_item in bom_src:
        if bom_item.materiau_id:
            exe(db, """
                INSERT INTO of_bom (of_id, materiau_id, quantite_planifiee)
                VALUES (%s, %s, %s)
            """, (of_id, bom_item.materiau_id, bom_item.quantite_requise))

    # Auto BL — race-free numbering
    bl_numero = None
    try:
        tmp_bl = temp_numero("BL", db)
        dest, addr = "SOFEM", "Route Sidi Salem 2.5KM, Sfax"
        if data.client_id:
            cl = q(db, "SELECT nom,adresse FROM clients WHERE id=%s", (data.client_id,), fetch_one=True)
            if cl:
                dest = cl["nom"]
                addr = cl["adresse"] or addr
        
        # ── CRITICAL VALIDATION: Ensure of_id is valid ──
        if not of_id or of_id <= 0:
            raise ValueError(f"Invalid OF ID: {of_id}")
        logger.debug(f"Auto-creating BL for OF {of_id}: dest={dest}, addr={addr}")
        
        bl_row = q(db, """
            INSERT INTO bons_livraison (numero, of_id, quantite, destinataire, adresse, statut)
            VALUES (%s,%s,%s,%s,%s,'DRAFT')
            RETURNING id
        """, (tmp_bl, of_id, data.quantite, dest, addr), fetch_one=True)
        bl_id = bl_row["id"] if bl_row else None
        if bl_id:
            bl_numero = finalize_number(db, "bons_livraison", "numero", bl_id, "BL", year)
            logger.info(f"Auto-created BL {bl_numero} for OF {of_id}")
        else:
            raise ValueError("Failed to create BL record")
    except Exception as e:
        logger.warning(f"Auto BL creation failed for OF {of_id}: {e}")

    das = auto_create_das(db, of_id, numero, data.produit_id, data.quantite, data.bom_overrides)

    # Save immutable invoice snapshot for this OF
    # This data will be used when printing factures - never recalculated
    montant_vente_ht = data.quantite * produit_prix_snapshot

    # Calculate estimated material costs at OF creation — reuse the merged BOM
    # built above (product BOM/overrides + variant extras), so variant-driven
    # components are reflected in the cost and margin snapshot.

    # Calculate material cost from BOM at creation time
    estimated_material_cost = 0
    for bom_item in bom_src:
        mat = q(db, "SELECT prix_unitaire FROM materiaux WHERE id=%s", (bom_item.materiau_id,), fetch_one=True)
        if mat:
            estimated_material_cost += float(bom_item.quantite_requise) * float(mat.get("prix_unitaire", 0))
    
    # Calculate estimated labor costs from operations
    estimated_labor_cost = 0
    for op in data.operations:
        for oper_id in op.operateur_ids:
            oper = q(db, "SELECT taux_horaire, taux_piece, type_taux FROM operateurs WHERE id=%s", (oper_id,), fetch_one=True)
            if oper:
                if op.operation_nom and "autocad" in str(op.operation_nom).lower():
                    # AutoCAD - pay once per operation
                    if oper.get("type_taux") == "PIECE":
                        estimated_labor_cost += float(oper.get("taux_piece", 0))
                else:
                    # Regular operation - pay per quantity
                    if oper.get("type_taux") == "PIECE":
                        estimated_labor_cost += data.quantite * float(oper.get("taux_piece", 0))
                    elif oper.get("type_taux") == "HORAIRE":
                        estimated_labor_cost += float(oper.get("taux_horaire", 0))  # Estimate 1 hour
    
    estimated_total_cost = estimated_material_cost + estimated_labor_cost + float(data.sous_traitant_cout or 0)
    estimated_margin = montant_vente_ht - estimated_total_cost
    margin_pct = (estimated_margin / montant_vente_ht * 100) if montant_vente_ht > 0 else 0
    
    try:
        exe(db, """
            INSERT INTO of_invoice_snapshot
            (of_id, produit_id, produit_nom, produit_code, produit_prix_unitaire,
             quantite_of, montant_vente_ht, 
             cost_materiel_estime, cost_main_oeuvre_estime, cost_sous_traitance,
             cost_total_estime, marge_brute_estime, marge_pourcentage, created_by)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (of_id) DO UPDATE SET
                produit_id = EXCLUDED.produit_id,
                produit_nom = EXCLUDED.produit_nom,
                produit_code = EXCLUDED.produit_code,
                produit_prix_unitaire = EXCLUDED.produit_prix_unitaire,
                quantite_of = EXCLUDED.quantite_of,
                montant_vente_ht = EXCLUDED.montant_vente_ht,
                cost_materiel_estime = EXCLUDED.cost_materiel_estime,
                cost_main_oeuvre_estime = EXCLUDED.cost_main_oeuvre_estime,
                cost_sous_traitance = EXCLUDED.cost_sous_traitance,
                cost_total_estime = EXCLUDED.cost_total_estime,
                marge_brute_estime = EXCLUDED.marge_brute_estime,
                marge_pourcentage = EXCLUDED.marge_pourcentage
        """, (of_id, data.produit_id, produit.get("nom"), produit.get("code"),
              produit_prix_snapshot, data.quantite, montant_vente_ht,
              estimated_material_cost, estimated_labor_cost, data.sous_traitant_cout or 0,
              estimated_total_cost, estimated_margin, margin_pct,
              user.get("id") if user else None))
        logger.info(f"OF {numero}: Invoice snapshot saved with estimated costs - Material: {estimated_material_cost}, Labor: {estimated_labor_cost}")
    except Exception as e:
        logger.warning(f"Failed to save invoice snapshot for OF {of_id}: {e}")
    
    # ─ ISO 9001: Log OF creation ──────────────────────────────────────────
    # (Snapshot created above for historical pricing reference - NOT locked)
    user_nom = f"{user.get('prenom','')} {user.get('nom','')}".strip() if user else "SYSTEM"
    log_activity(
        db,
        action='CREATE',
        entity_type='OF',
        entity_id=of_id,
        entity_numero=numero,
        user_id=user.get("id") if user else None,
        user_nom=user_nom,
        new_value={
            'produit': produit.get('nom'),
            'quantite': data.quantite,
            'priorite': data.priorite,
            'prix_snapshot': float(produit_prix_snapshot),
            'estimated_margin': float(estimated_margin),
            'margin_pct': float(margin_pct)
        },
        changes_summary=f"OF {numero} créé pour {produit.get('nom')} qty={data.quantite}",
        reason='Normal OF creation',
        application_module='OF.CREATE'
    )

    # ─ ERP / ISO 9001: every OF belongs to a sales order ──────────────────
    # Link to an existing order when provided (one CMD → many OFs), otherwise
    # auto-create the order this production fulfils so it surfaces in Commandes
    # Client with a real, derived production/invoicing status.
    commande_id = None
    try:
        if data.commande_id:
            exists = q(db, "SELECT id FROM commandes_client WHERE id=%s", (data.commande_id,), fetch_one=True)
            if not exists:
                raise HTTPException(404, "Commande client introuvable")
            exe(db, "UPDATE ordres_fabrication SET commande_id=%s WHERE id=%s", (data.commande_id, of_id))
            commande_id = data.commande_id
        else:
            from routes.devis import create_commande_from_of
            commande_id = create_commande_from_of(db, of_id, user)
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"OF→Commande linkage failed for OF {of_id}: {e}")

    return {
        "id": of_id,
        "numero": numero,
        "bl_numero": bl_numero,
        "das_crees": das,
        "commande_id": commande_id,
        "message": f"OF {numero} créé" + (f" — {len(das)} DA(s)" if das else ""),
    }


# ── UPDATE OF ─────────────────────────────────────────────

@router.put("/{of_id}", dependencies=[Depends(require_roles_decorator(OF_WRITE_ROLES))])
@log_status_transition(entity_type="OF")
def update_of(of_id: int, data: OFUpdate,
              user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    of = q(db, "SELECT id,statut,quantite,produit_id,numero,chef_projet_id FROM ordres_fabrication WHERE id=%s",
           (of_id,), fetch_one=True)
    if not of:
        raise HTTPException(404, "OF non trouvé")
    if not _can_access_of(db, of, user):
        raise HTTPException(403, "Accès refusé pour cet OF")
    
    # Extract user information for audit logging
    user_id = user.get("id") if isinstance(user, dict) else getattr(user, "id", None)
    user_email = user.get("email") if isinstance(user, dict) else getattr(user, "email", None)
    user_role = user.get("role") if isinstance(user, dict) else getattr(user, "role", None)

    # DRAFT → APPROVED: check stock, create DAs, warn on shortfall
    if data.statut == "APPROVED" and of["statut"] == "DRAFT":
        bom = q(db, """
            SELECT ob.quantite_planifiee, m.nom, m.unite,
                   m.stock_actuel, m.stock_minimum, m.id materiau_id
            FROM of_bom ob JOIN materiaux m ON m.id = ob.materiau_id
            WHERE ob.of_id = %s
        """, (of_id,))
        shortfalls = []
        for b in bom:
            try:
                needed = float(b.get("quantite_planifiee") or 0)
                stock  = float(b.get("stock_actuel") or 0)
                if stock < needed:
                    shortfalls.append({
                        "materiau": b.get("nom", "—"), "unite": b.get("unite", "pcs"),
                        "stock": stock, "requis": needed,
                        "manque": round(needed - stock, 3),
                    })
            except (ValueError, TypeError) as e:
                logger.warning(f"Error calculating stock for material {b.get('id')}: {e}")
        if shortfalls:
            # Commit DAs + APPROVED + audit together BEFORE the 409 below: the 409 is the
            # expected outcome here, so it must not roll these writes back.
            with transaction(db):
                das = auto_create_das(db, of_id, of.get("numero"), of.get("produit_id"), float(of.get("quantite") or 0), [])
                exe(db, "UPDATE ordres_fabrication SET statut='APPROVED' WHERE id=%s", (of_id,))
            
                # Log approval with stock shortfall
                log_activity(
                    db,
                    action="OF_APPROVED_WITH_SHORTFALL",
                    entity_type="OF",
                    entity_id=of_id,
                    entity_numero=of.get("numero"),
                    user_id=user_id,
                    user_email=user_email,
                    user_role=user_role,
                    old_value={"statut": of["statut"]},
                    new_value={"statut": "APPROVED"},
                    changes_summary=f"OF approved with stock shortfall ({len(shortfalls)} materials). {len(das)} purchase orders created.",
                    reason="Stock insufficient for production",
                    application_module="ordres_fabrication"
                )
            
            raise HTTPException(409, {
                "message": "OF approuvé — stock insuffisant, DAs créées. Démarrage bloqué jusqu'à réception.",
                "shortfalls": shortfalls,
                "das_crees": das,
                "statut": "APPROVED",
            })

    # APPROVED → IN_PROGRESS: block if pending DAs exist
    if data.statut == "IN_PROGRESS" and of["statut"] == "APPROVED":
        pending_das = q(db, """
            SELECT COUNT(*) n FROM demandes_achat
            WHERE of_id = %s AND statut IN ('PENDING', 'ORDERED')
        """, (of_id,), fetch_one=True)["n"]
        if pending_das > 0:
            raise HTTPException(409, {
                "message": f"Démarrage bloqué — {pending_das} DA(s) en attente de réception",
                "pending_das": pending_das,
                "statut": "APPROVED",
            })

    # ── Build the field update list ──────────────────────────
    fields, params = [], []
    for f, v in data.dict(exclude_none=True).items():
        fields.append(f"{f}=%s")
        params.append(v)

    # Get settings BEFORE transaction (cannot use inside transaction)
    deduct_stock_enabled = get_all_settings(db).get("stock_deduction_auto", True)

    # Two deduction modes supported:
    # 1) Reservation on APPROVED (DRAFT -> APPROVED) — legacy behaviour
    # 2) Actual stock removal on START (APPROVED -> IN_PROGRESS) — requested behaviour
    deduct_on_approve = (
        data.statut == "APPROVED"
        and of["statut"] == "DRAFT"
        and deduct_stock_enabled
    )
    deduct_on_start = (
        data.statut == "IN_PROGRESS"
        and of["statut"] == "APPROVED"
        and deduct_stock_enabled
    )

    # Read BOM BEFORE opening the transaction if either mode is enabled
    bom = None
    if deduct_on_approve or deduct_on_start:
        bom = q(db, """
            SELECT ob.materiau_id, ob.quantite_planifiee AS quantite_requise,
                   m.nom, m.unite, m.stock_actuel
            FROM of_bom ob JOIN materiaux m ON m.id = ob.materiau_id
            WHERE ob.of_id = %s
        """, (of_id,))

    # ── Atomic: status, stock deduction and (on COMPLETED) snapshot + BL commit together ──
    with transaction(db):
        try:
            # 1. Update OF fields
            if fields:
                update_params = params + [of_id]
                exe(db, "UPDATE ordres_fabrication SET " + ",".join(fields) + " WHERE id=%s", update_params)
        
            # 2. Log status change if applicable
            if data.statut and data.statut != of["statut"]:
                old_status = of["statut"]
                new_status = data.statut
                log_activity(
                    db,
                    action="OF_STATUS_CHANGED",
                    entity_type="OF",
                    entity_id=of_id,
                    entity_numero=of.get("numero"),
                    user_id=user_id,
                    user_email=user_email,
                    user_role=user_role,
                    old_value={"statut": old_status},
                    new_value={"statut": new_status},
                    changes_summary=f"OF status changed from {old_status} to {new_status}",
                    application_module="ordres_fabrication"
                )

            # 3. Deduct stock atomically with the status change (on APPROVED or on START)
            deducted_materials = []
            if bom and (deduct_on_approve or deduct_on_start):
                for b in bom:
                    try:
                        materiau_id = b.get('materiau_id')
                        avant  = float(b.get("stock_actuel") or 0)
                        deduct = float(b.get("quantite_requise") or 0)

                        # Avoid double-deduction: skip if a SORTIE movement already recorded for this OF+material
                        exists = q(db, "SELECT 1 FROM mouvements_stock WHERE of_id=%s AND materiau_id=%s AND type='SORTIE' LIMIT 1", (of_id, materiau_id), fetch_one=True)
                        if exists:
                            logger.info(f"Skipping stock deduction for materiau {materiau_id} in OF {of_id}: already deducted")
                            continue

                        apres  = max(0.0, avant - deduct)
                        exe(db, "UPDATE materiaux SET stock_actuel=%s WHERE id=%s",
                            (apres, materiau_id))
                        motif_text = (f"Réservation matériaux — OF {of.get('numero')} approuvée" if deduct_on_approve
                                      else f"Sortie stock — OF {of.get('numero')} démarré")
                        exe(db, """
                            INSERT INTO mouvements_stock
                              (materiau_id, of_id, type, quantite, stock_avant, stock_apres, motif)
                            VALUES (%s, %s, 'SORTIE', %s, %s, %s, %s)
                        """, (materiau_id, of_id, deduct, avant, apres, motif_text))

                        # Track for summary logging
                        deducted_materials.append({
                            "materiau_nom": b.get('nom', 'Material'),
                            "materiau_code": b.get('code', '—'),
                            "quantite": deduct,
                            "unite": b.get('unite', 'pcs'),
                            "stock_avant": avant,
                            "stock_apres": apres
                        })

                        # Log stock deduction for audit trail
                        log_activity(
                            db,
                            action="STOCK_DEDUCTED",
                            entity_type="STOCK_MOVEMENT",
                            entity_id=of_id,
                            entity_numero=of.get("numero"),
                            user_id=user_id,
                            user_email=user_email,
                            user_role=user_role,
                            old_value={"stock_materiau": avant},
                            new_value={"stock_materiau": apres},
                            changes_summary=(f"Stock réservé: {b.get('nom', 'Material')} -{deduct} {b.get('unite')} ({avant}→{apres})" if deduct_on_approve
                                             else f"Stock sorti: {b.get('nom', 'Material')} -{deduct} {b.get('unite')} ({avant}→{apres})"),
                            reason=("OF approved - materials reserved for production" if deduct_on_approve else "OF started - materials removed from stock"),
                            application_module="stock_management"
                        )
                    except (ValueError, TypeError) as e:
                        logger.warning(f"Stock deduction error for material {b.get('materiau_id')} in OF {of_id}: {e}")
                        pass  # Skip if quantites invalid

        
            # 4. Log summary of stock deduction after successful commit
            if deducted_materials:
                materials_summary = "; ".join([
                    f"{m['materiau_nom']} -{m['quantite']}{m['unite']}"
                    for m in deducted_materials
                ])
                log_activity(
                    db,
                    action="OF_APPROVED_STOCK_RESERVED",
                    entity_type="OF",
                    entity_id=of_id,
                    entity_numero=of.get("numero"),
                    user_id=user_id,
                    user_email=user_email,
                    user_role=user_role,
                    old_value={"statut": of["statut"]},
                    new_value={"statut": "APPROVED", "stock_deducted": len(deducted_materials)},
                    changes_summary=f"OF approved with {len(deducted_materials)} materials reserved: {materials_summary}",
                    reason="Stock reservation for approved OF",
                    application_module="ordres_fabrication"
                )
                logger.info(f"OF {of_id} ({of.get('numero')}): {len(deducted_materials)} materials reserved during approval")
            
        except Exception as e:
            logger.error(f"update_of transaction failed for OF {of_id}: {e}")
            raise HTTPException(500, f"Error lors de la mise à jour automatic de stock: {e}")

        # ── SNAPSHOT UPDATE: When transitioning to COMPLETED ──
        # Update of_invoice_snapshot with actual costs at completion
        if data.statut == "COMPLETED" and of["statut"] != "COMPLETED":
            try:
                user_id = user.get("id") if isinstance(user, dict) else getattr(user, "id", None)
            
                # Calculate actual material and labor costs from of_completed_* tables
                material_costs = q(db, """
                    SELECT COALESCE(SUM(quantite_consommee * prix_unitaire), 0) as total
                    FROM of_completed_materials WHERE of_id=%s
                """, (of_id,), fetch_one=True)
                actual_material_cost = material_costs.get("total", 0) if material_costs else 0
            
                labor_costs = q(db, """
                    SELECT COALESCE(SUM(cout_reel), 0) as total
                    FROM of_completed_operations WHERE of_id=%s
                """, (of_id,), fetch_one=True)
                actual_labor_cost = labor_costs.get("total", 0) if labor_costs else 0
            
                # Get current snapshot to calculate new margin
                snapshot = q(db, """
                    SELECT montant_vente_ht, cost_sous_traitance
                    FROM of_invoice_snapshot WHERE of_id=%s
                """, (of_id,), fetch_one=True)
            
                if snapshot:
                    montant_vente_ht = snapshot.get("montant_vente_ht", 0)
                    sous_traitance = snapshot.get("cost_sous_traitance", 0)
                    total_actual_cost = actual_material_cost + actual_labor_cost + sous_traitance
                    actual_margin = montant_vente_ht - total_actual_cost
                    actual_margin_pct = (actual_margin / montant_vente_ht * 100) if montant_vente_ht > 0 else 0
                
                    # UPDATE snapshot with actual costs at completion
                    exe(db, """
                        UPDATE of_invoice_snapshot
                        SET cost_materiel_reel = %s,
                            cost_main_oeuvre_reel = %s,
                            cost_total_reel = %s,
                            marge_brute_reel = %s,
                            marge_pourcentage_reel = %s,
                            snapshot_at_completion = NOW(),
                            updated_by = %s
                        WHERE of_id = %s
                    """, (actual_material_cost, actual_labor_cost, total_actual_cost,
                          actual_margin, actual_margin_pct, user_id, of_id))
                
                    logger.info(f"OF {of_id}: Snapshot updated with actual costs - Material: {actual_material_cost}, Labor: {actual_labor_cost}")
            
                # Get snapshot data for notification
                snapshot = q(db, """SELECT * FROM of_invoice_snapshot WHERE of_id=%s""", (of_id,), fetch_one=True)
                materials_count = q(db, "SELECT COUNT(*) as count FROM of_completed_materials WHERE of_id=%s", 
                                  (of_id,), fetch_one=True).get("count", 0) if q else 0
                operations_count = q(db, "SELECT COUNT(*) as count FROM of_completed_operations WHERE of_id=%s",
                                   (of_id,), fetch_one=True).get("count", 0) if q else 0
            
                # Try to auto-create BL
                bl_message = "BL auto-creation skipped"
                try:
                    bl_year = datetime.now().year
                    bl_tmp = temp_numero("BL", db)
                    of_numero = of.get("numero", of_id)
                    bl_row = q(db, """
                        INSERT INTO bons_livraison (numero, of_id, quantite, date_livraison, destinataire, adresse, notes, statut)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, 'DRAFT')
                        RETURNING id
                    """, (bl_tmp, of_id, of.get("quantite"), datetime.now().date(), 'SOFEM', 'Route Sidi Salem 2.5KM, Sfax',
                           f'Auto-créé à la fin de OF #{of_numero}'), fetch_one=True)
                    if bl_row:
                        bl_id = bl_row["id"]
                        bl_numero = finalize_number(db, "bons_livraison", "numero", bl_id, "BL", bl_year)
                        bl_message = f"BL #{bl_numero} automatically created"
                        log_activity(db, user_id, 'BL_AUTO_CREATED',
                                   f"BL #{bl_numero} automatically created for OF #{of_numero}", bl_id)
                except Exception as e:
                    logger.warning(f"Failed to auto-create BL for OF {of_id}: {e}")
            
                # Return detailed notification response
                return {
                    "success": True,
                    "message": f"OF completed with updated immutable snapshot",
                    "notification": {
                        "type": "snapshot",
                        "level": "success",
                        "icon": "📸",
                        "title": f"✅ Snapshot mis à jour",
                        "summary": f"{materials_count} materials + {operations_count} operations with actual costs",
                        "data": {
                            "materials_captured": materials_count,
                            "operations_captured": operations_count,
                            "actual_material_cost": float(actual_material_cost),
                            "actual_labor_cost": float(actual_labor_cost),
                            "msg": "All data frozen at completion with actual costs"
                        }
                    },
                    "bl_message": bl_message,
                    "timestamp": datetime.now().isoformat()
                }
            except Exception as e:
                logger.error(f"Snapshot update failed for OF {of_id}: {e}")
                # Don't fail the whole operation if snapshot update fails, just continue
                pass
        
            # Log completion
            log_activity(
                db,
                action="OF_COMPLETED",
                entity_type="OF",
                entity_id=of_id,
                entity_numero=of.get("numero"),
                user_id=user_id,
                user_email=user_email,
                user_role=user_role,
                old_value={"statut": of["statut"]},
                new_value={"statut": "COMPLETED"},
                changes_summary="OF marked as COMPLETED with snapshot frozen",
                application_module="ordres_fabrication"
            )

    return {"message": "OF mis à jour"}


# ── DUPLICATE OF ──────────────────────────────────────────

class DuplicateOverride(BaseModel):
    quantite:       Optional[int]   = None
    priorite:       Optional[str]   = None
    date_echeance:  Optional[str]   = None
    client_id:      Optional[int]   = None
    chef_projet_id: Optional[int]   = None
    plan_numero:    Optional[str]   = None
    notes:          Optional[str]   = None


@router.post("/{of_id}/duplicate", dependencies=[Depends(require_manager_or_admin)])
@log_database_operation(action="DUPLICATE", entity_type="OF")
@atomic
def duplicate_of(of_id: int, data: DuplicateOverride = DuplicateOverride(), db=Depends(get_db), request: Request = None):
    src = q(db, "SELECT * FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
    if not src:
        raise HTTPException(404, "OF non trouvé")

    # Get current product price (snapshot at duplication time)
    produit = q(db, "SELECT * FROM produits WHERE id=%s", (src["produit_id"],), fetch_one=True)
    produit_prix_snapshot = float(produit.get("prix_vente_ht", 0)) if produit else 0

    year = datetime.now().year
    tmp = temp_numero("OF", db)
    of_row = q(db, """
        INSERT INTO ordres_fabrication
          (numero, produit_id, quantite, priorite, statut,
           chef_projet_id, client_id, plan_numero, atelier,
           date_echeance, notes, sous_traitant, sous_traitant_op, sous_traitant_cout,
           produit_prix_snapshot)
        VALUES (%s,%s,%s,%s,'DRAFT',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        RETURNING id
    """, (tmp,
          src["produit_id"],
          data.quantite       or src["quantite"],
          data.priorite       or src["priorite"],
          data.chef_projet_id if data.chef_projet_id is not None else src["chef_projet_id"],
          data.client_id      if data.client_id      is not None else src["client_id"],
          data.plan_numero    if data.plan_numero    is not None else src["plan_numero"],
          src["atelier"],
          data.date_echeance  or src["date_echeance"],
          data.notes          if data.notes          is not None else src["notes"],
          src["sous_traitant"], src["sous_traitant_op"], src["sous_traitant_cout"],
          produit_prix_snapshot), fetch_one=True)
    new_id = of_row["id"] if of_row else None
    if not new_id:
        raise ValueError("Failed to create duplicate OF record")
    numero = finalize_number(db, "ordres_fabrication", "numero", new_id, "OF", year)

    # Copy operations + operator assignments
    ops = q(db, "SELECT * FROM of_operations WHERE of_id=%s ORDER BY ordre", (of_id,))
    for op in ops:
        op_row = q(db, """
            INSERT INTO of_operations (of_id, ordre, nom, machine_id, statut)
            VALUES (%s,%s,%s,%s,'PENDING')
            RETURNING id
        """, (new_id, op["ordre"], op["nom"], op["machine_id"]), fetch_one=True)
        op_id = op_row["id"] if op_row else None
        if op_id:
            for o in q(db, "SELECT operateur_id FROM op_operateurs WHERE of_operation_id=%s", (op["id"],)):
                exe(db, "INSERT INTO op_operateurs (of_operation_id, operateur_id) VALUES (%s,%s) ON CONFLICT DO NOTHING",
                    (op_id, o["operateur_id"]))

    # Copy BOM
    for b in q(db, "SELECT * FROM of_bom WHERE of_id=%s", (of_id,)):
        exe(db, "INSERT INTO of_bom (of_id, materiau_id, quantite_planifiee) VALUES (%s,%s,%s)",
            (new_id, b["materiau_id"], b["quantite_planifiee"]))

    # Auto BL — race-free
    try:
        tmp_bl = temp_numero("BL", db)
        
        # ── CRITICAL VALIDATION: Ensure new_id is valid ──
        if not new_id or new_id <= 0:
            raise ValueError(f"Invalid duplicated OF ID: {new_id}")
        logger.debug(f"Auto-creating BL for duplicated OF {new_id}")
        
        bl_id = q(db, """
            INSERT INTO bons_livraison (numero, of_id, quantite, destinataire, adresse, statut)
            VALUES (%s,%s,(SELECT quantite FROM ordres_fabrication WHERE id=%s),%s,%s,'DRAFT')
            RETURNING id
        """, (tmp_bl, new_id, new_id, "SOFEM", "Route Sidi Salem 2.5KM, Sfax"), fetch_one=True)["id"]
        finalize_number(db, "bons_livraison", "numero", bl_id, "BL", year)
        logger.info(f"Auto-created BL for duplicated OF {new_id}")
    except Exception as e:
        logger.warning(f"Auto BL creation failed for duplicated OF {new_id}: {e}")

    # ERP / ISO 9001: a duplicated OF is a new production → give it its own order
    try:
        from routes.devis import create_commande_from_of
        create_commande_from_of(db, new_id)
    except Exception as e:
        logger.warning(f"OF→Commande linkage failed for duplicated OF {new_id}: {e}")

    return {"id": new_id, "numero": numero, "message": f"OF dupliqué → {numero}"}

# ── Cancel OF — paste this at end of of.py ───────────────
# Delete everything from "# ── Cancel OF" to end of file
# and replace with this clean version

def _cancel_of_cascade(db, of_id: int, numero: str,
                        user_id: int, user_nom: str, reason: str) -> dict:
    """
    Full ISO 9001 cascade cancellation for an OF.
    Rules:
      BL              → CANCELLED (if not LIVRE)
      Planning slots  → ANNULE
      DA PENDING/APPROVED/ORDERED → CANCELLED
      BC DRAFT/ENVOYE → ANNULE (+ warn if ENVOYE)
      BC RECU/*       → warn only
      Stock SORTIE    → reversed automatically
      NC suggestion   → if any operation was started
    """
    summary = {
        "bl_cancelled":       [],
        "planning_cancelled": [],
        "da_cancelled":       [],
        "bc_cancelled":       [],
        "stock_reversed":     [],
        "warnings":           [],
        "suggest_nc":         False,
    }
    cancel_reason = f"OF {numero} annulé — {reason}"

    # 1. Cancel BL
    bls = q(db, """
        SELECT id, numero FROM bons_livraison
        WHERE of_id = %s AND statut NOT IN ('LIVRE','CANCELLED')
    """, (of_id,))
    for bl in bls:
        exe(db, """
            UPDATE bons_livraison
            SET statut='ANNULE', cancel_reason=%s, cancelled_by=%s, cancelled_at=NOW()
            WHERE id=%s
        """, (cancel_reason, user_id, bl["id"]))
        log_activity(db, "CANCEL", "BL", bl["id"], bl["numero"],
                     user_id, user_nom, reason=cancel_reason,
                 changes_summary=f"BL {bl['numero']} annulé — OF {numero} annulé")
        summary["bl_cancelled"].append(bl["numero"])

    # 2. Cancel Planning slots
    plans = q(db, """
        SELECT id FROM planning_production
        WHERE of_id = %s
          AND statut NOT IN ('TERMINE','ANNULE','CANCELLED')
    """, (of_id,))
    for pl in plans:
        exe(db, """
            UPDATE planning_production
            SET statut='ANNULE', cancel_reason=%s, cancelled_by=%s, cancelled_at=NOW()
            WHERE id=%s
        """, (cancel_reason, user_id, pl["id"]))
        log_activity(db, "CANCEL", "PLANNING", pl["id"], numero,
                     user_id, user_nom, reason=cancel_reason,
                     changes_summary=f"Créneau planning annulé — OF {numero} annulé")
        summary["planning_cancelled"].append(pl["id"])

    # 3. Handle DAs linked to this OF and their BCs
    das = q(db, """
        SELECT id, numero AS da_numero, statut FROM demandes_achat
        WHERE of_id = %s
    """, (of_id,))
    for da in das:
        # Skip if already rejected or received
        if da["statut"] in ('REJECTED', 'RECEIVED', 'CANCELLED'):
            # Even if received, check for linked BCs to warn
            bcs = q(db, """
                SELECT id, numero AS bc_numero, statut, fournisseur
                FROM bons_commande
                WHERE da_id = %s AND statut NOT IN ('CANCELLED','ANNULE')
            """, (da["id"],))
            for bc in bcs:
                if bc["statut"] in ("RECU_PARTIEL", "RECU"):
                    summary["warnings"].append(
                        f"⚠ DA {da['da_numero']}: BC {bc['bc_numero']} dejà reçu ({bc['statut']}) — "
                        f"vérifier le stock et effectuer un ajustement si nécessaire"
                    )
            continue
        
        # Cancel the DA
        exe(db, """
            UPDATE demandes_achat
            SET statut='REJECTED', cancel_reason=%s, cancelled_by=%s, cancelled_at=NOW()
            WHERE id=%s
        """, (cancel_reason, user_id, da["id"]))
        log_activity(db, "CANCEL", "DA", da["id"], da["da_numero"],
                     user_id, user_nom, reason=cancel_reason,
                     changes_summary=f"DA {da['da_numero']} annulée — OF {numero} annulé")
        summary["da_cancelled"].append(da["da_numero"])

        # Cancel ALL BCs linked to this DA (cascade cancellation)
        bcs = q(db, """
            SELECT id, numero AS bc_numero, statut, fournisseur
            FROM bons_commande
            WHERE da_id = %s
        """, (da["id"],))
        for bc in bcs:
            if bc["statut"] in ('CANCELLED', 'ANNULE'):
                continue  # Already cancelled
                
            if bc["statut"] in ("DRAFT", "ENVOYE", "APPROVED", "ORDERED"):
                # Can be cancelled
                exe(db, """
                    UPDATE bons_commande
                    SET statut='ANNULE', cancel_reason=%s, cancelled_by=%s, cancelled_at=NOW()
                    WHERE id=%s
                """, (cancel_reason, user_id, bc["id"]))
                log_activity(db, "CANCEL", "BC", bc["id"], bc["bc_numero"],
                             user_id, user_nom, reason=cancel_reason,
                             changes_summary=f"BC {bc['bc_numero']} annulé — OF {numero} annulé")
                summary["bc_cancelled"].append(bc["bc_numero"])
                if bc["statut"] == "ENVOYE":
                    summary["warnings"].append(
                        f"⚠ BC {bc['bc_numero']} ({bc['fournisseur']}) était déjà "
                        f"envoyé au fournisseur — contacter le fournisseur "
                        f"pour annuler la commande physiquement"
                    )
            elif bc["statut"] in ("RECU_PARTIEL", "RECU"):
                # Already received - warn but don't cancel
                summary["warnings"].append(
                    f"⚠ BC {bc['bc_numero']} déjà reçu ({bc['statut']}) — "
                    f"vérifier le stock et effectuer un ajustement si nécessaire"
                )

    # 4. Handle BR (Bons de Réception) - cancel any that haven't been fully invoiced
    brs = q(db, """
        SELECT br.id, br.numero AS br_numero, br.statut
        FROM bons_reception br
        JOIN bons_commande bc ON bc.id = br.bc_id
        JOIN demandes_achat da ON da.id = bc.da_id
        WHERE da.of_id = %s AND br.statut NOT IN ('FACTURE', 'CANCELLED', 'ANNULE')
    """, (of_id,))
    for br in brs:
        exe(db, """
            UPDATE bons_reception
            SET statut='ANNULE'
            WHERE id=%s
        """, (br["id"],))
        summary["warnings"].append(
            f"⚠ BR {br['br_numero']} ({br['statut']}) annulé — vérifier stocks réceptionnés"
        )

    # 5. Reverse ALL stock movements (SORTIE, RESERVATION, DEDUCTION)
    movements = q(db, """
        SELECT ms.materiau_id, ms.quantite, ms.type,
               m.nom materiau_nom, m.code materiau_code,
               m.stock_actuel
        FROM mouvements_stock ms
        JOIN materiaux m ON m.id = ms.materiau_id
        WHERE ms.of_id = %s AND ms.type IN ('SORTIE', 'RESERVATION', 'DEDUCTION')
    """, (of_id,))
    for mv in movements:
        try:
            stock_avant = float(mv.get("stock_actuel") or 0)
            quantite_mv = float(mv.get("quantite") or 0)
            mouvement_type = mv.get("type", "SORTIE")
            stock_apres = round(stock_avant + quantite_mv, 6)
            
            exe(db, "UPDATE materiaux SET stock_actuel=%s WHERE id=%s",
                (stock_apres, mv.get("materiau_id")))
            exe(db, """
                INSERT INTO mouvements_stock
                    (materiau_id, of_id, type, quantite, stock_avant, stock_apres, motif)
                VALUES (%s, %s, 'ENTREE', %s, %s, %s, %s)
            """, (mv.get("materiau_id"), of_id, quantite_mv,
                  stock_avant, stock_apres,
                  f"Reversal: {mouvement_type} automatique — OF {numero} annulé"))
            log_activity(db, "STOCK_REVERSAL", "MATERIAU",
                         mv.get("materiau_id"), mv.get("materiau_code"),
                         user_id, user_nom,
                         old_value={"stock": stock_avant, "mouvement_type": mouvement_type},
                         new_value={"stock": stock_apres},
                         changes_summary=f"Stock restauré: {mv.get('materiau_nom','—')} +{quantite_mv} ({stock_avant}→{stock_apres}) reversing {mouvement_type} — OF {numero} annulé")
            summary["stock_reversed"].append({
                "materiau": mv.get("materiau_nom", "—"),
                "quantite": quantite_mv,
                "before": stock_avant,
                "after": stock_apres,
                "type_reversed": mouvement_type
            })
        except (ValueError, TypeError) as e:
            logger.error(f"Stock reversal error for OF {of_id}: {e}")
            summary["warnings"].append(f"⚠ Erreur reversal stock {mv.get('materiau_nom','—')}: {e}")
            summary["stock_reversed"].append({
                "materiau":    mv.get("materiau_nom", "—"),
                "code":        mv.get("materiau_code", "—"),
                "quantite":    quantite_mv,
                "stock_avant": stock_avant,
                "stock_apres": stock_apres,
            })
        except (ValueError, TypeError, KeyError):
            pass  # Skip invalid stock movements

    # 5. Suggest NC if production had started
    ops_started = q(db, """
        SELECT COUNT(*) n FROM of_operations
        WHERE of_id = %s AND statut IN ('IN_PROGRESS','COMPLETED')
    """, (of_id,), fetch_one=True)
    if ops_started and ops_started["n"] > 0:
        summary["suggest_nc"] = True

    return summary


@router.put("/{of_id}/cancel", dependencies=[Depends(require_roles_decorator(OF_WRITE_ROLES))])
@log_delete(entity_type="OF")
@atomic
def cancel_of(of_id: int, data: CancelRequest,
              user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    """
    ISO 9001 — Cancel an OF with full cascade.
    Called by frontend cancel modal.
    """
    of = q(db, """
        SELECT o.*, p.nom produit_nom
        FROM ordres_fabrication o
        JOIN produits p ON p.id = o.produit_id
        WHERE o.id = %s
    """, (of_id,), fetch_one=True)

    if not of:
        raise HTTPException(404, "OF introuvable")
    if not _can_access_of(db, of, user):
        raise HTTPException(403, "Accès refusé pour cet OF")
    if of["statut"] == "CANCELLED":
        raise HTTPException(400, "OF déjà annulé")
    if of["statut"] == "COMPLETED":
        raise HTTPException(400,
            "Un OF terminé ne peut pas être annulé. "
            "Créer une Non-Conformité si nécessaire.")

    user_id  = user.get("id")
    user_nom = f"{user.get('prenom','')} {user.get('nom','')}".strip()

    numero = cancel_document(
        db,
        table      = "ordres_fabrication",
        doc_id  = of_id,
        reason     = data.reason
    )

    summary = _cancel_of_cascade(
        db, of_id, numero, user_id, user_nom, data.reason
    )

    msg_parts = [f"OF {numero} annulé"]
    if summary["bl_cancelled"]:
        msg_parts.append(f"BL: {', '.join(summary['bl_cancelled'])}")
    if summary["da_cancelled"]:
        msg_parts.append(f"DAs: {', '.join(summary['da_cancelled'])}")
    if summary["bc_cancelled"]:
        msg_parts.append(f"BCs: {', '.join(summary['bc_cancelled'])}")
    if summary["stock_reversed"]:
        msg_parts.append(f"{len(summary['stock_reversed'])} retour(s) stock")
    if summary["warnings"]:
        msg_parts.append(f"{len(summary['warnings'])} avertissement(s)")

    return {
        "message":    " · ".join(msg_parts),
        "numero":     numero,
        "summary":    summary,
        "suggest_nc": summary["suggest_nc"],
        "warnings":   summary["warnings"],
    }


@router.delete("/{of_id}", dependencies=[Depends(require_roles_decorator(OF_WRITE_ROLES))])
def delete_of(of_id: int, data: CancelRequest,
              user=Depends(get_current_user), db=Depends(get_db)):
    """
    DELETE is redirected to cancel — never a physical delete.
    DB trigger is the final safety net.
    """
    return cancel_of(of_id, data, user, db)

# ── FULL EDIT ─────────────────────────────────────────────

@router.put("/{of_id}/full")
@log_with_data(action="UPDATE", entity_type="OF", entity_id_param="of_id")
@atomic
def update_of_full(of_id: int, data: OFCreate,
                   user=Depends(require_manager_or_admin), db=Depends(get_db), request: Request = None):
    """Full edit of an OF — header + operations + BOM."""
    of = q(db, "SELECT id,statut FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
    if not of:
        raise HTTPException(404, "OF non trouvé")
    if of["statut"] == "COMPLETED":
        raise HTTPException(400, "Impossible de modifier un OF terminé")

    exe(db, """
        UPDATE ordres_fabrication SET
          produit_id=%s, quantite=%s, priorite=%s,
          chef_projet_id=%s, client_id=%s, plan_numero=%s,
          atelier=%s, date_echeance=%s, notes=%s,
          sous_traitant=%s, sous_traitant_op=%s, sous_traitant_cout=%s
        WHERE id=%s
    """, (data.produit_id, data.quantite, data.priorite,
          data.chef_projet_id, data.client_id, data.plan_numero,
          data.atelier, data.date_echeance, data.notes,
          data.sous_traitant, data.sous_traitant_op, data.sous_traitant_cout,
          of_id))

    exe(db, "DELETE FROM of_operations WHERE of_id=%s", (of_id,))
    for i, op in enumerate(data.operations):
        op_row = q(db, """
            INSERT INTO of_operations (of_id, ordre, nom, machine_id, statut)
            VALUES (%s,%s,%s,%s,'PENDING')
            RETURNING id
        """, (of_id, op.ordre if op.ordre else i + 1, op.operation_nom, op.machine_id), fetch_one=True)
        op_id = op_row["id"] if op_row else None
        if op_id:
            for oper_id in op.operateur_ids:
                exe(db, "INSERT INTO op_operateurs (of_operation_id, operateur_id) VALUES (%s,%s) ON CONFLICT DO NOTHING",
                    (op_id, oper_id))

    exe(db, "DELETE FROM of_bom WHERE of_id=%s", (of_id,))
    bom_src = data.bom_overrides if data.bom_overrides else []
    if not bom_src:
        raw = q(db, "SELECT materiau_id, quantite_par_unite*%s qr FROM bom WHERE produit_id=%s",
                (data.quantite, data.produit_id))
        try:
            bom_src = [BOMOverride(materiau_id=r.get("materiau_id"),
                                   quantite_requise=float(r.get("qr") or 0)) for r in raw]
        except (ValueError, TypeError):
            bom_src = []
    else:
        # Multiply overrides by OF quantity
        bom_src = [BOMOverride(
            materiau_id=b.materiau_id,
            quantite_requise=round(float(b.quantite_requise) * data.quantite, 6)
        ) for b in bom_src]
    for b in bom_src:
        exe(db, """
                INSERT INTO of_bom (of_id, materiau_id, quantite_planifiee) VALUES (%s,%s,%s)
            """, (of_id, b.materiau_id, b.quantite_requise))

    return {"message": "OF mis à jour complet"}


@router.put("/{of_id}/prix-snapshot", dependencies=[Depends(require_manager_or_admin)])
@atomic
def set_of_prix_snapshot(of_id: int, prix: float, user=Depends(get_current_user), db=Depends(get_db)):
    """
    Set the invoice price for a specific completed OF whose snapshot price is 0.
    Only operates on OFs with price = 0 — does not overwrite a previously set price.
    """
    of = q(db, """
        SELECT o.id, o.numero, o.statut, o.produit_id, o.quantite,
               o.produit_prix_snapshot,
               p.nom produit_nom, p.prix_vente_ht produit_prix_actuel
        FROM ordres_fabrication o
        JOIN produits p ON p.id = o.produit_id
        WHERE o.id = %s
    """, (of_id,), fetch_one=True)

    if not of:
        raise HTTPException(404, "OF non trouvé")
    if of["statut"] != "COMPLETED":
        raise HTTPException(400, "Le prix de snapshot ne peut être défini que sur un OF terminé")
    if float(of.get("produit_prix_snapshot") or 0) > 0:
        raise HTTPException(409, "Ce prix a déjà été défini pour cet OF — modification non autorisée")
    if prix <= 0:
        raise HTTPException(400, "Le prix doit être supérieur à zéro")

    exe(db, "UPDATE ordres_fabrication SET produit_prix_snapshot=%s WHERE id=%s", (prix, of_id))

    try:
        exe(db, """
            UPDATE of_invoice_snapshot
            SET produit_prix_unitaire = %s,
                montant_vente_ht = quantite_of * %s
            WHERE of_id = %s
              AND (produit_prix_unitaire IS NULL OR produit_prix_unitaire = 0)
        """, (prix, prix, of_id))
    except Exception as e:
        _logger.warning(f"of_invoice_snapshot update skipped for OF {of_id}: {e}")

    # Propagate the new price to the auto-generated sales order (resync its amount)
    try:
        cmd = q(db, "SELECT commande_id FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
        if cmd and cmd.get("commande_id"):
            from routes.devis import resync_commande_amount
            resync_commande_amount(db, cmd["commande_id"])
    except Exception as e:
        _logger.warning(f"Commande resync skipped for OF {of_id}: {e}")

    user_nom = f"{user.get('prenom','')} {user.get('nom','')}".strip()
    log_activity(
        db, action="PRICE_UPDATE", entity_type="OF", entity_id=of_id,
        entity_numero=of.get("numero"),
        user_id=user.get("id"), user_nom=user_nom,
        old_value={"produit_prix_snapshot": 0},
        new_value={"produit_prix_snapshot": prix},
        changes_summary=f"Prix snapshot défini: 0 → {prix} TND pour OF {of.get('numero')}",
        application_module="OF.PRIX_SNAPSHOT"
    )

    return {
        "message": f"Prix défini pour {of.get('numero')}: {prix} TND",
        "of_numero": of.get("numero"),
        "prix": prix
    }


# ── OF Documents ──────────────────────────────────────────────────────────────

_OF_DOC_ALLOWED = {"image/jpeg","image/png","image/gif","image/webp","application/pdf","image/tiff"}
_OF_DOC_MAX     = 5 * 1024 * 1024

class OFDocCreate(BaseModel):
    filename:     str
    content_type: str
    file_data:    str  # base64-encoded

def _migrate_of_docs(db):
    """No-op: this schema is created by backend/migrations (see migrate.py). Kept so existing callers still work."""
    return None


@router.get("/{of_id}/documents",
            dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","FINANCE","CHEF_ATELIER","QUALITY_MANAGER"]))])
def list_of_documents(of_id: int, db=Depends(get_db)):
    _migrate_of_docs(db)
    return serialize(q(db, """
        SELECT id, filename, content_type, file_size, uploaded_by, uploaded_at
        FROM of_documents WHERE of_id=%s ORDER BY uploaded_at DESC
    """, (of_id,)))

@router.post("/{of_id}/documents", status_code=201,
             dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","FINANCE","CHEF_ATELIER"]))])
def upload_of_document(of_id: int, data: OFDocCreate, db=Depends(get_db),
                       user=Depends(get_current_user)):
    _migrate_of_docs(db)
    if not q(db, "SELECT id FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True):
        raise HTTPException(404, "OF introuvable")
    raw_size = len(data.file_data) * 3 // 4
    if raw_size > _OF_DOC_MAX:
        raise HTTPException(400, "Fichier trop volumineux (max 5 Mo)")
    try:
        _raw = base64.b64decode(data.file_data)
    except Exception:
        raise HTTPException(400, "Données base64 invalides")
    _ctype = validate_upload(data.content_type, _raw)
    uploader = f"{(user or {}).get('prenom','')} {(user or {}).get('nom','')}".strip() or None
    fid = exe_id(db, """
        INSERT INTO of_documents (of_id, filename, content_type, file_data, file_size, uploaded_by)
        VALUES (%s,%s,%s,%s,%s,%s)
    """, (of_id, clean_filename(data.filename), _ctype, data.file_data, raw_size, uploader))
    return {"id": fid, "message": "Document ajouté"}

@router.get("/{of_id}/documents/{doc_id}/download",
            dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","FINANCE","CHEF_ATELIER","QUALITY_MANAGER"]))])
def download_of_document(of_id: int, doc_id: int, db=Depends(get_db)):
    _migrate_of_docs(db)
    row = q(db, "SELECT * FROM of_documents WHERE id=%s AND of_id=%s", (doc_id, of_id), fetch_one=True)
    if not row: raise HTTPException(404, "Document introuvable")
    try:
        raw = base64.b64decode(row["file_data"])
    except Exception:
        raise HTTPException(500, "Données corrompues")
    return safe_file_response(raw, row["content_type"], row["filename"], download=True)

@router.delete("/{of_id}/documents/{doc_id}",
               dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER"]))])
def delete_of_document(of_id: int, doc_id: int, db=Depends(get_db)):
    _migrate_of_docs(db)
    if not q(db, "SELECT id FROM of_documents WHERE id=%s AND of_id=%s", (doc_id, of_id), fetch_one=True):
        raise HTTPException(404, "Document introuvable")
    exe(db, "DELETE FROM of_documents WHERE id=%s", (doc_id,))
    return {"message": "Document supprimé"}
