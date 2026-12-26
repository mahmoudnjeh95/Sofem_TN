"""SOFEM MES v6.0 — Demandes Achat (patched)
Fixes:
  - Race condition in DA/BC/BR numbering: insert-first, id-based numero
  - N+1 in list_da: BC/BR data batch-fetched in one query
  - Cascading cancellations: DA → BC → BR
"""

import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from database import get_db, q, exe, serialize, temp_numero, finalize_number, log_activity, atomic, transaction
from auth import require_any_role, require_roles_decorator, get_current_user, get_pdf_user, require_manager_or_admin, require_pdf_roles
from routes.achats.roles import (PURCHASING_ROLES, PURCHASE_LIST_ROLES, PURCHASE_DOC_ROLES, DA_CREATE_ROLES,
                                  DA_EDIT_ROLES, DA_APPROVE_ROLES, DA_DECIDE_ROLES, SUPPLIER_INVOICE_ROLES, SUPPLIER_INVOICE_FILE_ROLES)
from models import DACreate, DAUpdate, CancelRequest
from routes.annulation import cancel_keeping_notes
from routes.achats.suivi import ANNULES, bcs_actifs, create_pending_br, est_en_stock, lock_bc
from routes.pagination import limit_param, offset_param, paged_query
from activity_logger import log_database_operation, log_status_transition, log_delete
from datetime import datetime
import io
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas
from routes.of.of_completed import get_of_completed
from safe import swallow

logger = logging.getLogger("sofem-achats")

router = APIRouter(prefix="/api/achats/da", tags=["achats-da"])

# SNAPSHOT POLICY: For DA linked to OF, use OF completion snapshot for product context
# This maintains consistency between production (OF) and procurement (DA/BC/BR) snapshots


def _make_bc_br(db, da_id, override_fournisseur_id=None):
    """Create a BC + BR pair for an approved DA. Race-free numbering."""
    year = datetime.now().year
    da = q(db, """
         SELECT da.*, m.nom materiau_nom, m.unite materiau_unite, m.prix_unitaire,
             m.fournisseur materiau_fournisseur,
             sup.fournisseur_id, sup.fournisseur_nom
        FROM demandes_achat da
        LEFT JOIN materiaux m ON da.materiau_id = m.id
        LEFT JOIN LATERAL (
            SELECT f.id AS fournisseur_id, f.nom AS fournisseur_nom FROM fournisseurs f
            WHERE f.id = COALESCE(da.fournisseur_id, (
                SELECT mf.fournisseur_id FROM materiau_fournisseurs mf
                WHERE mf.materiau_id = m.id
                ORDER BY mf.principal DESC NULLS LAST, mf.id ASC LIMIT 1))
        ) sup ON TRUE   -- the supplier chosen on the request, else the material's main one
        WHERE da.id = %s
    """, (da_id,), fetch_one=True)
    if not da:
        return None

    try:
        fournisseur_id = override_fournisseur_id or da.get("fournisseur_id")
        desig = da.get("materiau_nom") or da.get("description", "—")
        unite = da.get("materiau_unite") or da.get("unite", "pcs")

        if not fournisseur_id:
            raise HTTPException(400, {
                "code": "NO_SUPPLIER",
                "error": f"Aucun fournisseur pour '{desig}' — sélectionnez-en un avant d'approuver"
            })

        f_row = q(db, "SELECT nom FROM fournisseurs WHERE id=%s", (fournisseur_id,), fetch_one=True)
        if not f_row:
            raise HTTPException(400, "Fournisseur introuvable")
        fournisseur = f_row["nom"]

        # BC — race-free
        tmp_bc = temp_numero("BC", db)
        bc_row = q(db, """
            INSERT INTO bons_commande (numero, fournisseur_id, fournisseur, da_id, statut, notes)
            VALUES (%s, %s, %s, %s, 'DRAFT', %s)
            RETURNING id
        """, (tmp_bc, fournisseur_id, fournisseur, da_id,
              "Généré automatiquement depuis " + str(da.get("numero", "—"))), fetch_one=True)
        bc_id = bc_row["id"] if bc_row else None
        if not bc_id:
            raise ValueError("Failed to create BC record")
        bc_num = finalize_number(db, "bons_commande", "numero", bc_id, "BC", year)

        bc_ligne_row = q(db, """
            INSERT INTO bc_lignes (bc_id, materiau_id, description, quantite, unite)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id, quantite
        """, (bc_id, da.get("materiau_id"), desig, float(da.get("quantite") or 0), unite), fetch_one=True)
        bc_ligne_id = bc_ligne_row["id"] if bc_ligne_row else None
        quantite_commandee = float(bc_ligne_row["quantite"]) if bc_ligne_row else 0

        # BR — race-free
        tmp_br = temp_numero("BR", db)
        br_row = q(db, """
            INSERT INTO bons_reception (numero, bc_id, date_reception, statut, notes)
            VALUES (%s, %s, NULL, 'EN_ATTENTE', %s)
            RETURNING id
        """, (tmp_br, bc_id, "En attente de réception - " + str(da.get("numero", "—"))), fetch_one=True)
        br_id = br_row["id"] if br_row else None
        if not br_id:
            raise ValueError("Failed to create BR record")
        br_num = finalize_number(db, "bons_reception", "numero", br_id, "BR", year)

        if bc_ligne_id:
            exe(db, "INSERT INTO br_lignes (br_id, bc_ligne_id, quantite_commandee, quantite_recue) VALUES (%s, %s, %s, 0)",
                (br_id, bc_ligne_id, quantite_commandee))
    except (ValueError, TypeError, KeyError):
        logger.error(f"create_bc_br failed for DA {da_id}", exc_info=True)
        return None

    exe(db, "UPDATE demandes_achat SET statut='ORDERED' WHERE id=%s", (da_id,))

    return {
        "bc_id": bc_id, "bc_numero": bc_num,
        "br_id": br_id, "br_numero": br_num,
        "fournisseur": fournisseur,
    }



# ── Settings: who approves, and automatic approval of small requests ──────

def _da_amount(db, da_id):
    """Estimated value of a purchase request: quantity × the article's unit price (0 if unknown)."""
    r = q(db, """SELECT COALESCE(m.prix_unitaire, 0) * COALESCE(da.quantite, 0) AS montant
                 FROM demandes_achat da LEFT JOIN materiaux m ON m.id = da.materiau_id
                 WHERE da.id = %s""", (da_id,), fetch_one=True)
    return float((r or {}).get("montant") or 0)


# Who may approve a request above the da_approval_threshold. The code used to say ("ADMIN", "DIRECTION"), but there is
# no DIRECTION role: only ADMIN ever passed. Kept as it behaved, now explicit. If managers should approve above the
# threshold too, add "MANAGER" here (a business decision, not a typo fix).
THRESHOLD_APPROVER_ROLES = ("ADMIN",)


def check_da_approver(settings, user):
    """Setting da_approve_role: ADMIN = admins only; MANAGER = managers and admins; empty = role rules only."""
    need = str(settings.get("da_approve_role") or "").strip().upper()
    allowed = {"ADMIN": {"ADMIN"}, "MANAGER": {"ADMIN", "MANAGER"}}.get(need)
    if allowed and (user or {}).get("role") not in allowed:
        raise HTTPException(403, f"Approbation des demandes d'achat réservée au rôle {need}"
                                 f"{' ou ADMIN' if need == 'MANAGER' else ''} (Paramètres > Accès)")


def auto_approve_small_da(db, da_id, user=None, settings=None):
    """Setting da_auto_approve_seuil: a request worth less than the threshold is approved at
    once (its BC and BR are created). Requests with no known price are never auto-approved."""
    from routes.settings import get_all_settings
    settings = get_all_settings(db) if settings is None else settings
    try:
        seuil = float(settings.get("da_auto_approve_seuil") or 0)
    except (TypeError, ValueError):
        seuil = 0
    if seuil <= 0:
        return None
    montant = _da_amount(db, da_id)
    if not (0 < montant < seuil):
        return None
    try:   # no known supplier (or any refusal): the request simply waits for a manual approval
        with transaction(db):
            result = _make_bc_br(db, da_id)
    except HTTPException as e:
        logger.info(f"DA {da_id}: not approved automatically: {e.detail}")
        return None
    if result:
        da = q(db, "SELECT numero FROM demandes_achat WHERE id=%s", (da_id,), fetch_one=True) or {}
        log_activity(db, action="APPROVED", entity_type="DA", entity_id=da_id, entity_numero=da.get("numero"),
                     user_id=(user or {}).get("id"),
                     changes_summary=f"DA {da.get('numero')} approuvée automatiquement ({montant:.3f} TND < seuil {seuil:.3f} TND)"
                                     f" — {result['bc_numero']} + {result['br_numero']} créés")
    return result


def _check_seuil(db, user, da_id, settings=None, montant_commande=0):
    """Who may approve this request: the role setting, then the amount above which only an administrator may."""
    from routes.settings import get_all_settings
    settings = get_all_settings(db) if settings is None else settings
    check_da_approver(settings, user)
    try:
        threshold = float(settings.get("da_approval_threshold", 0) or 0)
    except (TypeError, ValueError):
        threshold = 0
    if threshold <= 0:
        return
    montant = max(_da_amount(db, da_id), float(montant_commande or 0))
    if montant > threshold and (user or {}).get("role") not in THRESHOLD_APPROVER_ROLES:
        raise HTTPException(403, {
            "ok": False, "code": "THRESHOLD_EXCEEDED",
            "error": f"Montant ({montant:.0f} TND) dépasse le seuil d'approbation ({threshold:.0f} TND) — validation DIRECTION requise",
            "montant": montant, "threshold": threshold
        })


# A request may be approved or refused only before it is ordered. APPROVED is kept here for the requests left
# "approved" without any order by an old cancellation: approving them again orders them.
DA_OUVERTES = ("DRAFT", "PENDING", "EN_ATTENTE", "APPROVED", None)


def _lock_da(db, da_id):
    return q(db, "SELECT * FROM demandes_achat WHERE id=%s FOR UPDATE", (da_id,), fetch_one=True)


def _check_da_ouverte(da, action):
    if da["statut"] not in DA_OUVERTES:
        etat = {"ORDERED": "déjà commandée", "RECEIVED": "déjà reçue", "REJECTED": "refusée",
                "CANCELLED": "annulée", "ANNULE": "annulée"}.get(da["statut"], da["statut"])
        raise HTTPException(409, f"DA {da['numero']} {etat} : elle ne peut plus être {action}")



def check_da_commandable(db, user, da_id, lignes):
    """An order typed for a request approves it: same rules (role, amount), and one live order per request."""
    da = _lock_da(db, da_id)
    if not da:
        raise HTTPException(404, "Demande d'achat introuvable")
    bcs = bcs_actifs(db, da_id)
    if bcs:
        raise HTTPException(409, f"DA {da['numero']} déjà commandée ({bcs[0]['bc_numero']})")
    _check_da_ouverte(da, "commandée")
    prix = {r["id"]: float(r["p"] or 0) for r in q(db, "SELECT id, prix_unitaire AS p FROM materiaux WHERE id = ANY(%s)",
                                                   ([l.materiau_id for l in lignes if l.materiau_id],)) or []}
    _check_seuil(db, user, da_id, montant_commande=sum(prix.get(l.materiau_id, 0) * float(l.quantite or 0) for l in lignes))


# ── LIST ──────────────────────────────────────────────────

@router.get("", dependencies=[Depends(require_roles_decorator(PURCHASE_LIST_ROLES))])
def list_da(response: Response = None, limit: Optional[int] = limit_param(), offset: int = offset_param(),
            db=Depends(get_db)):
    das = serialize(paged_query(db, """
        SELECT da.*, da.numero AS da_numero, m.nom materiau_nom,
               o.numero of_numero,
               (d.prenom||' '||d.nom) demandeur_nom,
               (v.prenom||' '||v.nom) valideur_nom,
               sup.fournisseur_id, sup.fournisseur_nom
        FROM demandes_achat da
        LEFT JOIN materiaux m ON da.materiau_id = m.id
        LEFT JOIN ordres_fabrication o ON da.of_id = o.id
        LEFT JOIN users d ON da.demandeur_id = d.id
        LEFT JOIN users v ON da.valideur_id = v.id
        LEFT JOIN LATERAL (
            SELECT f.id AS fournisseur_id, f.nom AS fournisseur_nom FROM fournisseurs f
            WHERE f.id = COALESCE(da.fournisseur_id, (
                SELECT mf.fournisseur_id FROM materiau_fournisseurs mf
                WHERE mf.materiau_id = m.id
                ORDER BY mf.principal DESC NULLS LAST, mf.id ASC LIMIT 1))
        ) sup ON TRUE   -- the supplier chosen on the request, else the material's main one
        ORDER BY da.created_at DESC, da.id DESC
    """, [], limit, offset, response))

    if isinstance(das, dict):
        das = [das]

    if not das:
        return das

    # ── Batch-fetch BC+BR for all DAs in ONE query (eliminates N+1) ──
    da_ids = [da["id"] for da in das]
    placeholders = ",".join(["%s"] * len(da_ids))
    bc_rows = q(db, f"""
        SELECT lien.da_id, bc.id, bc.numero AS bc_numero, bc.statut,
               br.id br_id, br.numero AS br_numero, br.statut br_statut
        FROM (SELECT da_id, id AS bc_id FROM bons_commande WHERE da_id IN ({placeholders})
              UNION SELECT da_id, bc_id FROM bc_lignes WHERE da_id IN ({placeholders})) lien
        JOIN bons_commande bc ON bc.id = lien.bc_id
        LEFT JOIN bons_reception br ON br.bc_id = bc.id AND COALESCE(br.statut,'') NOT IN {ANNULES}
        WHERE COALESCE(bc.statut,'') NOT IN {ANNULES}
        ORDER BY bc.id DESC, br.id DESC
    """, da_ids + da_ids)

    if isinstance(bc_rows, dict):
        bc_rows = [bc_rows]
    if not bc_rows:
        bc_rows = []

    # Group by da_id, keep only the latest live BC per DA (a cancelled order leaves the request open)
    bc_by_da: dict = {}
    for row in bc_rows:
        did = row["da_id"]
        if did not in bc_by_da:
            bc_by_da[did] = row

    for da in das:
        da["bc"] = serialize(bc_by_da.get(da["id"]))

    return das


# ── CREATE ────────────────────────────────────────────────

@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(DA_CREATE_ROLES))])
@log_database_operation(action="CREATE", entity_type="DA")
@atomic
def create_da(data: DACreate, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    year = datetime.now().year
    tmp = temp_numero("DA", db)
    da_row = q(db, """
        INSERT INTO demandes_achat
          (numero, of_id, materiau_id, description, objet, quantite, unite, urgence, notes, demandeur_id)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        RETURNING id
    """, (tmp, data.of_id, data.materiau_id, data.description, data.objet,
          data.quantite, data.unite, data.urgence, data.notes, data.demandeur_id or user.get("id")), fetch_one=True)  # users.id
    da_id = da_row["id"] if da_row else None
    if not da_id:
        raise ValueError("Failed to create DA record")
    numero = finalize_number(db, "demandes_achat", "numero", da_id, "DA", year)
    
    log_activity(db, "CREATE", "DA", da_id, numero,
                 user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 new_value=data.dict(), changes_summary=f"DA {numero} créée")
    
    auto = None if data.brouillon else auto_approve_small_da(db, da_id, user)
    if auto:
        return {"id": da_id, "da_numero": numero, "auto_approved": True, **auto,
                "message": f"Demande créée et approuvée automatiquement — {auto['bc_numero']} + {auto['br_numero']} créés"}
    return {"id": da_id, "da_numero": numero, "message": "Demande créée"}


# ── UPDATE ────────────────────────────────────────────────

@router.put("/{da_id}", dependencies=[Depends(require_roles_decorator(DA_EDIT_ROLES))])
@log_status_transition(entity_type="DA")
@atomic
def update_da(da_id: int, data: DAUpdate, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    da = _lock_da(db, da_id)   # two people deciding at once: the second one sees the first one's decision
    if not da:
        raise HTTPException(404, "DA introuvable")

    if data.statut in ("APPROVED", "REJECTED") and data.statut != da["statut"] and user.get("role") not in DA_DECIDE_ROLES:
        raise HTTPException(403, "Approuver ou refuser une demande d'achat est réservé aux responsables")
    if data.statut == "APPROVED":
        _check_da_ouverte(da, "approuvée")
        _check_seuil(db, user, da_id)

        if bcs_actifs(db, da_id):
            exe(db, "UPDATE demandes_achat SET statut='ORDERED' WHERE id=%s", (da_id,))
            log_activity(db, "UPDATE", "DA", da_id, da["numero"],
                         user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                         old_value={"statut": da["statut"]}, new_value={"statut": "ORDERED"},
                         changes_summary=f"DA {da['numero']} approuvée — BC/BR déjà existants")
            return {"message": "DA approuvée — BC/BR déjà existants"}
        result = _make_bc_br(db, da_id, override_fournisseur_id=data.fournisseur_id)
        if result:
            log_activity(db, "UPDATE", "DA", da_id, da["numero"],
                         user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                         old_value={"statut": da["statut"]}, new_value={"statut": "APPROVED"},
                         changes_summary=f"DA {da['numero']} approuvée — {result['bc_numero']} + {result['br_numero']} créés")
            return {
                "message": f"DA approuvée — {result['bc_numero']} + {result['br_numero']} créés",
                **result,
            }
        raise HTTPException(500, "Le bon de commande n'a pas pu être créé : la demande reste à approuver")

    updates = data.dict(exclude_none=True)
    if data.statut is not None:
        if data.statut == da["statut"]:
            updates.pop("statut")
        elif data.statut == "REJECTED":
            _check_da_ouverte(da, "refusée")
            if bcs_actifs(db, da_id):
                raise HTTPException(409, f"DA {da['numero']} déjà commandée : annulez d'abord le bon de commande")
        elif data.statut in ("DRAFT", "PENDING", "EN_ATTENTE"):
            if da["statut"] != "REJECTED":
                _check_da_ouverte(da, "modifiée")
        else:
            raise HTTPException(400, "Ce statut suit la commande et la réception : il ne se modifie pas à la main")
    # Prevent edits to quantity for already received DAs
    if updates.get('quantite') is not None and da.get('statut') in ('RECEIVED', 'RECU'):
        raise HTTPException(400, 'Impossible de modifier la quantité pour une DA déjà reçue')
    if updates:
        # If quantity changes, capture old value for logging and adjust linked BC/BR draft lines
        old_quant = float(da.get("quantite") or 0)
        new_quant = float(updates.get("quantite")) if updates.get("quantite") is not None else None

        # Apply the update to the DA
        fields, params = [], []
        for f, v in updates.items():
            fields.append(f"{f}=%s")
            params.append(v)
        params.append(da_id)
        exe(db, f"UPDATE demandes_achat SET {','.join(fields)} WHERE id=%s", params)

        if new_quant is not None and new_quant > old_quant and da["statut"] not in DA_OUVERTES:
            # Already approved: a larger quantity needs the same approval as a new request
            if user.get("role") not in DA_DECIDE_ROLES:
                raise HTTPException(403, "Cette demande est déjà approuvée : seul un responsable peut augmenter sa quantité")
            _check_seuil(db, user, da_id)

        # If quantite changed, update related BC lines (only for editable BCs) and BR ligne commandée
        if new_quant is not None and new_quant != old_quant:
            try:
                # Find BCs linked to this DA that are still DRAFT (editable)
                bc_rows = q(db, "SELECT id, statut FROM bons_commande WHERE da_id=%s", (da_id,))
                if isinstance(bc_rows, dict):
                    bc_rows = [bc_rows]
                for bc in bc_rows or []:
                    # Only update BC lines for BC in DRAFT state
                    if bc.get('statut') != 'DRAFT':
                        continue
                    # Update bc_lignes quantite for this material
                    exe(db, "UPDATE bc_lignes SET quantite=%s WHERE bc_id=%s AND materiau_id=%s",
                        (new_quant, bc.get('id'), da.get('materiau_id')))
                    # Update br_lignes.quantite_commandee if a BR exists and is not yet received
                    br_rows = q(db, "SELECT br.id, br.statut FROM bons_reception br JOIN bons_commande bc ON bc.id = br.bc_id WHERE bc.id = %s", (bc.get('id'),))
                    if isinstance(br_rows, dict):
                        br_rows = [br_rows]
                    for br in br_rows or []:
                        if br.get('statut') in ('COMPLET', 'RECU'):
                            continue
                        # Find bc_ligne id
                        bc_ligne = q(db, "SELECT id FROM bc_lignes WHERE bc_id=%s AND materiau_id=%s", (bc.get('id'), da.get('materiau_id')), fetch_one=True)
                        if bc_ligne:
                            exe(db, "UPDATE br_lignes SET quantite_commandee=%s WHERE bc_ligne_id=%s",
                                (new_quant, bc_ligne.get('id')))
            except Exception as e:
                logger.warning(f"Failed to propagate DA quantity change to BC/BR for DA {da_id}: {e}")

        # Log the update with clear audit message
        changelog = updates.copy()
        if new_quant is not None and new_quant != old_quant:
            changes_summary = f"DA {da['numero']} quantité: {old_quant} → {new_quant}"
            log_activity(db, "UPDATE", "DA", da_id, da["numero"],
                         user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                         old_value={"quantite": old_quant}, new_value={"quantite": new_quant},
                         changes_summary=changes_summary)
        else:
            log_activity(db, "UPDATE", "DA", da_id, da["numero"],
                         user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                         new_value=changelog,
                         changes_summary=f"DA {da['numero']} mise à jour")
    return {"message": "DA mise à jour"}


# ── PDF: Bon d'Achat ──────────────────────────────────────

@router.get("/{da_id}/ba")
def print_ba(da_id: int, user=Depends(require_pdf_roles(PURCHASE_LIST_ROLES)), db=Depends(get_db)):
    da = q(db, """
        SELECT da.*, da.numero AS da_numero, m.nom materiau_nom, m.code materiau_code, m.unite materiau_unite,
               o.numero of_numero, o.quantite of_quantite, o.date_echeance, o.id of_id, c.nom client_nom
        FROM demandes_achat da
        LEFT JOIN materiaux m ON da.materiau_id = m.id
        LEFT JOIN ordres_fabrication o ON da.of_id = o.id
        LEFT JOIN clients c ON c.id = o.client_id
        WHERE da.id = %s
    """, (da_id,), fetch_one=True)
    if not da:
        raise HTTPException(404, "DA introuvable")
    da = serialize(da)
    
    # SNAPSHOT POLICY: If DA is linked to OF, use OF completion snapshot for context
    if da.get("of_id"):
        snapshot = get_of_completed(db, da["of_id"])
        if snapshot:
            # Use product name/code from snapshot if no separate materiau_nom defined
            if not da.get("materiau_nom") or da.get("materiau_nom") == "—":
                da["materiau_nom"] = snapshot.get("produit_nom", da.get("materiau_nom"))
                da["materiau_code"] = snapshot.get("produit_code", da.get("materiau_code", ""))
            da["_from_snapshot"] = True

    from routes.settings import get_all_settings
    cfg = get_all_settings(db)
    S_NOM   = cfg.get("societe_nom",       "SOFEM")
    S_TAGLINE = cfg.get("societe_tagline",   "Partenaire des Briqueteries")
    S_ADDR  = cfg.get("societe_adresse",   "Route Sidi Salem 2.5KM")
    S_VILLE = cfg.get("societe_ville",     "Sfax")
    S_TEL   = cfg.get("societe_telephone", "+216 74 469 181")
    PDF_PIED = cfg.get("pdf_pied_custom",  "SOFEM MES v6.0")

    W, H = A4
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    RED   = colors.HexColor("#D42B2B")
    DARK  = colors.HexColor("#111111")
    GRAY  = colors.HexColor("#6B7280")
    LIGHT = colors.HexColor("#F5F5F5")
    WHITE = colors.white
    BORDER = colors.HexColor("#CCCCCC")
    now = datetime.now().strftime("%d/%m/%Y")

    c.setFillColor(LIGHT); c.rect(0, H-32*mm, W, 32*mm, fill=1, stroke=0)
    c.setFillColor(RED);  c.rect(0, H-34*mm, W, 2*mm, fill=1, stroke=0)
    c.setFillColor(RED);  c.roundRect(12*mm, H-28*mm, 18*mm, 18*mm, 3, fill=1, stroke=0)
    c.setFillColor(WHITE); c.setFont("Helvetica-Bold", 14); c.drawCentredString(21*mm, H-21*mm, "S")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 16); c.drawString(34*mm, H-20*mm, S_NOM)
    c.setFillColor(RED);   c.setFont("Helvetica", 6.5)
    c.drawString(34*mm, H-25*mm, S_TAGLINE.upper())
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 20); c.drawRightString(W-12*mm, H-18*mm, "BESOINS & ACHATS")
    c.setFillColor(RED);   c.setFont("Helvetica-Bold", 9);  c.drawRightString(W-12*mm, H-24*mm, "ENR-ACH-01")
    c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica", 7.5)
    c.drawRightString(W-12*mm, H-29*mm, f"Rev. 00  .  {now}")

    y = H - 50*mm
    c.setFillColor(LIGHT); c.rect(12*mm, y, W-24*mm, 14*mm, fill=1, stroke=0)
    c.setStrokeColor(BORDER); c.setLineWidth(0.5); c.rect(12*mm, y, W-24*mm, 14*mm, fill=0, stroke=1)

    def cell(lbl, val, x, y0):
        c.setFillColor(GRAY); c.setFont("Helvetica-Bold", 6.5); c.drawString(x, y0+10*mm, lbl.upper())
        c.setFillColor(DARK); c.setFont("Helvetica-Bold", 9);   c.drawString(x, y0+5.5*mm, str(val or "-")[:28])

    cell("DA N°",    da.get("numero", "—"),         14*mm, y)
    cell("OF N°",    da.get("of_numero"),     55*mm, y)
    cell("Client",   da.get("client_nom"),   100*mm, y)
    cell("Date",     now,                    155*mm, y)
    cell("Quantité", str(float(da.get("of_quantite") or da.get("quantite") or 0)), 14*mm, y-9*mm)
    cell("Urgence",  da.get("urgence", "—"),           55*mm, y-9*mm)
    cell("Statut",   da.get("statut", "—"),           100*mm, y-9*mm)

    y_cur = y - 18*mm
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 9); c.drawString(12*mm, y_cur+2*mm, "OBJET:")
    c.setFont("Helvetica", 9)
    try:
        objet_txt = str(da.get("objet") or da.get("description") or "—")
        words = objet_txt.split()
        lines_txt, line = [], ""
        for w in words:
            test = line + " " + w if line else w
            if c.stringWidth(test, "Helvetica", 9) < (W - 28*mm):
                line = test
            else:
                lines_txt.append(line)
                line = w
        if line:
            lines_txt.append(line)
    except (AttributeError, TypeError):
        lines_txt = [objet_txt[:80]] if objet_txt else ["—"]
    for i, lt in enumerate(lines_txt[:3]):
        c.drawString(12*mm, y_cur-5*mm - i*5*mm, lt)
    y_cur -= 8*mm + len(lines_txt[:3]) * 5*mm

    y_cur -= 6*mm
    cols = [12, 95, 145]
    c.setFillColor(DARK); c.rect(12*mm, y_cur-6*mm, W-24*mm, 8*mm, fill=1, stroke=0)
    for i, h in enumerate(["DÉSIGNATION", "QUANTITÉ", "UNITÉ"]):
        c.setFillColor(WHITE); c.setFont("Helvetica-Bold", 7.5)
        c.drawString(cols[i]*mm+1*mm, y_cur-3*mm, h)
    y_cur -= 14*mm
    desig = da.get("materiau_nom") or da.get("description") or "—"
    c.setFillColor(LIGHT); c.rect(12*mm, y_cur-5*mm, W-24*mm, 7*mm, fill=1, stroke=0)
    c.setStrokeColor(BORDER); c.rect(12*mm, y_cur-5*mm, W-24*mm, 7*mm, fill=0, stroke=1)
    c.setFillColor(DARK); c.setFont("Helvetica", 8.5)
    c.drawString(cols[0]*mm+1*mm, y_cur-2*mm, str(desig)[:50])
    c.drawString(cols[1]*mm+1*mm, y_cur-2*mm, str(float(da.get("quantite") or 0)))
    c.drawString(cols[2]*mm+1*mm, y_cur-2*mm, da.get("materiau_unite") or da.get("unite", "pcs"))
    for _ in range(5):
        y_cur -= 8*mm
        c.setStrokeColor(BORDER); c.setLineWidth(0.3)
        c.rect(12*mm, y_cur-5*mm, W-24*mm, 7*mm, fill=0, stroke=1)

    sig_y = max(y_cur - 40*mm, 22*mm)
    for label, sx in [("RESPONSABLE ATELIER", 12*mm), ("DIRECTION", W/2+5*mm)]:
        c.setStrokeColor(BORDER); c.setLineWidth(0.5)
        c.rect(sx, sig_y, 85*mm, 32*mm, fill=0, stroke=1)
        c.setFillColor(LIGHT); c.rect(sx, sig_y+26*mm, 85*mm, 6*mm, fill=1, stroke=0)
        c.setFillColor(GRAY);  c.setFont("Helvetica-Bold", 7); c.drawString(sx+2*mm, sig_y+28*mm, label)
        c.setFillColor(GRAY);  c.setFont("Helvetica", 7)
        c.drawString(sx+2*mm, sig_y+3*mm, "Date: _______________")
        c.line(sx+2*mm, sig_y+12*mm, sx+83*mm, sig_y+12*mm)

    c.setFillColor(DARK); c.rect(0, 0, W, 10*mm, fill=1, stroke=0)
    c.setFillColor(RED);  c.rect(0, 10*mm, W, 0.8*mm, fill=1, stroke=0)
    c.setFillColor(WHITE); c.setFont("Helvetica-Bold", 6.5)
    c.drawString(12*mm, 6.5*mm, f"{S_NOM} · {S_ADDR} · {S_VILLE} · {S_TEL}")
    c.drawRightString(W-12*mm, 6.5*mm, f"ENR-ACH-01 · {now} · {PDF_PIED}")

    c.save()
    buf.seek(0)
    return StreamingResponse(
        io.BytesIO(buf.read()),
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="BA_{da["numero"]}.pdf"'},
    )


def _erreur(e) -> str:
    d = e.detail if isinstance(e, HTTPException) else str(e)
    return d.get("error", str(d)) if isinstance(d, dict) else str(d)


def _group_order(db, das, fournisseur_id):
    """One order (and its pending receipt) for several requests to the same supplier; each line keeps its request."""
    nom = q(db, "SELECT nom FROM fournisseurs WHERE id=%s", (fournisseur_id,), fetch_one=True)["nom"]
    numeros = ", ".join(d["numero"] for d in das)
    bc_id = q(db, """INSERT INTO bons_commande (numero, fournisseur_id, fournisseur, statut, notes)
                     VALUES (%s, %s, %s, 'DRAFT', %s) RETURNING id""",
              (temp_numero("BC", db), fournisseur_id, nom, f"Généré depuis {numeros}"), fetch_one=True)["id"]
    bc_num = finalize_number(db, "bons_commande", "numero", bc_id, "BC", datetime.now().year)
    lignes = []
    for d in das:
        m = q(db, "SELECT nom, unite FROM materiaux WHERE id=%s", (d["materiau_id"],), fetch_one=True) if d.get("materiau_id") else None
        lid = q(db, """INSERT INTO bc_lignes (bc_id, materiau_id, description, quantite, unite, da_id)
                       VALUES (%s,%s,%s,%s,%s,%s) RETURNING id""",
                (bc_id, d.get("materiau_id"), (m or {}).get("nom") or d.get("description") or "—", d["quantite"],
                 (m or {}).get("unite") or d.get("unite") or "pcs", d["id"]), fetch_one=True)["id"]
        lignes.append((lid, d["quantite"], None))
        exe(db, "UPDATE demandes_achat SET statut='ORDERED' WHERE id=%s", (d["id"],))
    br_id, br_num = create_pending_br(db, bc_id, f"En attente de réception - {numeros}", lignes)
    return {"bc_id": bc_id, "bc_numero": bc_num, "br_id": br_id, "br_numero": br_num, "fournisseur": nom}


@router.post("/bulk-approve", dependencies=[Depends(require_roles_decorator(DA_APPROVE_ROLES))])
def bulk_approve_das(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Approve several requests. body: {ids: [1,2,3], grouper: true} — grouper: one order per supplier, not per request."""
    try:
        ids = sorted({int(i) for i in data.get("ids") or []})
    except (TypeError, ValueError):
        raise HTTPException(400, "Identifiants invalides")
    if not ids:
        raise HTTPException(400, "Aucun ID fourni")
    from routes.settings import get_all_settings
    settings = get_all_settings(db)
    check_da_approver(settings, user)
    qui = f"{user.get('prenom','')} {user.get('nom','')}".strip()

    # The supplier of each request: the one chosen on it, else the material's main one (as in _make_bc_br).
    groupes, par_fournisseur = [], {}
    for da_id in ids:
        f = q(db, """SELECT COALESCE(da.fournisseur_id, (SELECT mf.fournisseur_id FROM materiau_fournisseurs mf
                            WHERE mf.materiau_id = da.materiau_id ORDER BY mf.principal DESC NULLS LAST, mf.id LIMIT 1)) AS f
                     FROM demandes_achat da WHERE da.id=%s""", (da_id,), fetch_one=True)
        key = (f or {}).get("f") if data.get("grouper") else None
        if key is None:
            groupes.append((None, [da_id]))
        elif key in par_fournisseur:
            par_fournisseur[key].append(da_id)
        else:
            par_fournisseur[key] = [da_id]
            groupes.append((key, par_fournisseur[key]))

    results = {}
    for fournisseur_id, membres in groupes:
        # One transaction per order: a failure undoes that order's writes only; the others go on.
        faits = {}
        try:
            with transaction(db):
                das = []
                for da_id in membres:
                    da = _lock_da(db, da_id)
                    if not da or da["statut"] not in DA_OUVERTES:
                        faits[da_id] = {"ok": False, "error": "Statut invalide"}
                        continue
                    try:
                        _check_seuil(db, user, da_id, settings)
                    except HTTPException as e:
                        faits[da_id] = {"ok": False, "error": _erreur(e)}
                        continue
                    if bcs_actifs(db, da_id):
                        exe(db, "UPDATE demandes_achat SET statut='ORDERED' WHERE id=%s", (da_id,))
                        faits[da_id] = {"ok": True, "message": "Déjà commandé"}
                        continue
                    das.append(da)
                if das:
                    result = _group_order(db, das, fournisseur_id) if len(das) > 1 else _make_bc_br(db, das[0]["id"])
                    if not result:
                        raise ValueError("Échec création BC/BR")
                    for da in das:
                        log_activity(db, "APPROVED", "DA", da["id"], da["numero"], user.get("id"), qui,
                                     changes_summary=f"DA {da['numero']} approuvée en masse — {result['bc_numero']}")
                        faits[da["id"]] = {"ok": True, **result}
        except Exception as e:
            faits = {i: faits[i] if i in faits and not faits[i]["ok"] else {"ok": False, "error": _erreur(e)} for i in membres}
        results.update(faits)

    out = [{"id": i, **results[i]} for i in ids]
    return {"message": f"{sum(r['ok'] for r in out)}/{len(ids)} DAs approuvées", "results": out}


@router.put("/{da_id}/cancel", dependencies=[Depends(require_roles_decorator(DA_EDIT_ROLES))])
@log_delete(entity_type="DA")
@atomic
def cancel_da(
        da_id: int,
        data: CancelRequest,
        user=Depends(get_current_user),
        db=Depends(get_db),
        request: Request = None
):
    """
    ISO 9001 — Cancel a DA with mandatory reason.
    CASCADE: Canceling DA also cancels linked BC and BR automatically.
    RECEIVED DAs cannot be cancelled (goods already received).
    
    Cascade Rules:
      1. DA CANCELLED → its BCs and their waiting BRs → ANNULE
      2. Refused once goods of a linked BC are in stock, or when the BC also answers other requests
    """
    da = _lock_da(db, da_id)
    if not da:
        raise HTTPException(404, "DA introuvable")
    if da["statut"] in ANNULES:
        raise HTTPException(400, "DA déjà annulée")
    if da["statut"] == "RECEIVED":
        raise HTTPException(400,
                            "Une DA déjà reçue ne peut pas être annulée. "
                            "Effectuer un ajustement de stock si nécessaire.")

    user_id = user.get("id")
    user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip()

    bcs = []
    for lien in bcs_actifs(db, da_id):
        bc = lock_bc(db, lien["id"])
        if bc["statut"] in ANNULES:
            continue
        brs = q(db, "SELECT id, numero AS br_numero, statut, posted_to_stock FROM bons_reception WHERE bc_id=%s ORDER BY id",
                (bc["id"],)) or []
        recus = [br["br_numero"] for br in brs if est_en_stock(br)]
        if recus:
            raise HTTPException(409, f"Des marchandises de cette demande sont déjà en stock ({', '.join(recus)}) : "
                                     "annulez la réception encore en attente pour clôturer le reste")
        if lien["partage"]:
            raise HTTPException(409, f"Le BC {bc['numero']} commande aussi d'autres besoins : annulez ce BC d'abord")
        bcs.append((bc, [br for br in brs if br["statut"] not in ANNULES]))

    numero = cancel_keeping_notes(db, "demandes_achat", da_id, data.reason)
    exe(db, "UPDATE demandes_achat SET cancel_reason=%s, cancelled_by=%s, cancelled_at=NOW() WHERE id=%s",
        (data.reason[:500], user_id, da_id))

    warnings = []
    for bc, brs in bcs:
        exe(db, """
            UPDATE bons_commande
            SET statut='ANNULE', cancel_reason=%s, cancelled_by=%s, cancelled_at=NOW()
            WHERE id=%s
        """, (f"DA {numero} annulée — {data.reason}"[:500], user_id, bc["id"]))
        log_activity(db, "CANCEL", "BC", bc["id"], bc["numero"],
                     user_id, user_nom,
                     reason=f"DA {numero} annulée",
                     changes_summary=f"BC {bc['numero']} annulé — DA {numero} annulée")
        if bc["statut"] == "ENVOYE":
            warnings.append(
                f"⚠ BC {bc['numero']} ({bc['fournisseur']}) était déjà envoyé "
                f"au fournisseur — contacter le fournisseur pour annuler"
            )
        for br in brs:
            exe(db, "UPDATE bons_reception SET statut='ANNULE' WHERE id=%s", (br["id"],))
            log_activity(db, "CANCEL", "BR", br["id"], br["br_numero"],
                         user_id, user_nom,
                         reason=f"BC {bc['numero']} annulé",
                         changes_summary=f"BR {br['br_numero']} annulé — DA {numero} annulée")

    msg = f"DA {numero} annulée"
    if warnings:
        msg += f" · {len(warnings)} avertissement(s)"

    return {"message": msg, "numero": numero, "warnings": warnings}
