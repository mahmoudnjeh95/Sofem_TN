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

from concurrency import check_version
from database import get_db, q, exe, exe_raw, begin, commit, rollback, serialize, temp_numero, finalize_number, log_activity, create_document_snapshot, get_next_id, validate_and_get_id, atomic, exe_id, transaction
from safe_files import validate_upload, safe_file_response, clean_filename
from activity_logger import log_database_operation, log_status_transition, log_function_call, log_delete, log_with_data
from auth import require_any_role, require_manager_or_admin, require_roles_decorator, get_current_user
from access_policy import redact_for_role

# Who may change a work order, and the workshop chief's scope: routes/of/access.py.
from routes.of.access import (OF_WRITE_ROLES, can_access_of, chef_scope_sql, load_of_for,
                              check_of_transition)
from models import OFCreate, OFUpdate, BOMOverride, CancelRequest
from routes.settings import get_all_settings
from routes.annulation import cancel_keeping_notes
from routes.achats.suivi import ANNULES, bcs_actifs, est_en_stock, lock_bc, sync_bc
from routes.of import workflow_rules as rules
from routes.of.costs import marge_pct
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
               cc.numero commande_numero,
               bl.id bl_id, bl.numero bl_numero, bl.statut bl_statut
        FROM ordres_fabrication o
        JOIN produits p ON o.produit_id = p.id
        LEFT JOIN users cp ON cp.id = o.chef_projet_id
        LEFT JOIN clients c ON c.id = o.client_id
        LEFT JOIN commandes_client cc ON cc.id = o.commande_id
        LEFT JOIN LATERAL (SELECT id, numero, statut FROM bons_livraison
                           WHERE of_id = o.id ORDER BY id DESC LIMIT 1) bl ON TRUE
        WHERE o.id = %s
    """, (of_id,), fetch_one=True)
    if not of:
        return None
    of["operations"] = q(db, """
        SELECT op.id, op.of_id, op.ordre, op.nom as operation_nom, op.statut,
               op.debut, op.fin, op.duree_reelle, op.machine_id,
               COALESCE(op.mode_calcul_mo, 'AUTO') AS mode_calcul_mo,
               op.montant_mo_pcs, op.montant_mo_heure, op.quantite_rebut,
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
            entry = {"da_numero": da_num, "materiau": mat.get("nom", "—"), "quantite": da_qty}
            try:   # setting da_auto_approve_seuil: small requests are ordered at once
                from routes.achats.da import auto_approve_small_da
                with transaction(db):
                    auto = auto_approve_small_da(db, da_id)
                if auto:
                    entry.update(auto_approved=True, bc_numero=auto.get("bc_numero"))
            except Exception as e:
                logger.warning(f"DA {da_num}: automatic approval failed: {e}")
            das.append(entry)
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
    return can_access_of(db, of_row, user)


def _check_chef_assignment(db, chef_id, user):
    """A workshop chief may lead an OF himself or leave it unassigned, never hand it to
    another chief. The lead must be an active user."""
    if chef_id is None:
        return
    if _user_role(user) == "CHEF_ATELIER" and int(chef_id) != _user_numeric_id(user):
        raise HTTPException(403, "Un chef d'atelier ne peut affecter un OF qu'à lui-même")
    if not q(db, "SELECT 1 FROM users WHERE id=%s AND actif=TRUE", (chef_id,), fetch_one=True):
        raise HTTPException(400, "Chef de projet introuvable ou inactif")


@router.get("/chefs")
def list_of_chefs(user=Depends(require_any_role), db=Depends(get_db)):
    """Active workshop chiefs, for the OF form's "Chef de projet" list (the user list
    itself is admin-only)."""
    return serialize(q(db, """SELECT id, prenom, nom FROM users
                              WHERE role='CHEF_ATELIER' AND actif=TRUE ORDER BY prenom, nom"""))


# ── LATE COUNT (menu badge) ───────────────────────────────
# Declared before "/{of_id}", which would otherwise capture "late-count".

@router.get("/operateurs-occupes")
def busy_operators(hors_of: Optional[int] = None, user=Depends(require_any_role), db=Depends(get_db)):
    """Who works on a running operation right now, whoever leads the OF: [{operateur_id, ofs: [numbers]}].
    hors_of: the OF being filled in, whose own operators are not "busy elsewhere"."""
    return serialize(q(db, """
        SELECT oo.operateur_id, array_agg(DISTINCT o.numero ORDER BY o.numero) AS ofs
        FROM of_operations op
        JOIN ordres_fabrication o ON o.id = op.of_id
        JOIN op_operateurs oo ON oo.of_operation_id = op.id
        WHERE op.statut = 'IN_PROGRESS' AND o.statut = 'IN_PROGRESS' AND o.id IS DISTINCT FROM %s
        GROUP BY oo.operateur_id ORDER BY oo.operateur_id
    """, (hors_of,))) or []


@router.get("/late-count")
def late_of_count(user=Depends(require_any_role), db=Depends(get_db)):
    """Open work orders past their due date: same rule as `retard` on the dashboard and `isLate` on the OF list."""
    scope, params = chef_scope_sql(user)
    row = q(db, """
        SELECT COUNT(*) AS n FROM ordres_fabrication o
        WHERE o.date_echeance < CURRENT_DATE AND o.statut NOT IN ('COMPLETED', 'CANCELLED')
    """ + scope, params or None, fetch_one=True)
    return {"count": int((row or {}).get("n") or 0)}


@router.get("/matieres-pretes")
def materials_ready(user=Depends(require_any_role), db=Depends(get_db)):
    """For each work order not started: are its materials in stock? [{of_id, etat, manques}]
    PRET: all there. ATTENDU: short now, covered by purchase orders on the way. MANQUE: short.
    The stock is shared out: what running orders still have to take first, then the orders waiting, urgent ones first,
    then by due date. So two orders that need the same last sheet are not both "ready"."""
    from routes.achats.suivi import SQL_INCOMING
    needs = q(db, """
        SELECT o.id, o.numero, o.statut, ob.materiau_id, m.nom, m.unite,
               GREATEST(ob.quantite_planifiee - COALESCE((
                   SELECT SUM(CASE WHEN ms.type='SORTIE' THEN ms.quantite WHEN ms.type='ENTREE' THEN -ms.quantite ELSE 0 END)
                   FROM mouvements_stock ms WHERE ms.of_id = o.id AND ms.materiau_id = ob.materiau_id), 0), 0) AS besoin
        FROM ordres_fabrication o JOIN of_bom ob ON ob.of_id = o.id JOIN materiaux m ON m.id = ob.materiau_id
        WHERE o.statut IN ('DRAFT', 'APPROVED', 'IN_PROGRESS')
        ORDER BY (o.statut = 'IN_PROGRESS') DESC, (o.priorite = 'URGENT') DESC, o.date_echeance NULLS LAST, o.id, m.nom
    """) or []
    left, coming = {}, {}
    if needs:
        for m in q(db, f"SELECT m.id, COALESCE(m.stock_actuel, 0) AS stock, {SQL_INCOMING} AS incoming FROM materiaux m WHERE m.id = ANY(%s)",
                   (list({r["materiau_id"] for r in needs}),)):
            left[m["id"]], coming[m["id"]] = float(m["stock"] or 0), float(m["incoming"] or 0)
    out = {}
    for r in needs:
        mid, need = r["materiau_id"], float(r["besoin"] or 0)
        short = round(need - max(left[mid], 0), 3)
        left[mid] -= need
        if r["statut"] == "IN_PROGRESS":
            continue
        of = out.setdefault(r["id"], {"of_id": r["id"], "etat": "PRET", "manques": []})
        if need > 0 and short > 0.0005:
            expected = left[mid] + coming[mid] >= -0.0005
            of["manques"].append({"materiau_nom": r["nom"], "manque": short, "unite": r["unite"], "attendu": expected})
            if not expected:
                of["etat"] = "MANQUE"
            elif of["etat"] == "PRET":
                of["etat"] = "ATTENDU"
    scope, params = chef_scope_sql(user)
    if scope:
        mine = {x["id"] for x in q(db, "SELECT o.id FROM ordres_fabrication o WHERE TRUE" + scope, params) or []}
        out = {k: v for k, v in out.items() if k in mine}
    return list(out.values())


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
        LEFT JOIN LATERAL (SELECT id, numero, statut FROM bons_livraison
                           WHERE of_id = o.id ORDER BY id DESC LIMIT 1) bl ON TRUE   -- one row per OF, however many BLs
        WHERE 1=1
    """
    params = []
    role = _user_role(user)
    user_id = _user_numeric_id(user)
    if role == "CHEF_ATELIER":
        scope, sp = chef_scope_sql(user)
        sql += scope
        params += sp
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
               op.pause_debut, op.pause_secondes,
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
                 op.debut, op.fin, op.duree_reelle, op.machine_id, op.pause_debut, op.pause_secondes, m.nom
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
        of["version"] = (q(db, "SELECT version FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True) or {}).get("version", of.get("version"))
        logger.info(f"Froze price for legacy OF {of_id}: {current_price}")

    # Cost summary
    try:
        bom = q(db, """
            SELECT ob.quantite_planifiee, m.prix_unitaire
            FROM of_bom ob JOIN materiaux m ON m.id = ob.materiau_id
            WHERE ob.of_id = %s
        """, (of_id,))
        total_mat = sum(float(b.get("quantite_planifiee") or 0) * float(b.get("prix_unitaire") or 0) for b in bom)

        from routes.of.operations import op_labour_cost
        ops = q(db, """
            SELECT op.id, op.duree_reelle, op.nom operation_nom,
                   op.mode_calcul_mo, op.montant_mo_pcs, op.montant_mo_heure
            FROM of_operations op
            WHERE op.of_id = %s
        """, (of_id,))
        qte = float(of.get("quantite") or 1)
        # only operations with a recorded time count here (a running one has none yet)
        total_mo = sum(op_labour_cost(db, op, qte, default_minutes=0) for op in (ops or []) if isinstance(op, dict))

        st_cost = float(of.get("sous_traitant_cout") or 0)
        of["cout_matieres"]       = round(total_mat, 3)
        of["cout_main_oeuvre"]    = round(total_mo, 3)
        of["cout_sous_traitance"] = round(st_cost, 3)
        of["cout_revient"]        = round(total_mat + total_mo + st_cost, 3)
    except Exception as e:
        logger.warning(f"Cost summary failed for OF {of_id}: {e}")

    return redact_for_role(serialize(of), _user_role(user))


# ── Invoice snapshot ──────────────────────────────────────

def save_invoice_snapshot(db, of_id, produit, quantite, prix, sous_traitant_cout, user=None):
    """Sales amount and estimated costs of an OF not started yet, from its saved materials (of_bom) and
    operations. One row per OF: written at creation and duplication, rewritten when the OF is edited.
    Returns (estimated margin, margin %)."""
    quantite, prix = float(quantite), float(prix or 0)
    montant_vente_ht = quantite * prix
    materiel = float(q(db, """
        SELECT COALESCE(SUM(ob.quantite_planifiee * COALESCE(m.prix_unitaire, 0)), 0) AS total
        FROM of_bom ob JOIN materiaux m ON m.id = ob.materiau_id WHERE ob.of_id = %s
    """, (of_id,), fetch_one=True)["total"])
    main_oeuvre = 0.0
    for o in q(db, """
            SELECT op.nom, w.taux_horaire, w.taux_piece, w.type_taux
            FROM of_operations op JOIN op_operateurs oo ON oo.of_operation_id = op.id
            JOIN operateurs w ON w.id = oo.operateur_id WHERE op.of_id = %s""", (of_id,)) or []:
        autocad = "autocad" in str(o.get("nom") or "").lower()      # a drawing is paid once, not per piece
        if o.get("type_taux") == "PIECE":
            main_oeuvre += float(o.get("taux_piece") or 0) * (1 if autocad else quantite)
        elif o.get("type_taux") == "HORAIRE" and not autocad:
            main_oeuvre += float(o.get("taux_horaire") or 0)        # estimate: 1 hour
    sous_traitance = float(sous_traitant_cout or 0)
    total = materiel + main_oeuvre + sous_traitance
    marge = montant_vente_ht - total
    pct = marge_pct(marge, montant_vente_ht)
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
        """, (of_id, produit["id"], produit.get("nom"), produit.get("code"), prix, quantite, montant_vente_ht,
              materiel, main_oeuvre, sous_traitance, total, marge, pct, (user or {}).get("id")))
    except Exception as e:
        logger.warning(f"Failed to save invoice snapshot for OF {of_id}: {e}")
    return marge, pct


# ── CREATE OF ─────────────────────────────────────────────

@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(OF_WRITE_ROLES))])
@log_database_operation(action="CREATE", entity_type="OF")
@atomic
def create_of(data: OFCreate, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    return create_of_record(data, user, db, request)


def create_of_record(data: OFCreate, user, db, request=None, prix_unitaire_vente: Optional[float] = None):
    """Create one OF (caller holds the transaction).

    prix_unitaire_vente: set by the launch from a sales order, the price agreed on the
    order line. It is frozen on the OF so its invoice bills the negotiated price, not
    the catalogue price. Never taken from the HTTP request."""
    year = datetime.now().year
    _check_chef_assignment(db, data.chef_projet_id, user)
    if data.chef_projet_id is None and _user_role(user) == "CHEF_ATELIER":
        data.chef_projet_id = _user_numeric_id(user)   # a chief leads the OFs he creates

    # Get product info (including current price for snapshot)
    produit = q(db, "SELECT * FROM produits WHERE id=%s", (data.produit_id,), fetch_one=True)
    if not produit:
        raise HTTPException(404, "Produit non trouvé")
    
    produit_prix_snapshot = float(produit.get("prix_vente_ht") or 0)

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
    if prix_unitaire_vente is not None:
        produit_prix_snapshot = float(prix_unitaire_vente)   # the order's price, variant included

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

    # Delivery note created with the OF (setting bl_auto_creation)
    bl_numero = None
    try:
        with transaction(db):   # addressed to the OF's customer (address + city), see create_auto_bl
            bl_numero = rules.create_auto_bl(db, of_id, data.quantite)
    except Exception as e:
        logger.warning(f"Auto BL creation failed for OF {of_id}: {e}")

    das = auto_create_das(db, of_id, numero, data.produit_id, data.quantite, data.bom_overrides)

    # Sales amount and estimated costs, used by the reports and the margin (never recalculated later on)
    estimated_margin, margin_pct = save_invoice_snapshot(
        db, of_id, produit, data.quantite, produit_prix_snapshot, data.sous_traitant_cout, user)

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
    check_version(db, "ordres_fabrication", of_id, request)
    if data.statut is not None:
        data.statut = check_of_transition(of["statut"], data.statut)
        if data.statut == "CANCELLED" and of["statut"] != "CANCELLED":
            # Cancelling puts the stock back and cancels the BL: only the cancel route does that.
            raise HTTPException(409, "Pour annuler un OF, utilisez « Annuler l'OF » (un motif est demandé)")
        if data.statut == "COMPLETED" and of["statut"] != "COMPLETED":
            open_ops = q(db, """SELECT nom, statut FROM of_operations
                                WHERE of_id=%s AND statut NOT IN ('COMPLETED','CANCELLED') ORDER BY ordre, id""",
                         (of_id,)) or []
            if open_ops:
                noms = ", ".join(f"{o['nom']} ({'en cours' if o['statut'] == 'IN_PROGRESS' else 'à faire'})" for o in open_ops)
                raise HTTPException(409, f"Terminez d'abord les opérations ouvertes : {noms}")
    if data.chef_projet_id is not None and data.chef_projet_id != of.get("chef_projet_id"):
        _check_chef_assignment(db, data.chef_projet_id, user)

    # Extract user information for audit logging
    user_id = user.get("id") if isinstance(user, dict) else getattr(user, "id", None)
    user_email = user.get("email") if isinstance(user, dict) else getattr(user, "email", None)
    user_role = user.get("role") if isinstance(user, dict) else getattr(user, "role", None)

    # With negative stock allowed, a shortfall never blocks approval or start:
    # the materials are taken out at start and the stock goes below zero.
    negatif_ok = rules.setting_on(rules.load_settings(db), "stock_negatif_autorise")

    # DRAFT → APPROVED: check stock, create DAs, warn on shortfall
    if data.statut == "APPROVED" and of["statut"] == "DRAFT" and not negatif_ok:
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
        block = rules.pending_da_block(db, of_id)
        if block:
            raise HTTPException(409, block)

    # ── Build the field update list ──────────────────────────
    fields, params = [], []
    for f, v in data.dict(exclude_none=True).items():
        fields.append(f"{f}=%s")
        params.append(v)

    settings = get_all_settings(db)
    changing = bool(data.statut) and data.statut != of["statut"]

    # "Exiger un contrôle qualité avant de terminer un OF"
    if changing and data.statut == "COMPLETED":
        with transaction(db):   # keeps the quality control created for the team
            block = rules.quality_block(db, of, settings)
        if block:
            raise HTTPException(409, block)

    # Stock leaves when production starts (or at completion if the OF never went IN_PROGRESS)
    deduct_on_start = changing and data.statut in ("IN_PROGRESS", "COMPLETED")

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

            # 3. Take the materials out of stock in the same transaction as the status change
            if deduct_on_start:
                rules.deduct_stock_at_start(db, of, user if isinstance(user, dict) else None, settings)

        except Exception as e:
            logger.error(f"update_of transaction failed for OF {of_id}: {e}")
            raise HTTPException(500, f"Error lors de la mise à jour automatic de stock: {e}")

        # ── SNAPSHOT UPDATE: When transitioning to COMPLETED ──
        # Update of_invoice_snapshot with actual costs at completion
        if data.statut == "COMPLETED" and of["statut"] != "COMPLETED":
            # Delivery note and quality control, as the settings ask
            bl_message = "BL auto-creation skipped"
            try:
                with transaction(db):
                    bl_numero = rules.create_auto_bl(
                        db, of_id, of.get("quantite"), date_livraison=datetime.now().date(),
                        notes=f"Auto-créé à la fin de OF #{of.get('numero', of_id)}", settings=settings)
                if bl_numero:
                    bl_message = f"BL #{bl_numero} automatically created"
            except Exception as e:
                logger.warning(f"Failed to auto-create BL for OF {of_id}: {e}")
            try:
                with transaction(db):
                    rules.on_completed(db, of, settings)
            except Exception as e:
                logger.warning(f"Failed to auto-create quality control for OF {of_id}: {e}")

            # Actual costs (BOM + completed operations), the same calculation as the operations path
            try:
                from routes.of.operations import recompute_actual_costs
                with transaction(db):
                    recompute_actual_costs(db, of_id)
            except Exception as e:
                logger.error(f"Actual cost update failed for OF {of_id}: {e}")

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


@router.post("/{of_id}/duplicate", dependencies=[Depends(require_roles_decorator(OF_WRITE_ROLES))])
@log_database_operation(action="DUPLICATE", entity_type="OF")
@atomic
def duplicate_of(of_id: int, data: DuplicateOverride = DuplicateOverride(), db=Depends(get_db),
                 user=Depends(get_current_user), request: Request = None):
    src = load_of_for(db, of_id, user, write=True)
    if data.chef_projet_id is not None:
        _check_chef_assignment(db, data.chef_projet_id, user)
    elif _user_role(user) == "CHEF_ATELIER":
        data.chef_projet_id = _user_numeric_id(user)

    # Get current product price (snapshot at duplication time)
    produit = q(db, "SELECT * FROM produits WHERE id=%s", (src["produit_id"],), fetch_one=True)
    if not produit:
        raise HTTPException(404, "Produit non trouvé")
    # Same configuration as the source: its options, their price difference and (below) their materials
    produit_prix_snapshot = float(produit.get("prix_vente_ht") or 0) + float(src.get("variant_price_delta") or 0)
    quantite = data.quantite or src["quantite"]
    selections = src.get("variant_selections")
    if isinstance(selections, (dict, list)):
        selections = json.dumps(selections)

    year = datetime.now().year
    tmp = temp_numero("OF", db)
    of_row = q(db, """
        INSERT INTO ordres_fabrication
          (numero, produit_id, quantite, priorite, statut,
           chef_projet_id, client_id, plan_numero, atelier,
           date_echeance, notes, sous_traitant, sous_traitant_op, sous_traitant_cout,
           produit_prix_snapshot, variant_key, variant_selections, variant_price_delta)
        VALUES (%s,%s,%s,%s,'DRAFT',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        RETURNING id
    """, (tmp,
          src["produit_id"],
          quantite,
          data.priorite       or src["priorite"],
          data.chef_projet_id if data.chef_projet_id is not None else src["chef_projet_id"],
          data.client_id      if data.client_id      is not None else src["client_id"],
          data.plan_numero    if data.plan_numero    is not None else src["plan_numero"],
          src["atelier"],
          data.date_echeance  or src["date_echeance"],
          data.notes          if data.notes          is not None else src["notes"],
          src["sous_traitant"], src["sous_traitant_op"], src["sous_traitant_cout"],
          produit_prix_snapshot, src.get("variant_key"), selections, src.get("variant_price_delta")), fetch_one=True)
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

    # Copy BOM: of_bom holds the total for the whole OF, so it follows the quantity of the copy
    ratio = float(quantite) / float(src["quantite"] or quantite)
    for b in q(db, "SELECT * FROM of_bom WHERE of_id=%s", (of_id,)):
        exe(db, "INSERT INTO of_bom (of_id, materiau_id, quantite_planifiee) VALUES (%s,%s,%s)",
            (new_id, b["materiau_id"], round(float(b["quantite_planifiee"] or 0) * ratio, 6)))

    save_invoice_snapshot(db, new_id, produit, quantite, produit_prix_snapshot, src["sous_traitant_cout"], user)

    # Delivery note created with the OF (setting bl_auto_creation)
    try:
        with transaction(db):
            rules.create_auto_bl(db, new_id, quantite)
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

    # 2b. Operations not finished stop with the OF (an "en cours" operation would stay open forever
    #     on the shop-floor screen and in the operators' hours)
    exe(db, """UPDATE of_operations SET statut='CANCELLED', pause_debut=NULL,
                      fin = CASE WHEN statut='IN_PROGRESS' THEN COALESCE(fin, NOW()) ELSE fin END
               WHERE of_id=%s AND statut NOT IN ('COMPLETED','CANCELLED')""", (of_id,))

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

    # 4. Receipts (BR): only those still waiting are cancelled. Goods already in stock stay there with their
    #    receipt, which must remain so that the supplier's invoice can be entered from it.
    bcs = q(db, """
        SELECT bc.id, bc.numero FROM bons_commande bc JOIN demandes_achat da ON da.id = bc.da_id
        WHERE da.of_id = %s ORDER BY bc.id
    """, (of_id,)) or []
    for bc in bcs:
        lock_bc(db, bc["id"])
        for br in q(db, f"""SELECT id, numero AS br_numero, statut, posted_to_stock FROM bons_reception
                            WHERE bc_id=%s AND COALESCE(statut,'') NOT IN {ANNULES} ORDER BY id""", (bc["id"],)) or []:
            if est_en_stock(br):
                summary["warnings"].append(
                    f"⚠ BR {br['br_numero']} : marchandises déjà en stock, réception conservée")
                continue
            exe(db, "UPDATE bons_reception SET statut='ANNULE' WHERE id=%s", (br["id"],))
            summary["warnings"].append(f"⚠ BR {br['br_numero']} ({br['statut']}) annulé")
        sync_bc(db, bc["id"])   # partly received: closed with what came in

    # Requests ordered through a price request share an order with other needs: that order is kept
    for da in das:
        if da["da_numero"] in summary["da_cancelled"]:
            for bc in bcs_actifs(db, da["id"]):
                if bc["id"] not in {b["id"] for b in bcs}:
                    summary["warnings"].append(
                        f"⚠ DA {da['da_numero']} : commandée sur le BC {bc['bc_numero']} ({bc['fournisseur']}), "
                        f"qui n'est pas annulé — à voir avec les achats")

    # 5. Reverse ALL stock movements (SORTIE, RESERVATION, DEDUCTION)
    # Net quantity still out of stock per material for this OF: exits (start, materials added
    # in production) minus what already came back (materials removed in production, returns).
    # One update per material on its current, locked stock (several exits must not overwrite each other).
    movements = q(db, """
        SELECT ms.materiau_id,
               SUM(CASE WHEN ms.type IN ('SORTIE', 'RESERVATION', 'DEDUCTION') THEN ms.quantite
                        WHEN ms.type = 'ENTREE' THEN -ms.quantite ELSE 0 END) AS net
        FROM mouvements_stock ms
        WHERE ms.of_id = %s
        GROUP BY ms.materiau_id
        ORDER BY ms.materiau_id
    """, (of_id,)) or []
    for mv in movements:
        try:
            quantite_mv = round(float(mv.get("net") or 0), 6)
            if quantite_mv <= 0:
                continue
            mat = q(db, "SELECT nom, code, stock_actuel FROM materiaux WHERE id=%s FOR UPDATE",
                    (mv["materiau_id"],), fetch_one=True) or {}
            stock_avant = float(mat.get("stock_actuel") or 0)
            stock_apres = round(stock_avant + quantite_mv, 6)
            exe(db, "UPDATE materiaux SET stock_actuel=%s WHERE id=%s", (stock_apres, mv["materiau_id"]))
            exe(db, """
                INSERT INTO mouvements_stock
                    (materiau_id, of_id, type, quantite, stock_avant, stock_apres, motif)
                VALUES (%s, %s, 'ENTREE', %s, %s, %s, %s)
            """, (mv["materiau_id"], of_id, quantite_mv, stock_avant, stock_apres,
                  f"Reversal: sortie automatique — OF {numero} annulé"))
            log_activity(db, "STOCK_REVERSAL", "MATERIAU",
                         mv["materiau_id"], mat.get("code"),
                         user_id, user_nom,
                         old_value={"stock": stock_avant}, new_value={"stock": stock_apres},
                         changes_summary=f"Stock restauré: {mat.get('nom','—')} +{quantite_mv:g} ({stock_avant:g}→{stock_apres:g}) — OF {numero} annulé")
            summary["stock_reversed"].append({
                "materiau": mat.get("nom", "—"), "code": mat.get("code", "—"),
                "quantite": quantite_mv, "before": stock_avant, "after": stock_apres,
                "stock_avant": stock_avant, "stock_apres": stock_apres, "type_reversed": "SORTIE",
            })
        except (ValueError, TypeError, KeyError) as e:
            logger.error(f"Stock reversal error for OF {of_id}: {e}")
            summary["warnings"].append(f"⚠ Erreur reversal stock: {e}")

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
    # Setting of_delete_role: ADMIN = admins only; MANAGER = managers and admins
    need = str(get_all_settings(db).get("of_delete_role") or "").strip().upper()
    allowed = {"ADMIN": {"ADMIN"}, "MANAGER": {"ADMIN", "MANAGER"}}.get(need)
    if allowed and _user_role(user) not in allowed:
        raise HTTPException(403, f"Annulation d'un OF réservée au rôle {need}"
                                 f"{' ou ADMIN' if need == 'MANAGER' else ''} (Paramètres > Accès)")
    if of["statut"] == "COMPLETED":
        raise HTTPException(400,
            "Un OF terminé ne peut pas être annulé. "
            "Créer une Non-Conformité si nécessaire.")

    user_id  = user.get("id")
    user_nom = f"{user.get('prenom','')} {user.get('nom','')}".strip()

    numero = cancel_keeping_notes(db, "ordres_fabrication", of_id, data.reason)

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
                   user=Depends(require_roles_decorator(OF_WRITE_ROLES)), db=Depends(get_db), request: Request = None):
    """Full edit of an OF — header + operations + BOM.

    Once production has started (IN_PROGRESS) the operations carry real times and the
    materials have left the stock: only the header (priority, lead, customer, plan,
    workshop, due date, notes, subcontracting) changes; product, quantity, operations
    and materials are kept and any change to them is refused."""
    of = load_of_for(db, of_id, user, write=True)
    check_version(db, "ordres_fabrication", of_id, request)
    if of["statut"] in ("COMPLETED", "CANCELLED"):
        raise HTTPException(400, "Impossible de modifier un OF terminé ou annulé")
    if data.quantite is None or int(data.quantite) < 1:
        raise HTTPException(400, "La quantité doit être un entier supérieur ou égal à 1")
    if data.chef_projet_id is not None and data.chef_projet_id != of.get("chef_projet_id"):
        _check_chef_assignment(db, data.chef_projet_id, user)
    if of["statut"] == "IN_PROGRESS":
        if int(data.produit_id) != int(of["produit_id"]) or int(data.quantite) != int(of["quantite"]):
            raise HTTPException(409, "OF en cours : le produit et la quantité ne peuvent plus changer")
        exe(db, """
            UPDATE ordres_fabrication SET priorite=%s, chef_projet_id=%s, client_id=%s, plan_numero=%s,
                   atelier=%s, date_echeance=%s, notes=%s, sous_traitant=%s, sous_traitant_op=%s,
                   sous_traitant_cout=%s
            WHERE id=%s
        """, (data.priorite, data.chef_projet_id, data.client_id, data.plan_numero, data.atelier,
              data.date_echeance, data.notes, data.sous_traitant, data.sous_traitant_op,
              data.sous_traitant_cout, of_id))
        _carry_subcontract_cost(db, of_id, data.sous_traitant_cout)
        return {"message": "OF en cours : en-tête mis à jour (opérations et matières inchangées)"}

    product_changed = int(data.produit_id) != int(of["produit_id"])
    qty_changed = int(data.quantite) != int(of["quantite"])
    produit = q(db, "SELECT * FROM produits WHERE id=%s", (data.produit_id,), fetch_one=True)
    if not produit:
        raise HTTPException(404, "Produit non trouvé")
    if product_changed or qty_changed:
        _check_not_billed(db, of)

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

    # The form carries only name, machine, operators and order: everything else set on an
    # operation (labour-cost mode and rates, estimate, notes) is carried over by operation name.
    previous = q(db, """SELECT id, nom, mode_calcul_mo, montant_mo_pcs, montant_mo_heure,
                               duree_estimee_heures, notes
                        FROM of_operations WHERE of_id=%s ORDER BY ordre, id""", (of_id,))
    allocations = {(r["of_operation_id"], r["operateur_id"]): r for r in q(db, """
        SELECT oo.of_operation_id, oo.operateur_id, oo.taux_horaire, oo.heures_allocuees
        FROM op_operateurs oo JOIN of_operations op ON op.id = oo.of_operation_id
        WHERE op.of_id=%s""", (of_id,))}
    exe(db, "DELETE FROM of_operations WHERE of_id=%s", (of_id,))
    for i, op in enumerate(data.operations):
        old = next((r for r in previous if r["nom"] == op.operation_nom), None)
        if old:
            previous.remove(old)
        op_row = q(db, """
            INSERT INTO of_operations (of_id, ordre, nom, machine_id, statut)
            VALUES (%s,%s,%s,%s,'PENDING')
            RETURNING id
        """, (of_id, op.ordre if op.ordre else i + 1, op.operation_nom, op.machine_id), fetch_one=True)
        op_id = op_row["id"] if op_row else None
        if op_id:
            if old:
                exe(db, """UPDATE of_operations SET mode_calcul_mo=%s, montant_mo_pcs=%s, montant_mo_heure=%s,
                                  duree_estimee_heures=%s, notes=%s WHERE id=%s""",
                    (old["mode_calcul_mo"], old["montant_mo_pcs"], old["montant_mo_heure"],
                     old["duree_estimee_heures"], old["notes"], op_id))
            for oper_id in op.operateur_ids:
                kept = allocations.get((old["id"], oper_id), {}) if old else {}
                exe(db, """INSERT INTO op_operateurs (of_operation_id, operateur_id, taux_horaire, heures_allocuees)
                           VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
                    (op_id, oper_id, kept.get("taux_horaire"), kept.get("heures_allocuees")))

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

    # Price, sales amount, margin and delivery note follow the edit
    if product_changed:
        # Another product: its own price. The options of the previous product no longer apply.
        prix = float(produit.get("prix_vente_ht") or 0)
        exe(db, """UPDATE ordres_fabrication SET produit_prix_snapshot=%s, variant_key=NULL, variant_selections=NULL,
                          variant_price_delta=0 WHERE id=%s""", (prix, of_id))
    else:
        prix = float(of.get("produit_prix_snapshot") or 0)     # same product: the agreed price stays
    if product_changed or qty_changed:
        # An ordered 12,5 m made as 13 pieces is billed 12,5; a quantity typed here is billed as typed
        exe(db, "UPDATE ordres_fabrication SET quantite_facturee=NULL WHERE id=%s", (of_id,))
        bls = q(db, """SELECT id, statut, quantite_livree FROM bons_livraison
                       WHERE of_id=%s AND statut NOT IN ('ANNULE','CANCELLED') ORDER BY id FOR UPDATE""", (of_id,)) or []
        if len(bls) == 1 and bls[0]["statut"] == "DRAFT" and not bls[0]["quantite_livree"]:
            exe(db, "UPDATE bons_livraison SET quantite=%s WHERE id=%s", (data.quantite, bls[0]["id"]))
        _follow_auto_order(db, of_id, produit, data.quantite)
    save_invoice_snapshot(db, of_id, produit, data.quantite, prix, data.sous_traitant_cout, user)

    return {"message": "OF mis à jour complet"}


def _follow_auto_order(db, of_id, produit, quantite):
    """The order created from this OF (nobody typed it) follows its product, quantity and amount.
    An order entered by sales, or already invoiced, is never touched."""
    cmd = q(db, """
        SELECT c.id, MIN(l.id) AS ligne_id FROM ordres_fabrication o
        JOIN commandes_client c ON c.id = o.commande_id AND c.auto_from_of
        JOIN commande_client_lignes l ON l.commande_id = c.id
        WHERE o.id=%s AND NOT EXISTS (SELECT 1 FROM factures f WHERE f.commande_id = c.id AND f.statut <> 'ANNULEE')
          AND NOT EXISTS (SELECT 1 FROM ordres_fabrication x WHERE x.commande_id = c.id AND x.id <> o.id AND x.statut <> 'CANCELLED')
        GROUP BY c.id HAVING COUNT(*) = 1""", (of_id,), fetch_one=True)
    if not cmd:
        return
    from routes.devis import resync_commande_amount
    exe(db, "UPDATE commande_client_lignes SET produit_id=%s, designation=%s, quantite=%s WHERE id=%s",
        (produit["id"], produit.get("nom"), quantite, cmd["ligne_id"]))
    resync_commande_amount(db, cmd["id"])


def _check_not_billed(db, of):
    """Product and quantity are fixed once an invoice or a delivery exists for the OF."""
    fac = q(db, "SELECT numero FROM factures WHERE of_id=%s AND statut<>'ANNULEE' ORDER BY id LIMIT 1", (of["id"],), fetch_one=True)
    if fac:
        raise HTTPException(409, f"OF déjà facturé ({fac['numero']}) : le produit et la quantité ne peuvent plus changer")
    bl = q(db, "SELECT numero FROM bons_livraison WHERE of_id=%s AND statut IN ('LIVRE','LIVRE_PARTIEL') ORDER BY id LIMIT 1",
           (of["id"],), fetch_one=True)
    if bl:
        raise HTTPException(409, f"OF déjà livré ({bl['numero']}) : le produit et la quantité ne peuvent plus changer")


def _carry_subcontract_cost(db, of_id, cout):
    """Subcontracting cost corrected during production: the estimated cost and margin follow (the actual ones are
    recomputed from it at each operation and at the end)."""
    s = q(db, "SELECT montant_vente_ht, cost_materiel_estime, cost_main_oeuvre_estime FROM of_invoice_snapshot WHERE of_id=%s",
          (of_id,), fetch_one=True)
    if not s:
        return
    cout, vente = float(cout or 0), float(s["montant_vente_ht"] or 0)
    total = float(s["cost_materiel_estime"] or 0) + float(s["cost_main_oeuvre_estime"] or 0) + cout
    exe(db, """UPDATE of_invoice_snapshot SET cost_sous_traitance=%s, cost_total_estime=%s, marge_brute_estime=%s,
                      marge_pourcentage=%s WHERE of_id=%s""",
        (cout, total, vente - total, marge_pct(vente - total, vente), of_id))


@router.put("/{of_id}/prix", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE"]))])
@atomic
def set_of_prix(of_id: int, data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """New selling price of an OF, at any stage until it is invoiced, carried to its order and draft invoice
    (routes/prix_vente.py)."""
    from routes.prix_vente import demande_prix
    check_version(db, "ordres_fabrication", of_id, request)
    of = q(db, "SELECT produit_id, variant_price_delta FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
    if not of:
        raise HTTPException(404, "OF non trouvé")
    return demande_prix(db, "of", of_id, data, user, request, of["produit_id"], of["variant_price_delta"] or 0)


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


class OFDocVisibility(BaseModel):
    pour_atelier: bool

def _migrate_of_docs(db):
    """No-op: this schema is created by backend/migrations (see migrate.py). Kept so existing callers still work."""
    return None


@router.get("/{of_id}/documents",
            dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","FINANCE","CHEF_ATELIER","QUALITY_MANAGER"]))])
def list_of_documents(of_id: int, db=Depends(get_db), user=Depends(get_current_user)):
    _migrate_of_docs(db)
    load_of_for(db, of_id, user)   # a chief sees only the documents of his own OFs
    return serialize(q(db, """
        SELECT id, filename, content_type, file_size, uploaded_by, uploaded_at, pour_atelier
        FROM of_documents WHERE of_id=%s ORDER BY uploaded_at DESC
    """, (of_id,)))

@router.post("/{of_id}/documents", status_code=201,
             dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","FINANCE","CHEF_ATELIER"]))])
def upload_of_document(of_id: int, data: OFDocCreate, db=Depends(get_db),
                       user=Depends(get_current_user)):
    _migrate_of_docs(db)
    load_of_for(db, of_id, user)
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
def download_of_document(of_id: int, doc_id: int, db=Depends(get_db), user=Depends(get_current_user)):
    _migrate_of_docs(db)
    load_of_for(db, of_id, user)
    return _send_of_document(q(db, "SELECT * FROM of_documents WHERE id=%s AND of_id=%s", (doc_id, of_id), fetch_one=True))


def _send_of_document(row):
    if not row:
        raise HTTPException(404, "Document introuvable")
    try:
        raw = base64.b64decode(row["file_data"])
    except Exception:
        raise HTTPException(500, "Données corrompues")
    return safe_file_response(raw, row["content_type"], row["filename"], download=True)


@router.put("/{of_id}/documents/{doc_id}",
            dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","CHEF_ATELIER"]))])
def set_of_document_visibility(of_id: int, doc_id: int, data: OFDocVisibility, db=Depends(get_db), user=Depends(get_current_user)):
    """Show a file to the operators of the order, or hide it from them."""
    load_of_for(db, of_id, user)
    if not q(db, "UPDATE of_documents SET pour_atelier=%s WHERE id=%s AND of_id=%s RETURNING id",
             (data.pour_atelier, doc_id, of_id), fetch_one=True):
        raise HTTPException(404, "Document introuvable")
    return {"id": doc_id, "pour_atelier": data.pour_atelier}


# The workshop's view: only the files chosen for it, only on the orders the person works on.
_ATELIER = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "OPERATOR"]


@router.get("/{of_id}/plans", dependencies=[Depends(require_roles_decorator(_ATELIER))])
def list_of_plans(of_id: int, db=Depends(get_db), user=Depends(get_current_user)):
    load_of_for(db, of_id, user)
    return serialize(q(db, """SELECT id, filename, content_type, file_size FROM of_documents
                              WHERE of_id=%s AND pour_atelier ORDER BY filename, id""", (of_id,)))


@router.get("/{of_id}/plans/{doc_id}/download", dependencies=[Depends(require_roles_decorator(_ATELIER))])
def download_of_plan(of_id: int, doc_id: int, db=Depends(get_db), user=Depends(get_current_user)):
    load_of_for(db, of_id, user)
    return _send_of_document(q(db, "SELECT * FROM of_documents WHERE id=%s AND of_id=%s AND pour_atelier",
                               (doc_id, of_id), fetch_one=True))

@router.delete("/{of_id}/documents/{doc_id}",
               dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER"]))])
def delete_of_document(of_id: int, doc_id: int, db=Depends(get_db)):
    _migrate_of_docs(db)
    if not q(db, "SELECT id FROM of_documents WHERE id=%s AND of_id=%s", (doc_id, of_id), fetch_one=True):
        raise HTTPException(404, "Document introuvable")
    exe(db, "DELETE FROM of_documents WHERE id=%s", (doc_id,))
    return {"message": "Document supprimé"}
