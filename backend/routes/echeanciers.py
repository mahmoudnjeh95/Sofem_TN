"""
Échéanciers — client payment-installment plans (per client, mixed instruments).

A plan splits a client's outstanding balance into scheduled lines, each with its
own due date and instrument (TRAITE / CHEQUE / VIREMENT / ESPECES — mixable in one
plan). Lines start as PLANIFIE and do NOT touch the invoices' paid amount. When a
line is "encaissé" it materialises into a real `encaissement` allocated FIFO across
the plan's covered invoices — reusing the existing AR engine (encaissements +
encaissement_affectations + _recompute_facture_paid), so tracking is identical to
any other payment. The plan is purely a planning + preview/confirm layer on top.

Flow: POST /preview (draft, no save) → user edits dates/amounts/refs → POST ""
(confirm/save) → later POST /{id}/lignes/{lid}/encaisser per line as paid.
"""
import calendar
import logging
from datetime import datetime, date

from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize, log_activity
from auth import require_roles_decorator, get_current_user
from routes.tresorerie import _recompute_facture_paid
from routes.encaissements import _mirror_to_tresorerie, _next_enc_numero

logger = logging.getLogger("sofem-echeanciers")
router = APIRouter(prefix="/api/echeanciers", tags=["echeanciers"])

FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
INSTRUMENTS = {"TRAITE", "CHEQUE", "VIREMENT", "ESPECES"}
NEED_REF = {"TRAITE", "CHEQUE"}  # bank instruments need their printed number
EPS = 0.001


def _list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    if isinstance(rows, dict):
        return [rows]
    return rows if isinstance(rows, list) else []


def _money(v):
    try:
        return round(float(v or 0), 3)
    except (TypeError, ValueError):
        return 0.0


def _add_months(d: date, n: int) -> date:
    """Add n months, clamping the day to the target month's last day."""
    m = d.month - 1 + n
    y = d.year + m // 12
    m = m % 12 + 1
    day = min(d.day, calendar.monthrange(y, m)[1])
    return date(y, m, day)


def _parse_date(s):
    if isinstance(s, (date, datetime)):
        return s if isinstance(s, date) and not isinstance(s, datetime) else s.date()
    try:
        return datetime.strptime(str(s)[:10], "%Y-%m-%d").date()
    except (TypeError, ValueError):
        raise HTTPException(400, f"Date invalide: {s}")


def _generate(params: dict):
    """Build draft schedule lines from generation parameters. Pure (no DB).

    Modes: 'NB' = split into nb_echeances equal parts (last absorbs rounding);
           'MONTANT' = fixed montant_echeance per line until exhausted (last = reste).
    An optional acompte becomes the first line at premiere_echeance; the regular
    schedule then starts one period later. nb_echeances counts lines AFTER acompte.
    """
    total = _money(params.get("montant_total"))
    if total <= 0:
        raise HTTPException(400, "Montant total invalide")
    acompte = _money(params.get("acompte"))
    if acompte < 0 or acompte - total > EPS:
        raise HTTPException(400, "Acompte invalide")
    periode = int(params.get("periode_mois") or 1)
    if periode < 1:
        periode = 1
    instrument = (params.get("instrument_defaut") or "TRAITE").upper()
    if instrument not in INSTRUMENTS:
        raise HTTPException(400, f"Instrument invalide: {instrument}")
    cur = _parse_date(params.get("premiere_echeance"))

    lines, rang = [], 1

    def add(d, amt):
        nonlocal rang
        lines.append({
            "rang": rang, "date_echeance": d.isoformat(), "montant": round(amt, 3),
            "instrument": instrument, "reference": "", "banque": params.get("banque") or "",
            "statut": "PLANIFIE", "notes": "",
        })
        rang += 1

    if acompte > EPS:
        add(cur, acompte)
        cur = _add_months(cur, periode)
        base = round(total - acompte, 3)
    else:
        base = total

    mode = (params.get("mode") or "NB").upper()
    if base > EPS:
        if mode == "NB":
            n = int(params.get("nb_echeances") or 0)
            if n < 1:
                raise HTTPException(400, "Nombre d'échéances invalide")
            per = round(base / n, 3)
            for i in range(n):
                amt = per if i < n - 1 else round(base - per * (n - 1), 3)
                add(cur, amt)
                cur = _add_months(cur, periode)
        elif mode == "MONTANT":
            me = _money(params.get("montant_echeance"))
            if me <= 0:
                raise HTTPException(400, "Montant par échéance invalide")
            remaining = base
            guard = 0
            while remaining > EPS and guard < 600:
                amt = me if remaining - me > EPS else round(remaining, 3)
                add(cur, amt)
                remaining = round(remaining - amt, 3)
                cur = _add_months(cur, periode)
                guard += 1
        else:
            raise HTTPException(400, f"Mode invalide: {mode}")

    return lines


def _client_open_invoices(db, client_id, facture_ids=None):
    """Open invoices for a client, optionally restricted to a set, FIFO by due date."""
    sql = """
        SELECT f.id, f.numero, f.date_facture, f.date_echeance,
               f.montant_ttc, f.montant_paye,
               (f.montant_ttc - f.montant_paye) AS reste
        FROM factures f
        WHERE f.client_id = %s AND f.statut <> 'ANNULEE'
          AND (f.montant_ttc - f.montant_paye) > 0.001
    """
    p = [client_id]
    if facture_ids:
        sql += " AND f.id = ANY(%s)"
        p.append(list(facture_ids))
    sql += " ORDER BY f.date_echeance NULLS LAST, f.id"
    return _list(q(db, sql, tuple(p)))


def _next_numero(db):
    year = datetime.now().year
    nrow = q(db, """SELECT COALESCE(MAX(CAST(SPLIT_PART(numero,'-',3) AS INTEGER)),0)+1 AS n
                    FROM echeanciers WHERE numero LIKE %s""", (f"ECH-{year}-%",), fetch_one=True)
    return f"ECH-{year}-{int((nrow or {}).get('n') or 1):03d}"


def _plan_detail(db, plan_id):
    plan = q(db, """SELECT e.*, c.nom AS client_nom_live
                    FROM echeanciers e LEFT JOIN clients c ON c.id = e.client_id
                    WHERE e.id=%s""", (plan_id,), fetch_one=True)
    if not plan:
        raise HTTPException(404, "Échéancier introuvable")
    plan = serialize(plan)
    plan["lignes"] = _list(q(db, """
        SELECT * FROM echeancier_lignes WHERE echeancier_id=%s ORDER BY rang, id
    """, (plan_id,)))
    plan["factures"] = _list(q(db, """
        SELECT ef.facture_id, f.numero, f.montant_ttc, f.montant_paye,
               (f.montant_ttc - f.montant_paye) AS reste
        FROM echeancier_factures ef LEFT JOIN factures f ON f.id = ef.facture_id
        WHERE ef.echeancier_id=%s ORDER BY f.date_echeance NULLS LAST, f.id
    """, (plan_id,)))
    paye = sum(_money(l.get("montant")) for l in plan["lignes"] if l.get("statut") == "ENCAISSE")
    plan["montant_encaisse"] = round(paye, 3)
    plan["montant_restant"] = round(_money(plan.get("montant_total")) - paye, 3)
    return plan


def _refresh_plan_statut(db, plan_id):
    rows = _list(q(db, "SELECT statut FROM echeancier_lignes WHERE echeancier_id=%s", (plan_id,)))
    cur = q(db, "SELECT statut FROM echeanciers WHERE id=%s", (plan_id,), fetch_one=True)
    if not cur or cur.get("statut") == "ANNULE":
        return
    active = [r for r in rows if r.get("statut") != "ANNULE"]
    soldé = bool(active) and all(r.get("statut") == "ENCAISSE" for r in active)
    exe(db, "UPDATE echeanciers SET statut=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s",
        ("SOLDE" if soldé else "EN_COURS", plan_id))


# ── Endpoints ──────────────────────────────────────────────────────────

@router.get("/open-invoices", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def open_invoices(client_id: int, db=Depends(get_db)):
    """Open invoices for a client — feeds the plan scope + default total."""
    rows = _client_open_invoices(db, client_id)
    total = round(sum(_money(r.get("reste")) for r in rows), 3)
    return {"factures": rows, "total_du": total}


@router.post("/preview", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def preview(data: dict, db=Depends(get_db)):
    """Generate a draft schedule (no persistence) for the confirm screen."""
    lignes = _generate(data)
    somme = round(sum(_money(l["montant"]) for l in lignes), 3)
    total = _money(data.get("montant_total"))
    return {
        "lignes": lignes,
        "montant_total": total,
        "somme_lignes": somme,
        "ecart": round(somme - total, 3),
        "equilibre": abs(somme - total) <= EPS,
    }


@router.post("", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))], status_code=201)
def create_plan(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Confirm a plan: persist the (possibly edited) lines + covered invoices.

    The lines array is the source of truth — totals are validated against it, not
    re-generated, so user edits in the preview are honoured exactly.
    """
    client_id = data.get("client_id")
    if not client_id:
        raise HTTPException(400, "Client requis")
    lignes = data.get("lignes") or []
    if not lignes:
        raise HTTPException(400, "Aucune échéance à enregistrer")

    total = _money(data.get("montant_total"))
    somme = round(sum(_money(l.get("montant")) for l in lignes), 3)
    if total <= 0:
        total = somme
    if abs(somme - total) > EPS:
        raise HTTPException(400, f"Le total des échéances ({somme}) ≠ montant du plan ({total})")

    # Validate each line; bank instruments must carry their reference number.
    clean = []
    for i, l in enumerate(lignes, 1):
        inst = (l.get("instrument") or "TRAITE").upper()
        if inst not in INSTRUMENTS:
            raise HTTPException(400, f"Ligne {i}: instrument invalide ({inst})")
        montant = _money(l.get("montant"))
        if montant <= 0:
            raise HTTPException(400, f"Ligne {i}: montant invalide")
        ref = (l.get("reference") or "").strip()
        if inst in NEED_REF and not ref:
            raise HTTPException(400, f"Ligne {i}: numéro {inst.lower()} requis")
        clean.append({
            "rang": l.get("rang") or i,
            "date_echeance": _parse_date(l.get("date_echeance")).isoformat(),
            "montant": montant, "instrument": inst, "reference": ref,
            "banque": (l.get("banque") or "").strip() or None,
            "notes": (l.get("notes") or "").strip() or None,
        })

    client = q(db, "SELECT nom FROM clients WHERE id=%s", (client_id,), fetch_one=True)
    numero = _next_numero(db)
    plan = q(db, """
        INSERT INTO echeanciers (numero, client_id, client_nom, montant_total, nb_echeances,
            premiere_echeance, periode_mois, acompte, statut, notes, created_by)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,'EN_COURS',%s,%s) RETURNING *
    """, (numero, client_id, (client or {}).get("nom"), total, len(clean),
          clean[0]["date_echeance"], int(data.get("periode_mois") or 1),
          _money(data.get("acompte")), data.get("notes"), user.get("id")), fetch_one=True)
    plan_id = plan["id"]

    for l in clean:
        exe(db, """INSERT INTO echeancier_lignes (echeancier_id, rang, date_echeance, montant,
                      instrument, reference, banque, statut, notes)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,'PLANIFIE',%s)""",
            (plan_id, l["rang"], l["date_echeance"], l["montant"], l["instrument"],
             l["reference"] or None, l["banque"], l["notes"]))

    # Covered invoices: explicit list, else all currently-open invoices.
    fac_ids = data.get("facture_ids")
    if not fac_ids:
        fac_ids = [r["id"] for r in _client_open_invoices(db, client_id)]
    for fid in dict.fromkeys(fac_ids):  # de-dup, keep order
        exe(db, "INSERT INTO echeancier_factures (echeancier_id, facture_id) VALUES (%s,%s)",
            (plan_id, fid))

    log_activity(db, action="ECHEANCIER_CREATE", entity_type="ECHEANCIER", entity_id=plan_id,
                 entity_numero=numero, user_id=user.get("id"),
                 user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 user_role=user.get("role"),
                 changes_summary=f"Échéancier {numero} — {len(clean)} échéance(s), {total} TND")
    return _plan_detail(db, plan_id)


@router.get("", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_plans(client_id: int = None, statut: str = None, db=Depends(get_db)):
    sql = """
        SELECT e.*, c.nom AS client_nom_live,
               COALESCE((SELECT SUM(montant) FROM echeancier_lignes
                         WHERE echeancier_id=e.id AND statut='ENCAISSE'),0) AS montant_encaisse
        FROM echeanciers e LEFT JOIN clients c ON c.id = e.client_id WHERE 1=1
    """
    p = []
    if client_id:
        sql += " AND e.client_id=%s"; p.append(client_id)
    if statut:
        sql += " AND e.statut=%s"; p.append(statut.upper())
    sql += " ORDER BY e.created_at DESC, e.id DESC"
    return _list(q(db, sql, tuple(p)))


@router.get("/{plan_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def get_plan(plan_id: int, db=Depends(get_db)):
    return _plan_detail(db, plan_id)


@router.put("/{plan_id}/lignes/{ligne_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def update_ligne(plan_id: int, ligne_id: int, data: dict, db=Depends(get_db)):
    """Edit a not-yet-cashed line (date / amount / instrument / reference / banque).

    Amount edits are allowed but the plan total must still match the sum of lines,
    so the schedule can't silently drift away from the agreed amount.
    """
    ligne = q(db, "SELECT * FROM echeancier_lignes WHERE id=%s AND echeancier_id=%s",
              (ligne_id, plan_id), fetch_one=True)
    if not ligne:
        raise HTTPException(404, "Échéance introuvable")
    if ligne.get("statut") != "PLANIFIE":
        raise HTTPException(400, "Seule une échéance planifiée (non encaissée) peut être modifiée")

    inst = (data.get("instrument") or ligne["instrument"]).upper()
    if inst not in INSTRUMENTS:
        raise HTTPException(400, f"Instrument invalide: {inst}")
    montant = _money(data.get("montant")) if data.get("montant") is not None else _money(ligne["montant"])
    if montant <= 0:
        raise HTTPException(400, "Montant invalide")
    ref = (data.get("reference") if data.get("reference") is not None else ligne.get("reference")) or ""
    ref = ref.strip()
    if inst in NEED_REF and not ref:
        raise HTTPException(400, f"Numéro {inst.lower()} requis")
    d = _parse_date(data["date_echeance"]).isoformat() if data.get("date_echeance") else ligne["date_echeance"]
    banque = (data.get("banque") if data.get("banque") is not None else ligne.get("banque")) or None

    # Re-validate the plan total against the new sum of lines.
    plan = q(db, "SELECT montant_total FROM echeanciers WHERE id=%s", (plan_id,), fetch_one=True)
    others = _money(q(db, """SELECT COALESCE(SUM(montant),0) AS s FROM echeancier_lignes
                             WHERE echeancier_id=%s AND id<>%s AND statut<>'ANNULE'""",
                      (plan_id, ligne_id), fetch_one=True).get("s"))
    if abs(round(others + montant, 3) - _money(plan.get("montant_total"))) > EPS:
        raise HTTPException(400, "La somme des échéances ne correspond plus au total du plan")

    exe(db, """UPDATE echeancier_lignes SET date_echeance=%s, montant=%s, instrument=%s,
                   reference=%s, banque=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s""",
        (d, montant, inst, ref or None, banque, ligne_id))
    return _plan_detail(db, plan_id)


@router.post("/{plan_id}/lignes/{ligne_id}/encaisser",
             dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def encaisser_ligne(plan_id: int, ligne_id: int, data: dict = None,
                    user=Depends(get_current_user), db=Depends(get_db)):
    """Mark a planned line as received → materialise into a real encaissement.

    Creates an encaissement (statut RECU, so it counts), mirrors chèque/traite into
    Trésorerie, and allocates the amount FIFO across the plan's open invoices.
    """
    data = data or {}
    plan = q(db, "SELECT * FROM echeanciers WHERE id=%s", (plan_id,), fetch_one=True)
    if not plan:
        raise HTTPException(404, "Échéancier introuvable")
    ligne = q(db, "SELECT * FROM echeancier_lignes WHERE id=%s AND echeancier_id=%s",
              (ligne_id, plan_id), fetch_one=True)
    if not ligne:
        raise HTTPException(404, "Échéance introuvable")
    if ligne.get("statut") == "ENCAISSE":
        raise HTTPException(400, "Échéance déjà encaissée")

    methode = (ligne.get("instrument") or "TRAITE").upper()
    montant = _money(ligne.get("montant"))
    reference = (ligne.get("reference") or "").strip() or None
    if methode in NEED_REF and not reference:
        raise HTTPException(400, f"Numéro {methode.lower()} requis avant encaissement")
    client_id = plan.get("client_id")
    date_paiement = (data.get("date_paiement") or datetime.now().date().isoformat())

    numero = _next_enc_numero(db)
    enc = q(db, """
        INSERT INTO encaissements (numero, methode, montant, devise, client_id, date_paiement,
            date_echeance, banque, reference, statut, notes, created_by)
        VALUES (%s,%s,%s,'TND',%s,%s,%s,%s,%s,'RECU',%s,%s) RETURNING *
    """, (numero, methode, montant, client_id, date_paiement, ligne.get("date_echeance"),
          ligne.get("banque"), reference, f"Échéancier {plan.get('numero')} — échéance {ligne.get('rang')}",
          user.get("id")), fetch_one=True)
    enc_id = enc["id"]
    _mirror_to_tresorerie(db, enc_id, methode, enc)

    # FIFO allocation across the plan's open invoices.
    fac_ids = [r["facture_id"] for r in _list(q(db,
        "SELECT facture_id FROM echeancier_factures WHERE echeancier_id=%s", (plan_id,)))]
    invoices = _client_open_invoices(db, client_id, fac_ids or None)
    remaining, touched = montant, []
    for inv in invoices:
        if remaining <= EPS:
            break
        alloc = round(min(remaining, _money(inv.get("reste"))), 3)
        if alloc <= 0:
            continue
        exe(db, """INSERT INTO encaissement_affectations (encaissement_id, facture_id, montant_affecte)
                   VALUES (%s,%s,%s)""", (enc_id, inv["id"], alloc))
        remaining = round(remaining - alloc, 3)
        touched.append(inv["id"])
    for fid in touched:
        _recompute_facture_paid(db, fid)

    exe(db, """UPDATE echeancier_lignes SET statut='ENCAISSE', encaissement_id=%s,
                   updated_at=CURRENT_TIMESTAMP WHERE id=%s""", (enc_id, ligne_id))
    _refresh_plan_statut(db, plan_id)

    log_activity(db, action="ECHEANCIER_ENCAISSER", entity_type="ECHEANCIER", entity_id=plan_id,
                 entity_numero=plan.get("numero"), user_id=user.get("id"),
                 user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 user_role=user.get("role"),
                 changes_summary=f"Échéance {ligne.get('rang')} encaissée — {methode} {montant} TND ({numero})")
    return _plan_detail(db, plan_id)


@router.delete("/{plan_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def cancel_plan(plan_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    """Cancel a plan. Already-encaissé lines keep their real payments untouched;
    only the remaining PLANIFIE lines are voided."""
    plan = q(db, "SELECT * FROM echeanciers WHERE id=%s", (plan_id,), fetch_one=True)
    if not plan:
        raise HTTPException(404, "Échéancier introuvable")
    exe(db, "UPDATE echeancier_lignes SET statut='ANNULE', updated_at=CURRENT_TIMESTAMP "
            "WHERE echeancier_id=%s AND statut='PLANIFIE'", (plan_id,))
    exe(db, "UPDATE echeanciers SET statut='ANNULE', updated_at=CURRENT_TIMESTAMP WHERE id=%s", (plan_id,))
    log_activity(db, action="ECHEANCIER_ANNULER", entity_type="ECHEANCIER", entity_id=plan_id,
                 entity_numero=plan.get("numero"), user_id=user.get("id"),
                 user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 user_role=user.get("role"), changes_summary=f"Échéancier {plan.get('numero')} annulé")
    return {"ok": True}
