"""
SOFEM MES — Créances clients (Accounts Receivable)

Reads the factures (sales invoices) register and reports, per client:
outstanding balance and an aging breakdown by due date (date_echeance).
Payments attached to invoices (cheques / lettres, see tresorerie) have already
reduced montant_paye, so the remaining balance is montant_ttc - montant_paye.
"""
import logging
from datetime import datetime
from typing import Optional

from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize, log_activity
from auth import require_roles_decorator, get_current_user
from routes.encaissements import PENDING_SQL, PENDING_NUMEROS_SQL
from routes.settings import get_all_settings
from utils.email_utils import enqueue_email

logger = logging.getLogger("sofem-creances")
router = APIRouter(prefix="/api/creances", tags=["creances"])

FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]


def _serialize_list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    if isinstance(rows, dict):
        return [rows]
    return rows if isinstance(rows, list) else []


# Outstanding amount expression (reused across queries)
_RESTE = "(f.montant_ttc - f.montant_paye)"


@router.get("/summary", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def creances_summary(db=Depends(get_db)):
    """Per-client outstanding balance with aging buckets, plus grand totals."""
    rows = _serialize_list(q(db, f"""
        SELECT
            c.id  AS client_id,
            COALESCE(c.nom, f.client_nom, 'Inconnu') AS client_nom,
            COUNT(*)                          AS nb_factures,
            COALESCE(SUM(f.montant_ttc), 0)   AS total_facture,
            COALESCE(SUM(f.montant_paye), 0)  AS total_paye,
            COALESCE(SUM({_RESTE}), 0)        AS total_du,
            COALESCE(SUM(CASE WHEN f.date_echeance IS NULL OR f.date_echeance >= CURRENT_DATE
                              THEN {_RESTE} ELSE 0 END), 0)                                   AS non_echu,
            COALESCE(SUM(CASE WHEN (CURRENT_DATE - f.date_echeance) BETWEEN 1 AND 30
                              THEN {_RESTE} ELSE 0 END), 0)                                   AS j_1_30,
            COALESCE(SUM(CASE WHEN (CURRENT_DATE - f.date_echeance) BETWEEN 31 AND 60
                              THEN {_RESTE} ELSE 0 END), 0)                                   AS j_31_60,
            COALESCE(SUM(CASE WHEN (CURRENT_DATE - f.date_echeance) BETWEEN 61 AND 90
                              THEN {_RESTE} ELSE 0 END), 0)                                   AS j_61_90,
            COALESCE(SUM(CASE WHEN (CURRENT_DATE - f.date_echeance) > 90
                              THEN {_RESTE} ELSE 0 END), 0)                                   AS j_90_plus
        FROM factures f
        LEFT JOIN clients c ON c.id = f.client_id
        WHERE f.statut NOT IN ('ANNULEE','BROUILLON') AND {_RESTE} > 0.001
        GROUP BY c.id, COALESCE(c.nom, f.client_nom, 'Inconnu')
        ORDER BY total_du DESC
    """))

    def _f(v):
        try:
            return float(v or 0)
        except Exception:
            return 0.0

    # Dunning level per client from the worst non-empty overdue bucket, plus the
    # last reminder already sent (so staff know where each client stands).
    last_relances = {}
    for r in _serialize_list(q(db, """
        SELECT DISTINCT ON (client_id) client_id, niveau, date_relance
        FROM relances ORDER BY client_id, date_relance DESC, id DESC
    """)):
        last_relances[r["client_id"]] = r
    promises = {r["client_id"]: r for r in _serialize_list(q(db, """
        SELECT DISTINCT ON (client_id) client_id, date_promesse, note
        FROM promesses_paiement ORDER BY client_id, id DESC
    """))}
    for r in rows:
        if _f(r.get("j_90_plus")) > 0.001:   r["niveau_relance"] = 4
        elif _f(r.get("j_61_90")) > 0.001:   r["niveau_relance"] = 3
        elif _f(r.get("j_31_60")) > 0.001:   r["niveau_relance"] = 2
        elif _f(r.get("j_1_30")) > 0.001:    r["niveau_relance"] = 1
        else:                                r["niveau_relance"] = 0
        lr = last_relances.get(r.get("client_id"))
        r["derniere_relance_niveau"] = lr["niveau"] if lr else None
        r["derniere_relance_date"] = str(lr["date_relance"])[:10] if lr else None
        pr = promises.get(r.get("client_id"))
        r["promesse_date"] = str(pr["date_promesse"])[:10] if pr else None
        r["promesse_note"] = pr["note"] if pr else None

    totals = {
        "total_facture": round(sum(_f(r["total_facture"]) for r in rows), 3),
        "total_paye":    round(sum(_f(r["total_paye"]) for r in rows), 3),
        "total_du":      round(sum(_f(r["total_du"]) for r in rows), 3),
        "non_echu":      round(sum(_f(r["non_echu"]) for r in rows), 3),
        "j_1_30":        round(sum(_f(r["j_1_30"]) for r in rows), 3),
        "j_31_60":       round(sum(_f(r["j_31_60"]) for r in rows), 3),
        "j_61_90":       round(sum(_f(r["j_61_90"]) for r in rows), 3),
        "j_90_plus":     round(sum(_f(r["j_90_plus"]) for r in rows), 3),
        "nb_clients":    len(rows),
    }
    return {"clients": rows, "totals": totals}


@router.get("/client/{client_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def creances_client(client_id: int, db=Depends(get_db)):
    """Open invoices and received payments for one client."""
    client = q(db, "SELECT id, nom, email FROM clients WHERE id=%s", (client_id,), fetch_one=True)
    factures = _serialize_list(q(db, f"""
        SELECT f.id, f.numero, f.date_facture, f.date_echeance,
               f.montant_ttc, f.montant_paye, {_RESTE} AS reste, f.statut,
               {PENDING_SQL} AS en_attente, {PENDING_NUMEROS_SQL} AS en_attente_numeros,
               o.numero AS of_numero, cc.numero AS commande_numero,
               CASE WHEN f.date_echeance < CURRENT_DATE
                    THEN (CURRENT_DATE - f.date_echeance) ELSE 0 END AS jours_retard
        FROM factures f
        LEFT JOIN ordres_fabrication o ON o.id = f.of_id
        LEFT JOIN commandes_client cc ON cc.id = o.commande_id
        WHERE f.client_id = %s AND f.statut NOT IN ('ANNULEE','BROUILLON') AND {_RESTE} > 0.001
        ORDER BY f.date_echeance NULLS LAST, f.id
    """, (client_id,)))
    # Unified payments + legacy instruments. Mirror chèques/lettres (those with an
    # encaissement_id) are excluded — they are already shown via the encaissement,
    # so no double display. `id` + `source` let the UI edit/delete the right record.
    paiements = _serialize_list(q(db, """
        SELECT e.id, 'ENCAISSEMENT' AS source, e.methode AS type, e.numero, e.montant,
               e.date_paiement, e.statut
        FROM encaissements e WHERE e.client_id = %s AND e.statut NOT IN ('REFUSE','ANNULE')
        UNION ALL
        SELECT id, 'CHEQUE' AS source, 'CHEQUE' AS type, numero, montant, date_recu, statut
        FROM cheques WHERE client_id = %s AND encaissement_id IS NULL
        UNION ALL
        SELECT id, 'LETTRE' AS source, 'LETTRE' AS type, numero, montant, date_recu, statut
        FROM lettres_change WHERE client_id = %s AND encaissement_id IS NULL
        UNION ALL
        SELECT id, 'ESPECES' AS source, 'ESPECES' AS type, numero, montant, date_recu, 'ENCAISSE'
        FROM encaissements_especes WHERE client_id = %s
        ORDER BY date_paiement DESC
    """, (client_id, client_id, client_id, client_id)))
    relances = _serialize_list(q(db, """
        SELECT r.id, r.niveau, r.canal, r.montant_du, r.notes, r.date_relance, f.numero AS facture_numero
        FROM relances r LEFT JOIN factures f ON f.id = r.facture_id
        WHERE r.client_id = %s ORDER BY r.date_relance DESC, r.id DESC
    """, (client_id,)))
    promesses = _serialize_list(q(db, """
        SELECT id, date_promesse, montant, note, created_at FROM promesses_paiement
        WHERE client_id = %s ORDER BY id DESC LIMIT 20
    """, (client_id,)))
    # Non-cash settlements and customer credit (credit notes, withholding, write-offs, refunds)
    from routes.creances_ext import list_avoirs, list_retenues, list_abandons, list_remboursements, client_situation
    return {
        "client": serialize(client) if client else {"id": client_id, "nom": "Inconnu"},
        "factures": factures,
        "paiements": paiements,
        "relances": relances,
        "promesses": promesses,
        "avoirs": list_avoirs(client_id=client_id, facture_id=None, db=db),
        "retenues": list_retenues(statut=None, client_id=client_id, db=db),
        "abandons": list_abandons(client_id=client_id, db=db),
        "remboursements": list_remboursements(client_id=client_id, db=db),
        "situation": client_situation(client_id, db=db) if client else None,
    }


@router.get("/relances/{client_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_relances(client_id: int, db=Depends(get_db)):
    return _serialize_list(q(db, """
        SELECT r.id, r.niveau, r.canal, r.montant_du, r.notes, r.date_relance, f.numero AS facture_numero
        FROM relances r LEFT JOIN factures f ON f.id = r.facture_id
        WHERE r.client_id = %s ORDER BY r.date_relance DESC, r.id DESC
    """, (client_id,)))


@router.post("/relance", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))], status_code=201)
def create_relance(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Record a collection reminder (dunning) sent to a client."""
    client_id = data.get("client_id")
    if not client_id:
        raise HTTPException(400, "client_id requis")
    try:
        niveau = int(data.get("niveau") or 1)
    except (TypeError, ValueError):
        niveau = 1
    niveau = max(1, min(4, niveau))
    canal = (data.get("canal") or "EMAIL").upper()
    montant_du = data.get("montant_du")
    notes = data.get("notes")
    date_relance = data.get("date_relance") or datetime.now().date().isoformat()
    row = q(db, """
        INSERT INTO relances (client_id, facture_id, niveau, canal, montant_du, notes, created_by, date_relance)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *
    """, (client_id, data.get("facture_id") or None, niveau, canal, montant_du, notes,
          user.get("id"), date_relance), fetch_one=True)
    cl = q(db, "SELECT nom FROM clients WHERE id=%s", (client_id,), fetch_one=True)
    log_activity(db, action="RELANCE_CREATE", entity_type="CLIENT", entity_id=client_id,
                 entity_numero=(cl or {}).get("nom"), user_id=user.get("id"),
                 user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(), user_role=user.get("role"),
                 changes_summary=f"Relance niveau {niveau} ({canal}) — {(cl or {}).get('nom','client')}")
    return serialize(row)


class ReminderEmail(BaseModel):
    client_id: int
    niveau: int = 1
    to: str
    subject: str
    message: str
    montant_du: Optional[float] = None


@router.post("/relance/email", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))], status_code=201)
def email_relance(data: ReminderEmail, user=Depends(get_current_user), db=Depends(get_db)):
    """Send the reminder and record it: one action, so the history matches what the customer received."""
    if not data.subject.strip() or not data.message.strip():
        raise HTTPException(400, "Objet et message requis")
    if not q(db, "SELECT id FROM clients WHERE id=%s", (data.client_id,), fetch_one=True):
        raise HTTPException(404, "Client introuvable")
    company = get_all_settings(db).get("societe_nom") or "SOFEM"
    try:
        enqueue_email(db, to=data.to, subject=data.subject.strip(), body=data.message, from_name=company,
                      user_id=user.get("id"))
    except ValueError as e:
        raise HTTPException(400, str(e))
    return create_relance({"client_id": data.client_id, "niveau": data.niveau, "canal": "EMAIL",
                           "montant_du": data.montant_du, "notes": f"E-mail à {data.to.strip()} — {data.subject.strip()}"},
                          user=user, db=db)


@router.post("/promesse", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))], status_code=201)
def create_promesse(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Record "the customer promised to pay on <date>" (latest promise shown in the receivables list)."""
    client_id = data.get("client_id")
    if not client_id:
        raise HTTPException(400, "client_id requis")
    try:
        day = datetime.strptime(str(data.get("date_promesse") or "")[:10], "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(400, "Date de promesse invalide (AAAA-MM-JJ)")
    montant = data.get("montant")
    if montant in ("", None):
        montant = None
    else:
        try:
            montant = float(montant)
        except (TypeError, ValueError):
            raise HTTPException(400, "Montant invalide")
        if montant < 0:
            raise HTTPException(400, "Montant invalide")
    note = (data.get("note") or "").strip()[:500] or None
    cl = q(db, "SELECT nom FROM clients WHERE id=%s", (client_id,), fetch_one=True)
    if not cl:
        raise HTTPException(404, "Client introuvable")
    row = q(db, """
        INSERT INTO promesses_paiement (client_id, date_promesse, montant, note, created_by)
        VALUES (%s,%s,%s,%s,%s) RETURNING id, client_id, date_promesse, montant, note
    """, (client_id, day, montant, note, user.get("id")), fetch_one=True)
    log_activity(db, action="PROMESSE_CREATE", entity_type="CLIENT", entity_id=client_id,
                 entity_numero=cl.get("nom"), user_id=user.get("id"),
                 user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(), user_role=user.get("role"),
                 changes_summary=f"Promesse de paiement le {day.isoformat()} — {cl.get('nom')}")
    return serialize(row)
