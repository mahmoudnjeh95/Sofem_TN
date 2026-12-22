"""SOFEM — Finance › Paramètres financiers (spec P0.8, Appendix C).

Every rate, amount, scale, threshold, due date and payroll account that can change by law or by a
company decision is a parameter of ``parametres_financiers_catalogue`` with its dated values in
``parametres_financiers``. A value is never overwritten: a change is a new row with its effective
date; an undated parameter's edit cancels the previous row and inserts a new one.

    GET  /api/parametres-financiers?date=AAAA-MM-JJ        catalogue + value in force that day + next value
    GET  /api/parametres-financiers/valeurs?date=…         raw values in force (typed JSON)
    GET  /api/parametres-financiers/paie?periode=…&date_paiement=…   the parameter set of a slip
    GET  /api/parametres-financiers/{cle}/historique       every row, cancelled ones included
    POST /api/parametres-financiers                        add a value (ADMIN / FINANCE)
    POST /api/parametres-financiers/valeur/{id}/annuler    cancel a value not in force yet
    POST /api/parametres-financiers/{cle}/confirmer        clear the "À CONFIRMER" flag

Locks (rule 4, scoped by sub-section — review R0.6): a payroll value dated in a declared month/quarter, or
in (or before) a period used by a validated/paid slip, a fiscal value dated in a declared month, an
account dated in a closed period can neither be added nor cancelled — only superseded by a later-dated
value (409). Due dates and alert delays are informative and never locked. VAT, FODEC, stamp duty and
withholding rates refuse a future date until sales/purchases read dated values (Q-DEV-3).
"""
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from auth import get_current_user, require_roles_decorator
from database import get_db, log_activity, q, serialize
from payroll import catalogue as cat
from payroll.params import (ParamStore, blocking_declaration, last_declared_day, params_at, planned_payment_date,
                            slip_params, to_json, validate_value)
from routes.ventes_stock import _rows, _user_nom, tx
from safe import swallow_audit

router = APIRouter(prefix="/api/parametres-financiers", tags=["parametres-financiers"])
READ = list(cat.READ_ROLES)
WRITE = sorted({r for roles in cat.EDIT_ROLES.values() for r in roles})
ORIGINE = date.fromisoformat(cat.ORIGINE)


def can_edit(user: dict, p: cat.P) -> bool:
    return (not p.systeme) and (user or {}).get("role") in cat.EDIT_ROLES.get(p.edit, ())


def _entry(cle: str) -> cat.P:
    p = cat.BY_KEY.get(cle)
    if not p:
        raise HTTPException(404, f"Paramètre inconnu : {cle}")
    return p


def _audit(db, user, request, action, cle, summary, old=None, new=None):
    try:
        log_activity(db, action=action, entity_type="PARAMETRE_FINANCIER", entity_numero=cle, user_id=user.get("id"),
                     user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None,
                     old_value=old, new_value=new, changes_summary=summary[:500])
    except Exception:
        swallow_audit()


def _all_rows(db, cle=None):
    sql = """SELECT p.id, p.cle, p.date_effet, p.valeur, p.source, p.commentaire, p.a_confirmer, p.annule,
                    p.created_at, p.annule_at,
                    NULLIF(trim(COALESCE(u.prenom,'') || ' ' || COALESCE(u.nom,'')), '') AS created_by_nom
             FROM parametres_financiers p LEFT JOIN users u ON u.id = p.created_by"""
    if cle:
        return serialize(_rows(q(db, sql + " WHERE p.cle=%s ORDER BY p.date_effet DESC, p.id DESC", (cle,))))
    return serialize(_rows(q(db, sql + " ORDER BY p.cle, p.date_effet")))


def _catalogue_flags(db) -> dict:
    return {r["cle"]: bool(r["a_confirmer"])
            for r in q(db, "SELECT cle, a_confirmer FROM parametres_financiers_catalogue")}


@router.get("", dependencies=[Depends(require_roles_decorator(READ))])
def liste(date_ref: Optional[date] = Query(None, alias="date"), user=Depends(get_current_user), db=Depends(get_db)):
    """The catalogue by sub-section, with the value in force on ``date`` (default today) and the next one."""
    d = date_ref or date.today()
    rows = [r for r in _all_rows(db) if not r["annule"]]
    flags = _catalogue_flags(db)
    by_key: dict[str, list] = {}
    for r in rows:
        by_key.setdefault(r["cle"], []).append(r)
    out = []
    for p in cat.CATALOGUE:
        hist = by_key.get(p.cle, [])
        cur = max((r for r in hist if str(r["date_effet"])[:10] <= str(d)), key=lambda r: str(r["date_effet"]), default=None)
        nxt = min((r for r in hist if str(r["date_effet"])[:10] > str(d)), key=lambda r: str(r["date_effet"]), default=None)
        out.append({
            "cle": p.cle, "libelle": p.libelle, "sous_section": p.ss, "unite": p.unite, "type": p.type,
            "valeurs_enum": list(p.enum or ()), "min": p.min, "max": p.max, "source_legale": p.source or None,
            "aide": p.aide or None, "date_effet_requise": p.dated, "systeme": p.systeme, "roles_edition": p.edit,
            "editable": can_edit(user, p), "defaut": cat.default_text(p),
            "valeur": cur["valeur"] if cur else cat.default_text(p),
            "date_effet": (str(cur["date_effet"])[:10] if cur and p.dated else None),
            "source": cur["source"] if cur else None,
            "par_defaut": cur is None,
            "a_confirmer": bool(flags.get(p.cle, p.ac) or (cur and cur["a_confirmer"])),
            "prochaine": ({"date_effet": str(nxt["date_effet"])[:10], "valeur": nxt["valeur"],
                           "a_confirmer": bool(nxt["a_confirmer"])} if nxt and p.dated else None),
        })
    last = last_declared_day(db)
    return {"date": str(d), "sous_sections": [{"id": k, "libelle": v} for k, v in cat.SOUS_SECTIONS.items()],
            "parametres": out, "a_confirmer": [x["cle"] for x in out if x["a_confirmer"]],
            "dernier_jour_declare": str(last) if last else None, "peut_modifier": user.get("role") in WRITE}


@router.get("/valeurs", dependencies=[Depends(require_roles_decorator(READ))])
def valeurs(date_ref: Optional[date] = Query(None, alias="date"), db=Depends(get_db)):
    d = date_ref or date.today()
    return {"date": str(d), "valeurs": to_json(params_at(db, d))}


@router.get("/paie", dependencies=[Depends(require_roles_decorator(READ))])
def parametres_paie(periode: str = Query(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$"), date_paiement: Optional[date] = None,
                    db=Depends(get_db)):
    """The parameters a slip of ``periode`` paid on ``date_paiement`` (default: planned date) is computed with —
    the live preview of the payroll screen (payrollMath.ts) uses exactly these."""
    st = ParamStore.load(db)
    dp = date_paiement or planned_payment_date(periode, st.get("paie_jour_paiement", date.today()))
    return {"periode": periode, "date_paiement": str(dp), "parametres": to_json(slip_params(st, periode, dp))}


# ── Banks (user decision 2): the list behind the bank drop-downs ─────────────────────────────

class BanqueIn(BaseModel):
    code: str
    nom: str
    bic: Optional[str] = None
    code_rib: Optional[str] = None
    format_virement: Optional[str] = None
    actif: bool = True
    a_confirmer: bool = False


def _banque_vals(data: BanqueIn) -> tuple:
    import re
    from payroll.bank_formats import FORMATS
    code = (data.code or "").strip().upper()
    nom = (data.nom or "").strip()
    if not re.fullmatch(r"[A-Z0-9_-]{2,20}", code):
        raise HTTPException(400, "Code : 2 à 20 lettres ou chiffres")
    if not nom:
        raise HTTPException(400, "Nom obligatoire")
    bic = (data.bic or "").strip().upper() or None
    if bic and not re.fullmatch(r"[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?", bic):
        raise HTTPException(400, "BIC : 8 ou 11 caractères (ex. BIATTNTT)")
    code_rib = (data.code_rib or "").strip() or None
    if code_rib and not re.fullmatch(r"\d{2}", code_rib):
        raise HTTPException(400, "Code banque du RIB : 2 chiffres")
    fmt = (data.format_virement or "GENERIC_CSV").strip().upper()
    if fmt not in FORMATS:
        raise HTTPException(400, "Format de fichier de virement inconnu : " + ", ".join(FORMATS))
    return code, nom[:160], bic, code_rib, fmt, bool(data.actif), bool(data.a_confirmer)


@router.get("/banques", dependencies=[Depends(require_roles_decorator(READ))])
def list_banques(db=Depends(get_db)):
    from payroll.bank_formats import FORMATS
    return {"banques": serialize(_rows(q(db, "SELECT * FROM banques ORDER BY actif DESC, nom"))),
            "formats": [{"code": f.code, "libelle": f.label} for f in FORMATS.values()]}


@router.post("/banques", status_code=201, dependencies=[Depends(require_roles_decorator(WRITE))])
def add_banque(data: BanqueIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    v = _banque_vals(data)
    with tx(db) as cur:
        cur.execute("SELECT 1 FROM banques WHERE code=%s", (v[0],))
        if cur.fetchone():
            raise HTTPException(409, f"Code {v[0]} déjà utilisé")
        cur.execute("""INSERT INTO banques (code, nom, bic, code_rib, format_virement, actif, a_confirmer)
                       VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id""", v)
        bid = cur.fetchone()["id"]
    _audit(db, user, request, "BANQUE_AJOUTEE", v[0], f"Banque {v[0]} — {v[1]} ajoutée (code RIB {v[3] or '—'})")
    return {"ok": True, "id": bid}


@router.put("/banques/{bid}", dependencies=[Depends(require_roles_decorator(WRITE))])
def edit_banque(bid: int, data: BanqueIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    v = _banque_vals(data)
    with tx(db) as cur:
        cur.execute("SELECT * FROM banques WHERE id=%s FOR UPDATE", (bid,))
        old = cur.fetchone()
        if not old:
            raise HTTPException(404, "Banque introuvable")
        cur.execute("SELECT 1 FROM banques WHERE code=%s AND id<>%s", (v[0], bid))
        if cur.fetchone():
            raise HTTPException(409, f"Code {v[0]} déjà utilisé")
        cur.execute("""UPDATE banques SET code=%s, nom=%s, bic=%s, code_rib=%s, format_virement=%s, actif=%s, a_confirmer=%s
                       WHERE id=%s""", v + (bid,))
    _audit(db, user, request, "BANQUE_MODIFIEE", v[0], f"Banque {v[0]} — {v[1]} modifiée",
           old={k: old[k] for k in ("code", "nom", "bic", "code_rib", "format_virement", "actif", "a_confirmer")},
           new=dict(zip(("code", "nom", "bic", "code_rib", "format_virement", "actif", "a_confirmer"), v)))
    return {"ok": True}


@router.get("/{cle}/historique", dependencies=[Depends(require_roles_decorator(READ))])
def historique(cle: str, db=Depends(get_db)):
    p = _entry(cle)
    return {"cle": cle, "libelle": p.libelle, "date_effet_requise": p.dated, "lignes": _all_rows(db, cle)}


class ValeurIn(BaseModel):
    cle: str
    valeur: object
    date_effet: Optional[date] = None
    source: Optional[str] = None
    commentaire: Optional[str] = None


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(WRITE))])
def ajouter(data: ValeurIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    p = _entry((data.cle or "").strip())
    if p.systeme:
        raise HTTPException(403, "Paramètre système : non modifiable")
    if not can_edit(user, p):
        raise HTTPException(403, "Vous ne pouvez pas modifier ce paramètre")
    valeur = validate_value(p.cle, data.valeur, db)
    source = (data.source or "").strip()[:500] or None
    commentaire = (data.commentaire or "").strip()[:1000] or None
    if p.dated:
        if not data.date_effet:
            raise HTTPException(400, "Date d'effet obligatoire")
        if not (2000 <= data.date_effet.year <= 2100):
            raise HTTPException(400, "Date d'effet invalide")
        if p.source and not source:
            raise HTTPException(400, "Source obligatoire (texte légal, note de la CNSS…) pour ce paramètre")
        if p.cle in cat.NO_FUTURE_KEYS and data.date_effet > date.today():
            raise HTTPException(409, "Valeur datée non encore gérée par les ventes/achats : saisissez-la le jour de son "
                                     "entrée en vigueur")
        bloc = blocking_declaration(db, data.date_effet, p.cle)
        if bloc:
            raise HTTPException(409, f"Date d'effet refusée : {bloc}. Une valeur déjà utilisée n'est jamais modifiée : "
                                     "saisissez une date d'effet postérieure")
        d = data.date_effet
    else:
        d = ORIGINE
    with tx(db) as cur:
        cur.execute("SELECT id, valeur FROM parametres_financiers WHERE cle=%s AND date_effet=%s AND NOT annule FOR UPDATE",
                    (p.cle, d))
        old = cur.fetchone()
        if old and p.dated:
            raise HTTPException(409, "Une valeur existe déjà à cette date : annulez-la d'abord (si elle n'est pas encore en "
                                     "vigueur) ou choisissez une autre date d'effet")
        if old:
            cur.execute("UPDATE parametres_financiers SET annule=TRUE, annule_by=%s, annule_at=NOW() WHERE id=%s",
                        (user.get("id"), old["id"]))
        cur.execute("""INSERT INTO parametres_financiers (cle, date_effet, valeur, source, commentaire, a_confirmer, created_by)
                       VALUES (%s,%s,%s,%s,%s,FALSE,%s) RETURNING id""",
                    (p.cle, d, valeur, source, commentaire, user.get("id")))
        new_id = cur.fetchone()["id"]
    _audit(db, user, request, "PARAMETRE_AJOUTE", p.cle,
           f"{p.libelle} : {(old or {}).get('valeur', '—')} → {valeur}"
           + (f" à partir du {d:%d/%m/%Y}" if p.dated else "") + (f" ({source})" if source else ""),
           old={"valeur": old["valeur"]} if old else None, new={"valeur": valeur, "date_effet": str(d), "source": source})
    return {"ok": True, "id": new_id, "cle": p.cle, "date_effet": str(d), "valeur": valeur}


@router.post("/valeur/{vid}/annuler", dependencies=[Depends(require_roles_decorator(WRITE))])
def annuler(vid: int, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    r = q(db, "SELECT * FROM parametres_financiers WHERE id=%s", (vid,), fetch_one=True)
    if not r or r["annule"]:
        raise HTTPException(404, "Valeur introuvable")
    p = _entry(r["cle"])
    if not can_edit(user, p):
        raise HTTPException(403, "Vous ne pouvez pas modifier ce paramètre")
    de = r["date_effet"] if isinstance(r["date_effet"], date) else date.fromisoformat(str(r["date_effet"])[:10])
    if not p.dated or de <= date.today():
        raise HTTPException(409, "Seule une valeur pas encore en vigueur s'annule : saisissez une nouvelle valeur datée")
    bloc = blocking_declaration(db, de, p.cle)
    if bloc:
        raise HTTPException(409, f"Annulation refusée : {bloc}")
    with tx(db) as cur:
        cur.execute("UPDATE parametres_financiers SET annule=TRUE, annule_by=%s, annule_at=NOW() WHERE id=%s AND NOT annule",
                    (user.get("id"), vid))
    _audit(db, user, request, "PARAMETRE_ANNULE", p.cle, f"{p.libelle} : valeur {r['valeur']} prévue le {de:%d/%m/%Y} annulée",
           old={"valeur": r["valeur"], "date_effet": str(de)})
    return {"ok": True}


@router.post("/{cle}/confirmer", dependencies=[Depends(require_roles_decorator(WRITE))])
def confirmer(cle: str, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """The accountant checked the value in force: the "À CONFIRMER" flag is cleared (catalogue + values in force)."""
    p = _entry(cle)
    if not can_edit(user, p):
        raise HTTPException(403, "Vous ne pouvez pas modifier ce paramètre")
    with tx(db) as cur:
        cur.execute("UPDATE parametres_financiers_catalogue SET a_confirmer=FALSE WHERE cle=%s", (cle,))
        cur.execute("UPDATE parametres_financiers SET a_confirmer=FALSE WHERE cle=%s AND NOT annule AND date_effet <= CURRENT_DATE",
                    (cle,))
    _audit(db, user, request, "PARAMETRE_CONFIRME", cle, f"{p.libelle} : valeur confirmée")
    return {"ok": True}
