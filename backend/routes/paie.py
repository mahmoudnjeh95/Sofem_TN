"""
SOFEM — Paie (employés, avances, salaires du mois, fiche de paie)

    Employés (optionally linked to an operator of the shop floor)
    Avance sur salaire (AVS-) ── paid at once (treasury) ── deducted on the next pay slip
    Salaires du mois: "Préparer le mois" makes one draft slip per active employee
        brut  = base + heures sup + primes + indemnités − absences
        CNSS salarié = brut × cnss_salarie % + brut × perte_emploi_salarie %   (two lines, each rounded)
        IRPP + CSS = annual scale on 12 × (brut − CNSS) − 10 % professional expenses −
                     family deductions (head of family only), divided by 12 (fiscal.calcul_irpp_mensuel);
                     typed by hand when the slip says so (irpp_manuel) or when the setting
                     irpp_calcul_auto is off
        net   = brut − CNSS − IRPP − CSS − autres retenues − avances
        employer: CNSS patronale + perte d'emploi, accident du travail, TFP, FOPROLOS
    BROUILLON (editable) → VALIDE → PAYE (espèces / virement / chèque, account) → treasury movement

Rates, the IRPP scale and the SMIG are effective-dated parameters (table parametres_financiers,
Finance › Paramètres financiers): social ones read on the last day of the period, tax ones on the payment date
(planned payment date while the slip is not paid). Each slip keeps the rates it was computed
with (taux_* columns and ``parametres``): a slip never changes after the fact, and a month whose
return or CNSS quarter is filed is locked (corrections by regularisation slip).
Specification: docs/payroll/ACCOUNTANT_SPEC.md.
"""
import io
import re
import logging
from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from auth import get_current_user, get_pdf_user, require_roles_decorator
from database import get_db, log_activity, q, serialize
from routes.settings import get_all_settings
from routes.creances_ext import next_numero
from routes.ventes_stock import D, EPS, r3, tx, _rows, _user_nom

logger = logging.getLogger("sofem-paie")
router = APIRouter(prefix="/api/paie", tags=["paie"])
ROLES = ["ADMIN", "MANAGER", "FINANCE"]
CHIEF = ["ADMIN", "MANAGER"]
MODES = {"ESPECES", "VIREMENT", "CHEQUE"}


def _audit(db, user, request, action, eid, numero, summary):
    try:
        log_activity(db, action=action, entity_type="PAIE", entity_id=eid, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None, changes_summary=summary)
    except Exception:
        pass


def _check(db, d, quoi):
    from routes.tresorerie_comptes import check_periode
    check_periode(db, d, quoi)


def _periode(p: str):
    try:
        y, m = (int(x) for x in p.split("-"))
        first = date(y, m, 1)
        last = (date(y + (m == 12), (m % 12) + 1, 1) - __import__("datetime").timedelta(days=1))
        return first, last
    except Exception:
        raise HTTPException(400, "Période au format AAAA-MM")


def _bool(v, default=True):
    if v is None or v == "":
        return default
    if isinstance(v, str):
        return v.strip().lower() in ("true", "1", "yes", "oui")
    return bool(v)


def _ctx(db) -> dict:
    """What every payroll computation of a request needs: the dated parameters (loaded once)
    and the company settings."""
    from payroll.params import ParamStore
    cfg = get_all_settings(db)
    st = ParamStore.load(db)
    today = date.today()
    return {"store": st, "cfg": cfg, "irpp_auto": bool(st.get("irpp_calcul_auto", today)),
            "regime_defaut": str(st.get("paie_regime_horaire_defaut", today) or "").strip().upper(),
            "jour_paiement": st.get("paie_jour_paiement", today) or 0}


def _regime_defaut(ctx, periode) -> str:
    """Company default working-time regime in force on the last day of the period (dated, review R0.7)."""
    from payroll.params import month_bounds
    return str(ctx["store"].get("paie_regime_horaire_defaut", month_bounds(periode)[1]) or "").strip().upper()


def _date_prevue(ctx, periode, value=None) -> date:
    from payroll.params import planned_payment_date
    if value:
        return value if isinstance(value, date) else date.fromisoformat(str(value)[:10])
    return planned_payment_date(periode, ctx["jour_paiement"])


def _slip_params(ctx, periode, date_fiscale) -> dict:
    from payroll.params import slip_params
    return slip_params(ctx["store"], periode, date_fiscale)


def _taux_public(ctx, periode=None) -> dict:
    """Rates of a period (social at its last day, tax at its planned payment date) for the screens."""
    from payroll.params import to_json
    per = periode or date.today().strftime("%Y-%m")
    p = _slip_params(ctx, per, _date_prevue(ctx, per))
    out = {k: float(p[k]) for k in ("cnss_salarie", "perte_emploi_salarie", "cnss_patronal", "perte_emploi_patronal",
                                    "accident_travail", "tfp", "foprolos", "css_taux", "irpp_frais_pro_taux",
                                    "irpp_frais_pro_plafond", "irpp_deduction_chef_famille", "irpp_deduction_enfant")
           if k in p}
    out["irpp_auto"] = ctx["irpp_auto"]
    out["parametres"] = to_json(p)
    out["date_paiement_prevue"] = str(_date_prevue(ctx, per))
    return out


def _check_compte(cur, mode, compte_id):
    if mode not in MODES:
        raise HTTPException(400, f"Mode de paiement: {', '.join(sorted(MODES))}")
    if compte_id:
        cur.execute("SELECT type FROM comptes_tresorerie WHERE id=%s AND actif", (compte_id,))
        c = cur.fetchone()
        if not c:
            raise HTTPException(404, "Compte introuvable")
        if (c["type"] == "CAISSE") != (mode == "ESPECES"):
            raise HTTPException(400, "Espèces ↔ caisse ; virement/chèque ↔ banque")


# ── Employees ───────────────────────────────────────────────────────

class EmployeIn(BaseModel):
    matricule: Optional[str] = None
    nom: str
    prenom: Optional[str] = None
    poste: Optional[str] = None
    operateur_id: Optional[int] = None
    cin: Optional[str] = None
    cnss: Optional[str] = None
    date_embauche: Optional[date] = None
    salaire_base: float = 0
    mode_paiement: str = "VIREMENT"
    rib: Optional[str] = None
    actif: bool = True
    chef_famille: bool = False
    nb_enfants: int = 0
    regime_horaire: Optional[str] = None     # '48' | '40' | 'PARTIEL' (None = company default)
    taux_temps_partiel: float = 100


@router.get("/employes", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_employes(db=Depends(get_db)):
    return serialize(_rows(q(db, """SELECT e.*, o.nom || ' ' || COALESCE(o.prenom,'') AS operateur_nom,
                                           COALESCE((SELECT SUM(a.montant - a.montant_deduit) FROM avances_salaire a
                                                     WHERE a.employe_id = e.id AND a.statut='VALIDE'), 0) AS avances_en_cours
                                    FROM employes e LEFT JOIN operateurs o ON o.id = e.operateur_id
                                    ORDER BY e.actif DESC, e.nom, e.prenom""")))


_EMP_FIELDS = ("matricule", "nom", "prenom", "poste", "operateur_id", "cin", "cnss", "date_embauche", "salaire_base",
               "mode_paiement", "rib", "actif", "chef_famille", "nb_enfants", "regime_horaire", "taux_temps_partiel")
_EMP_LABELS = {"salaire_base": "salaire de base", "mode_paiement": "mode de paiement", "rib": "RIB", "cin": "CIN",
               "cnss": "n° CNSS", "operateur_id": "opérateur", "date_embauche": "date d'embauche",
               "chef_famille": "chef de famille", "nb_enfants": "enfants", "regime_horaire": "régime horaire",
               "taux_temps_partiel": "taux de temps partiel"}


def _digits(v):
    return re.sub(r"[\s.\-/]", "", str(v or ""))


def _next_matricule(cur):
    """Next free EMP-NNN: one above the highest number in use (a hand-typed EMP-008 is skipped)."""
    cur.execute(r"""SELECT COALESCE(MAX(CAST(substring(matricule FROM '^EMP-(\d+)$') AS INTEGER)), 0) AS n
                    FROM employes WHERE matricule ~ '^EMP-\d+$'""")
    n = int(cur.fetchone()["n"]) + 1
    while True:
        mat = f"EMP-{n:03d}"
        cur.execute("SELECT 1 FROM employes WHERE matricule=%s", (mat,))
        if not cur.fetchone():
            return mat
        n += 1


def _save_employe(cur, data: EmployeIn, eid=None):
    """Create or update an employee. Returns (id, old row or None, warnings)."""
    mode = (data.mode_paiement or "VIREMENT").upper()
    if mode not in MODES:
        raise HTTPException(400, "Mode de paiement invalide")
    if D(data.salaire_base) < 0:
        raise HTTPException(400, "Salaire de base invalide")
    nom = (data.nom or "").strip()
    if not nom:
        raise HTTPException(400, "Nom obligatoire")
    if not 0 <= int(data.nb_enfants or 0) <= 20:
        raise HTTPException(400, "Nombre d'enfants invalide")
    regime = (data.regime_horaire or "").strip().upper() or None
    if regime and regime not in ("48", "40", "PARTIEL"):
        raise HTTPException(400, "Régime horaire : 48, 40 ou PARTIEL")
    tp = D(data.taux_temps_partiel if data.taux_temps_partiel not in (None, "") else 100)
    if not (0 < tp <= 100):
        raise HTTPException(400, "Taux de temps partiel entre 0 et 100 %")
    if regime != "PARTIEL":
        tp = Decimal(100)
    cin = _digits(data.cin) or None
    if cin and not re.fullmatch(r"\d{8}", cin):
        raise HTTPException(400, "CIN invalide : 8 chiffres attendus")
    cnss = _digits(data.cnss) or None
    if cnss and not re.fullmatch(r"\d{8,10}", cnss):
        raise HTTPException(400, "N° CNSS invalide : 8 à 10 chiffres attendus (ex. 12345678-90)")
    if cnss and len(cnss) == 10:
        cnss = f"{cnss[:8]}-{cnss[8:]}"   # number and key, as printed on the CNSS card
    rib = _digits(data.rib) or None
    if rib and not re.fullmatch(r"\d{20}", rib):
        raise HTTPException(400, "RIB invalide : 20 chiffres attendus (banque, agence, compte, clé)")
    old = None
    if eid:
        cur.execute("SELECT * FROM employes WHERE id=%s FOR UPDATE", (eid,))
        old = cur.fetchone()
        if not old:
            raise HTTPException(404, "Employé introuvable")
        # a screen that does not send the working-time fields keeps them
        if "regime_horaire" not in data.model_fields_set:
            regime = old.get("regime_horaire")
            if "taux_temps_partiel" not in data.model_fields_set:
                tp = D(old.get("taux_temps_partiel") or 100)
    if cin:
        cur.execute("SELECT matricule, nom FROM employes WHERE cin=%s AND id <> %s LIMIT 1", (cin, eid or 0))
        dup = cur.fetchone()
        if dup:
            raise HTTPException(409, f"CIN déjà utilisé par {dup['matricule']} ({dup['nom']})")
    if data.operateur_id:
        cur.execute("SELECT matricule, nom FROM employes WHERE operateur_id=%s AND id <> %s LIMIT 1", (data.operateur_id, eid or 0))
        dup = cur.fetchone()
        if dup:
            raise HTTPException(409, f"Cet opérateur est déjà relié à l'employé {dup['matricule']} ({dup['nom']})")
    mat = (data.matricule or "").strip().upper()
    if not mat:
        # an update without a matricule keeps the current one; a new employee gets the next free one
        mat = old["matricule"] if old else _next_matricule(cur)
    else:
        cur.execute("SELECT 1 FROM employes WHERE upper(matricule)=%s AND id <> %s", (mat, eid or 0))
        if cur.fetchone():
            raise HTTPException(409, f"Matricule {mat} déjà utilisé")
    vals = (mat, nom, data.prenom, data.poste, data.operateur_id, cin, cnss, data.date_embauche,
            r3(D(data.salaire_base)), mode, rib, data.actif, bool(data.chef_famille), int(data.nb_enfants or 0), regime, tp)
    if eid:
        cur.execute("""UPDATE employes SET matricule=%s, nom=%s, prenom=%s, poste=%s, operateur_id=%s, cin=%s, cnss=%s,
                           date_embauche=%s, salaire_base=%s, mode_paiement=%s, rib=%s, actif=%s, chef_famille=%s, nb_enfants=%s,
                           regime_horaire=%s, taux_temps_partiel=%s
                       WHERE id=%s RETURNING id""",
                    vals + (eid,))
    else:
        cur.execute("""INSERT INTO employes (matricule, nom, prenom, poste, operateur_id, cin, cnss, date_embauche, salaire_base,
                           mode_paiement, rib, actif, chef_famille, nb_enfants, regime_horaire, taux_temps_partiel)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""", vals)
    r = cur.fetchone()
    if not r:
        raise HTTPException(404, "Employé introuvable")
    warnings = _employe_warnings(cur, data.actif, data.salaire_base, regime, tp, bool(data.chef_famille),
                                 int(data.nb_enfants or 0), date.today())
    return r["id"], old, dict(zip(_EMP_FIELDS, vals)), warnings


def _employe_warnings(cur, actif, base, regime, taux_tp, chef, nb_enfants, jour) -> list:
    """SMIG check by working-time regime (P0.7) and the head-of-family rule (P0.3)."""
    from payroll.engine import regime_of, smig_alertes
    from payroll.params import ParamStore, params_at
    out = []
    if actif and D(base) > 0:
        cur.execute("SELECT cle, date_effet, valeur FROM parametres_financiers WHERE NOT annule")
        st = ParamStore(cur.fetchall())
        p = params_at(st, jour)
        defaut = st.get("paie_regime_horaire_defaut", jour)
        r = regime_of(regime, defaut)
        out += [a + " : vérifiez le contrat" for a in smig_alertes(base, r, taux_tp, p, defaut)]
    if nb_enfants > 0 and not chef:
        out.append("Les déductions pour enfants ne profitent qu'au chef de famille")
    return out


def _diff(old, new, labels=None, hide=()):
    """'salaire de base 1200.000 → 1400.000, RIB modifié' (values hidden for sensitive fields)."""
    out = []
    for k, v in new.items():
        a = old.get(k) if old else None
        same = (str(a if a is not None else "") == str(v if v is not None else "")) if not isinstance(v, Decimal) \
            else (a is not None and D(a) == v)
        if same:
            continue
        name = (labels or {}).get(k, k)
        out.append(f"{name} modifié" if k in hide else f"{name} {a if a not in (None, '') else '—'} → {v if v not in (None, '') else '—'}")
    return ", ".join(out)


@router.post("/employes", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
def create_employe(data: EmployeIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    with tx(db) as cur:
        eid, _old, new, warnings = _save_employe(cur, data)
    _audit(db, user, request, "EMPLOYE_CREATE", eid, new["matricule"],
           f"{new['matricule']} {data.nom} {data.prenom or ''} — salaire de base {new['salaire_base']}")
    return {"id": eid, "matricule": new["matricule"], "warnings": warnings}


@router.put("/employes/{eid}", dependencies=[Depends(require_roles_decorator(CHIEF))])
def update_employe(eid: int, data: EmployeIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    with tx(db) as cur:
        _id, old, new, warnings = _save_employe(cur, data, eid)
    changes = _diff(old, new, _EMP_LABELS, hide=("rib", "cin", "cnss"))
    _audit(db, user, request, "EMPLOYE_UPDATE", eid, new["matricule"], changes or "Aucun changement")
    return {"ok": True, "matricule": new["matricule"], "warnings": warnings}


@router.post("/employes/depuis-operateurs", dependencies=[Depends(require_roles_decorator(CHIEF))])
def import_operateurs(request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Create an employee for each active operator not linked yet (salary to fill in)."""
    n = 0
    with tx(db) as cur:
        cur.execute("""SELECT o.* FROM operateurs o WHERE COALESCE(o.actif, TRUE)
                       AND NOT EXISTS (SELECT 1 FROM employes e WHERE e.operateur_id = o.id) ORDER BY o.id""")
        for o in cur.fetchall():
            _save_employe(cur, EmployeIn(nom=(o["nom"] or "").strip() or f"Opérateur {o['id']}", prenom=o.get("prenom"),
                                         poste=o.get("specialite"), operateur_id=o["id"]))
            n += 1
    _audit(db, user, request, "EMPLOYES_IMPORT", None, None, f"{n} employé(s) créé(s) depuis les opérateurs")
    return {"crees": n}


# ── Advances ────────────────────────────────────────────────────────

class AvanceIn(BaseModel):
    employe_id: int
    montant: float
    date_avance: Optional[date] = None
    mode_paiement: str = "ESPECES"
    compte_id: Optional[int] = None
    notes: Optional[str] = None


@router.get("/avances", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_avances(employe_id: Optional[int] = None, db=Depends(get_db)):
    sql = """SELECT a.*, e.nom || ' ' || COALESCE(e.prenom,'') AS employe_nom, a.montant - a.montant_deduit AS reste,
                    (SELECT string_agg(s.periode, ', ') FROM avances_deductions x JOIN salaires s ON s.id = x.salaire_id
                     WHERE x.avance_id = a.id) AS deduite_sur
             FROM avances_salaire a JOIN employes e ON e.id = a.employe_id"""
    params = []
    if employe_id:
        sql += " WHERE a.employe_id=%s"; params.append(employe_id)
    return serialize(_rows(q(db, sql + " ORDER BY a.date_avance DESC, a.id DESC", params)))


@router.post("/avances", status_code=201, dependencies=[Depends(require_roles_decorator(ROLES))])
def create_avance(data: AvanceIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    d = data.date_avance or date.today()
    _check(db, d, "L'avance")
    m = r3(D(data.montant))
    mode = (data.mode_paiement or "").upper()
    if m <= 0:
        raise HTTPException(400, "Montant invalide")
    with tx(db) as cur:
        _check_compte(cur, mode, data.compte_id)
        cur.execute("SELECT id, salaire_base, actif FROM employes WHERE id=%s", (data.employe_id,))
        e = cur.fetchone()
        if not e or not e["actif"]:
            raise HTTPException(404, "Employé introuvable ou inactif")
        numero = next_numero(cur, "avances_salaire", "AVS", d)
        cur.execute("""INSERT INTO avances_salaire (numero, employe_id, date_avance, montant, mode_paiement, compte_id, notes, created_by)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (numero, e["id"], d, m, mode, data.compte_id, data.notes, user.get("id")))
        aid = cur.fetchone()["id"]
    _audit(db, user, request, "AVANCE_SALAIRE", aid, numero, f"{m} TND ({mode})")
    return {"id": aid, "numero": numero}


class Motif(BaseModel):
    motif: str


@router.post("/avances/{aid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF))])
def annuler_avance(aid: int, data: Motif, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    a = q(db, "SELECT * FROM avances_salaire WHERE id=%s", (aid,), fetch_one=True)
    if not a or a["statut"] != "VALIDE":
        raise HTTPException(409, "Avance introuvable ou déjà annulée")
    if D(a["montant_deduit"]) > EPS:
        raise HTTPException(409, "Avance déjà déduite d'un salaire: annulez d'abord ce salaire")
    with tx(db) as cur:
        cur.execute("UPDATE avances_salaire SET statut='ANNULE', notes=COALESCE(notes,'') || %s WHERE id=%s", (f"\n[ANNULÉE] {data.motif}", aid))
    _audit(db, user, request, "AVANCE_ANNULEE", aid, a["numero"], data.motif)
    return {"ok": True}


# ── Monthly pay ─────────────────────────────────────────────────────

# Columns written on a slip at each computation (amounts and the snapshot of what they were computed with)
_CALC_COLS = ("heures_sup", "brut", "cnss_salarie", "perte_emploi_salarie", "irpp", "css", "net_a_payer", "cnss_patronal",
              "perte_emploi_patronal", "accident_travail", "tfp", "foprolos", "base_cnss", "base_tfp", "salaire_imposable",
              "revenu_annuel_imposable", "taux_cnss_salarie", "taux_perte_emploi_salarie", "taux_cnss_patronal",
              "taux_perte_emploi_patronal", "taux_accident_travail", "taux_tfp", "taux_foprolos", "taux_css", "regime_horaire",
              "heures_mensuelles", "date_reference_fiscale", "taux_horaire", "hs_majoration", "parametres")


def _famille(cur, emp: dict, date_fiscale) -> tuple:
    """(head of family, number of dependent children counted) for the IRPP of a slip."""
    return bool((emp or {}).get("chef_famille")), int((emp or {}).get("nb_enfants") or 0)


def _calc(cur, ctx, s: dict, emp: dict, periode: str, date_prevue, frozen: bool = False) -> dict:
    """Compute one slip with the parameters of its dates; returns the columns to store.
    ``frozen``: recompute a validated slip at another payment date — its regime, hourly rate, hours and
    family situation are the ones it was validated with (only the tax parameters can differ)."""
    import json
    from payroll import engine
    from payroll.params import to_json
    p = _slip_params(ctx, periode, date_prevue)
    defaut = _regime_defaut(ctx, periode)
    snap = s.get("parametres") or {}
    if frozen and s.get("regime_horaire") and s.get("taux_horaire") is not None:
        regime = s["regime_horaire"]
        tp = (emp or {}).get("taux_temps_partiel") or 100
        th = D(s["taux_horaire"])
        hm = D(s.get("heures_mensuelles"))
    else:
        regime = engine.regime_of((emp or {}).get("regime_horaire"), defaut)
        tp = (emp or {}).get("taux_temps_partiel") or 100
        th = engine.taux_horaire((emp or {}).get("salaire_base") or s.get("salaire_base"), p, regime, tp, defaut)
        hm = engine.heures_mensuelles(p, regime, tp, defaut)
    maj = s.get("hs_majoration")
    maj = D(maj) if maj not in (None, "") else engine.majoration_hs(p, regime)
    if frozen and "chef_famille" in snap:
        chef, enfants = bool(snap.get("chef_famille")), int(snap.get("nb_enfants") or 0)
    else:
        chef, enfants = _famille(cur, emp, date_prevue)
    try:
        c = engine.compute_slip({**s, "taux_horaire": th, "hs_majoration": maj}, p, chef, enfants, ctx["irpp_auto"])
    except ValueError as e:
        if e.args and e.args[0] == "negBrut":
            raise HTTPException(400, "Brut négatif")
        net = e.args[1] if len(e.args) > 1 else ""
        raise HTTPException(400, f"Net à payer négatif ({net}) : réduisez les retenues ou l'avance déduite")
    c.update({
        "taux_cnss_salarie": p["cnss_salarie"], "taux_perte_emploi_salarie": p.get("perte_emploi_salarie", Decimal(0)),
        "taux_cnss_patronal": p["cnss_patronal"], "taux_perte_emploi_patronal": p.get("perte_emploi_patronal", Decimal(0)),
        "taux_accident_travail": p["accident_travail"], "taux_tfp": p["tfp"], "taux_foprolos": p["foprolos"],
        "taux_css": p["css_taux"], "regime_horaire": regime,
        "heures_mensuelles": D(hm).quantize(Decimal("0.001")),
        "date_reference_fiscale": p["_date_fiscale"], "taux_horaire": th.quantize(Decimal("0.000001")),
        "hs_majoration": maj, "parametres": json.dumps({**to_json(p), "chef_famille": chef, "nb_enfants": enfants}),
    })
    return c


def _store_calc(cur, sid, c: dict):
    sets = ", ".join(f"{k}=%s" + ("::jsonb" if k == "parametres" else "") for k in _CALC_COLS)
    cur.execute(f"UPDATE salaires SET {sets} WHERE id=%s", tuple(c.get(k) for k in _CALC_COLS) + (sid,))


def _lock_check(cur, periode: str, jours=()):
    """409 when the slip's period or a payment month of it is covered by a filed monthly return,
    or its period's CNSS quarter is filed (P0.6): a declared month is corrected by a
    regularisation slip, never changed."""
    mois = {periode} | {str(j)[:7] for j in jours if j}
    cur.execute("SELECT periode FROM declarations_mensuelles WHERE periode = ANY(%s) ORDER BY periode", (sorted(mois),))
    filed = [r["periode"] for r in cur.fetchall()]
    if filed:
        raise HTTPException(409, f"Mois déclaré ({', '.join(filed)}) : passez une fiche de régularisation")
    y, m = (int(x) for x in periode.split("-"))
    cur.execute("SELECT 1 FROM declarations_cnss WHERE annee=%s AND trimestre=%s AND statut='DEPOSEE'", (y, (m - 1) // 3 + 1))
    if cur.fetchone():
        raise HTTPException(409, f"Trimestre CNSS {(m - 1) // 3 + 1}/{y} déclaré : passez une fiche de régularisation")


class Preparer(BaseModel):
    periode: str
    date_paiement_prevue: Optional[date] = None


@router.post("/salaires/preparer", dependencies=[Depends(require_roles_decorator(ROLES))])
def preparer_mois(data: Preparer, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """One draft slip per active employee without one this month; outstanding advances deducted."""
    first, last = _periode(data.periode)
    _check(db, last, "La paie du mois")
    ctx = _ctx(db)
    prevue = _date_prevue(ctx, data.periode, data.date_paiement_prevue)
    n = 0
    alertes = []
    with tx(db) as cur:
        # nobody hired after the month; an employee hired during the month is paid pro rata
        cur.execute("""SELECT e.* FROM employes e WHERE e.actif AND COALESCE(e.date_embauche, %s) <= %s AND NOT EXISTS
                       (SELECT 1 FROM salaires s WHERE s.employe_id = e.id AND s.periode = %s AND s.statut <> 'ANNULE')
                       ORDER BY e.nom""", (first, last, data.periode))
        for e in cur.fetchall():
            base = D(e["salaire_base"])
            note = None
            if e.get("date_embauche") and e["date_embauche"] > first:
                days = (last - e["date_embauche"]).days + 1
                total = (last - first).days + 1
                base = r3(base * days / total)
                note = f"Embauche le {e['date_embauche']:%d/%m/%Y} : salaire de base au prorata ({days}/{total} jours)"
            cur.execute("""SELECT COALESCE(SUM(montant - montant_deduit),0) AS m FROM avances_salaire WHERE employe_id=%s
                           AND statut='VALIDE' AND date_avance <= %s""", (e["id"], last))
            avances = D(cur.fetchone()["m"])
            s = {"salaire_base": base, "heures_sup": 0, "primes": 0, "indemnites": 0, "absences": 0, "irpp": 0,
                 "css": 0, "autres_retenues": 0, "avances": 0}
            c0 = _calc(cur, ctx, s, e, data.periode, prevue)
            s["avances"] = min(avances, max(Decimal(0), c0["net_a_payer"]))
            c = _calc(cur, ctx, s, e, data.periode, prevue)
            numero = f"SAL-{data.periode}-{e['matricule']}"
            cur.execute("""INSERT INTO salaires (numero, employe_id, periode, salaire_base, avances, mode_paiement, created_by,
                               notes, date_paiement_prevue)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
                           ON CONFLICT (numero) DO NOTHING RETURNING id""",
                        (numero, e["id"], data.periode, base, s["avances"], e["mode_paiement"], user.get("id"), note, prevue))
            row = cur.fetchone()
            if row:
                _store_calc(cur, row["id"], c)
                n += 1
    _audit(db, user, request, "PAIE_PREPAREE", None, data.periode, f"{n} fiche(s) préparée(s)")
    out = list_salaires(data.periode, db)
    alertes = [f"{r['employe_nom'].strip()} : {a}" for r in out["salaires"] if r["statut"] == "BROUILLON" for a in r.get("alertes", [])]
    return {"preparees": n, "alertes": alertes, **out}


@router.get("/salaires", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_salaires(periode: str, db=Depends(get_db)):
    from payroll import engine
    _first, last = _periode(periode)
    ctx = _ctx(db)
    rows = serialize(_rows(q(db, """SELECT s.*, e.matricule, e.nom || ' ' || COALESCE(e.prenom,'') AS employe_nom, e.poste,
                                           e.rib, t.nom AS compte_nom, e.chef_famille, e.nb_enfants,
                                           e.salaire_base AS base_contrat, e.regime_horaire AS emp_regime, e.taux_temps_partiel,
                                           COALESCE((SELECT SUM(a.montant - a.montant_deduit) FROM avances_salaire a
                                                     WHERE a.employe_id = e.id AND a.statut='VALIDE'), 0) AS avances_disponibles
                                    FROM salaires s JOIN employes e ON e.id = s.employe_id
                                    LEFT JOIN comptes_tresorerie t ON t.id = s.compte_id
                                    WHERE s.periode=%s ORDER BY s.statut = 'ANNULE', e.nom""", (periode,))))
    from payroll.params import params_at
    p_soc = params_at(ctx["store"], last)
    reg_def = _regime_defaut(ctx, periode)
    for r in rows:
        r["alertes"] = []
        if r["statut"] == "BROUILLON":
            reg = engine.regime_of(r.get("emp_regime"), reg_def)
            r["alertes"] = engine.smig_alertes(r.get("base_contrat"), reg, r.get("taux_temps_partiel") or 100, p_soc, reg_def)
    act = [r for r in rows if r["statut"] != "ANNULE"]
    keys = ("brut", "cnss_salarie", "perte_emploi_salarie", "irpp", "css", "avances", "net_a_payer", "cnss_patronal",
            "perte_emploi_patronal", "accident_travail", "tfp", "foprolos")
    tot = {k: float(r3(sum(D(r.get(k)) for r in act))) for k in keys}
    tot["cout_total"] = float(r3(D(tot["brut"]) + D(tot["cnss_patronal"]) + D(tot["accident_travail"]) + D(tot["tfp"])
                                 + D(tot["foprolos"])))
    missing = _rows(q(db, """SELECT id, nom || ' ' || COALESCE(prenom,'') AS nom FROM employes e WHERE actif
                            AND COALESCE(e.date_embauche, %s) <= %s AND NOT EXISTS
                            (SELECT 1 FROM salaires s WHERE s.employe_id=e.id AND s.periode=%s AND s.statut <> 'ANNULE')""",
                      (last, last, periode)))
    return {"periode": periode, "salaires": rows, "totaux": tot, "employes_sans_fiche": serialize(missing),
            "taux": _taux_public(ctx, periode)}


class SalaireEdit(BaseModel):
    heures_sup: float = 0
    primes: float = 0
    indemnites: float = 0
    absences: float = 0
    irpp: Optional[float] = None
    css: Optional[float] = None
    irpp_manuel: Optional[bool] = None    # None: manual as soon as a typed IRPP differs from the computed one
    autres_retenues: float = 0
    avances: Optional[float] = None
    salaire_base: Optional[float] = None
    notes: Optional[str] = None
    hs_heures: Optional[float] = None     # overtime in hours: amount = hours × hourly rate × (1 + majoration)
    hs_majoration: Optional[float] = None
    date_paiement_prevue: Optional[date] = None


@router.put("/salaires/{sid}", dependencies=[Depends(require_roles_decorator(ROLES))])
def edit_salaire(sid: int, data: SalaireEdit, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    ctx = _ctx(db)
    with tx(db) as cur:
        cur.execute("SELECT * FROM salaires WHERE id=%s FOR UPDATE", (sid,))
        s = cur.fetchone()
        if not s or s["statut"] != "BROUILLON":
            raise HTTPException(409, "Seule une fiche brouillon se modifie")
        prevue = data.date_paiement_prevue or s.get("date_paiement_prevue") or _date_prevue(ctx, s["periode"])
        _lock_check(cur, s["periode"], [prevue])
        cur.execute("""SELECT COALESCE(SUM(montant - montant_deduit),0) AS m FROM avances_salaire WHERE employe_id=%s
                       AND statut='VALIDE'""", (s["employe_id"],))
        dispo = D(cur.fetchone()["m"])
        new = {**s, **{k: D(v) for k, v in data.dict(exclude={"notes", "avances", "salaire_base", "irpp", "css", "irpp_manuel",
                                                               "hs_heures", "hs_majoration", "date_paiement_prevue"}).items()}}
        if data.hs_heures is not None:
            new["hs_heures"] = D(data.hs_heures)
        if data.hs_majoration is not None:
            if not 0 <= data.hs_majoration <= 300:
                raise HTTPException(400, "Majoration des heures supplémentaires entre 0 et 300 %")
            new["hs_majoration"] = D(data.hs_majoration)
        if data.irpp_manuel is not None:
            new["irpp_manuel"] = data.irpp_manuel
        elif data.irpp is not None and abs(D(data.irpp) - D(s["irpp"])) > EPS:
            new["irpp_manuel"] = True
        if data.irpp is not None:
            new["irpp"] = D(data.irpp)
        if data.css is not None:
            new["css"] = D(data.css)
        cur.execute("SELECT * FROM employes WHERE id=%s", (s["employe_id"],))
        emp = cur.fetchone() or {}
        if data.salaire_base is not None and abs(D(data.salaire_base) - D(s["salaire_base"])) > EPS:
            # the base salary is the employee's contract: only a chief changes it on a slip
            if user.get("role") not in CHIEF:
                raise HTTPException(403, "Le salaire de base se modifie sur la fiche employé (administrateur ou responsable)")
            new["salaire_base"] = D(data.salaire_base)
        if data.avances is not None:
            if D(data.avances) < 0 or D(data.avances) > dispo + EPS:
                raise HTTPException(409, f"Avance déduite ≤ avances en cours ({dispo})")
            new["avances"] = D(data.avances)
        if any(D(new.get(k)) < 0 for k in ("heures_sup", "primes", "indemnites", "absences", "irpp", "css", "autres_retenues",
                                           "hs_heures")):
            raise HTTPException(400, "Montants négatifs interdits")
        c = _calc(cur, ctx, new, emp, s["periode"], prevue)
        cur.execute("""UPDATE salaires SET salaire_base=%s, primes=%s, indemnites=%s, absences=%s, irpp_manuel=%s,
                           autres_retenues=%s, avances=%s, hs_heures=%s, date_paiement_prevue=%s, notes=COALESCE(%s, notes)
                       WHERE id=%s""",
                    (new["salaire_base"], new["primes"], new["indemnites"], new["absences"], bool(new.get("irpp_manuel")),
                     new["autres_retenues"], new["avances"], D(new.get("hs_heures")), prevue, data.notes, sid))
        _store_calc(cur, sid, c)
    keys = ("salaire_base", "heures_sup", "primes", "indemnites", "absences", "autres_retenues", "avances", "irpp", "css")
    after = {**{k: r3(D(new[k])) for k in keys if k not in ("irpp", "css", "heures_sup")}, "heures_sup": c["heures_sup"],
             "irpp": c["irpp"], "css": c["css"]}
    changes = _diff({k: s[k] for k in keys}, after, {"salaire_base": "base", "heures_sup": "heures sup.",
                                                      "autres_retenues": "autres retenues"})
    if changes:
        _audit(db, user, request, "SALAIRE_UPDATE", sid, s["numero"], f"Fiche {s['numero']} : {changes} (net {c['net_a_payer']})")
    out = {k: float(v) for k, v in c.items() if isinstance(v, Decimal) and not k.startswith("taux_")}
    return {"ok": True, "irpp_manuel": bool(new.get("irpp_manuel")), **out}


class Valider(BaseModel):
    ids: List[int]


def _fiscal_drift(stored: dict, actual: dict) -> list:
    """Parameter keys whose value differs between a slip's snapshot and the dates now in force."""
    from payroll.params import to_json
    a = to_json(actual)
    return [k for k in a if not k.startswith("_") and k in stored and stored.get(k) != a[k]]


@router.post("/salaires/valider", dependencies=[Depends(require_roles_decorator(CHIEF))])
def valider(data: Valider, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Validate slips: they can't be edited any more; their advances are marked deducted.
    A draft whose parameters changed since it was computed is recomputed and left in draft
    (listed in ``recalculees``) so the new figures are looked at before validation."""
    ctx = _ctx(db)
    n = 0
    recalc = []
    with tx(db) as cur:
        for sid in data.ids:
            cur.execute("SELECT * FROM salaires WHERE id=%s FOR UPDATE", (sid,))
            s = cur.fetchone()
            if not s or s["statut"] != "BROUILLON":
                continue
            _lock_check(cur, s["periode"])
            prevue = s.get("date_paiement_prevue") or _date_prevue(ctx, s["periode"])
            if s.get("parametres") is None or _fiscal_drift(s["parametres"], _slip_params(ctx, s["periode"], prevue)):
                cur.execute("SELECT * FROM employes WHERE id=%s", (s["employe_id"],))
                c = _calc(cur, ctx, dict(s), cur.fetchone() or {}, s["periode"], prevue)
                _store_calc(cur, sid, c)
                if abs(D(c["net_a_payer"]) - D(s["net_a_payer"])) > EPS or s.get("parametres") is not None:
                    recalc.append(s["numero"])
                    continue
            # Deduct from the oldest advances; a partly deducted advance keeps its rest for next month
            reste = D(s["avances"])
            cur.execute("""SELECT id, montant - montant_deduit AS dispo FROM avances_salaire WHERE employe_id=%s
                           AND statut='VALIDE' AND montant - montant_deduit > 0.0005 ORDER BY date_avance, id FOR UPDATE""",
                        (s["employe_id"],))
            for a in cur.fetchall():
                if reste <= EPS:
                    break
                take = min(D(a["dispo"]), reste)
                cur.execute("UPDATE avances_salaire SET montant_deduit = montant_deduit + %s WHERE id=%s", (take, a["id"]))
                cur.execute("INSERT INTO avances_deductions (avance_id, salaire_id, montant) VALUES (%s,%s,%s)", (a["id"], sid, take))
                reste -= take
            if reste > EPS:
                raise HTTPException(409, f"Fiche {s['numero']}: avance déduite supérieure aux avances en cours")
            # freeze the employee's identity on the slip (the PDF reads these from now on)
            cur.execute("""UPDATE salaires s SET statut='VALIDE',
                               emp_nom = trim(e.nom || ' ' || COALESCE(e.prenom, '')), emp_matricule = e.matricule,
                               emp_poste = e.poste, emp_cin = e.cin, emp_cnss = e.cnss, emp_date_embauche = e.date_embauche
                           FROM employes e WHERE e.id = s.employe_id AND s.id=%s""", (sid,))
            n += 1
    _audit(db, user, request, "PAIE_VALIDEE", None, None, f"{n} fiche(s) validée(s)"
           + (f" ; recalculée(s) avec les taux en vigueur, à revoir : {', '.join(recalc)}" if recalc else ""))
    return {"validees": n, "recalculees": recalc}


class PayerSalaires(BaseModel):
    ids: List[int]
    mode: Optional[str] = None          # default: each employee's mode
    compte_id: Optional[int] = None
    date_paiement: Optional[date] = None
    reference: Optional[str] = None


_FISCAL_AMOUNTS = ("irpp", "css", "tfp", "foprolos", "net_a_payer")


def _at_payment_date(cur, ctx, s: dict, d: date):
    """(calc, changed) — the slip recomputed in memory with the tax parameters of the payment date ``d``
    (review R0.1). ``changed`` lists the amounts (IRPP, CSS, TFP, FOPROLOS, net) that differ."""
    cur.execute("SELECT * FROM employes WHERE id=%s", (s["employe_id"],))
    c = _calc(cur, ctx, dict(s), cur.fetchone() or {}, s["periode"], d, frozen=True)
    return c, [k for k in _FISCAL_AMOUNTS if abs(D(c[k]) - D(s[k])) > EPS]


@router.post("/salaires/payer", dependencies=[Depends(require_roles_decorator(ROLES))])
def payer(data: PayerSalaires, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Pay validated slips. The tax withheld is the one in force on the payment date (review R0.1): a
    slip whose tax parameters differ on that date is recomputed in memory; if its IRPP, CSS, TFP,
    FOPROLOS and net are unchanged it is paid (its parameter snapshot then records the payment date),
    otherwise the payment is refused (409 RECALCUL_REQUIS) — there is no override: use
    "Recalculer à la date de paiement" (POST /salaires/{id}/recalculer) and validate it again."""
    d = data.date_paiement or date.today()
    _check(db, d, "Le paiement des salaires")
    n, total = 0, Decimal(0)
    ctx = _ctx(db)
    a_recalculer = []
    with tx(db) as cur:
        for sid in data.ids:
            cur.execute("SELECT * FROM salaires WHERE id=%s FOR UPDATE", (sid,))
            s = cur.fetchone()
            if not s or s["statut"] != "VALIDE":
                continue
            cur.execute("SELECT 1 FROM declarations_mensuelles WHERE periode=%s", (str(d)[:7],))
            if cur.fetchone():
                raise HTTPException(409, f"Mois déclaré ({str(d)[:7]}) : un paiement ne peut plus y être daté")
            if s.get("parametres") is not None and _fiscal_drift(s["parametres"], _slip_params(ctx, s["periode"], d)):
                c, changed = _at_payment_date(cur, ctx, s, d)
                if changed:
                    a_recalculer.append({"id": sid, "numero": s["numero"],
                                         "ecarts": {k: [float(D(s[k])), float(c[k])] for k in changed}})
                    continue
                _store_calc(cur, sid, c)     # same amounts; the snapshot now records the payment date's parameters
            mode = (data.mode or s["mode_paiement"] or "VIREMENT").upper()
            compte = data.compte_id
            if compte:
                cur.execute("SELECT type FROM comptes_tresorerie WHERE id=%s", (compte,))
                c = cur.fetchone()
                if c and (c["type"] == "CAISSE") != (mode == "ESPECES"):
                    compte = None   # account of the other kind: use the default of this mode
            _check_compte(cur, mode, compte)
            cur.execute("""UPDATE salaires SET statut='PAYE', mode_paiement=%s, compte_id=%s, date_paiement=%s, reference=%s
                           WHERE id=%s""", (mode, compte, d, data.reference, sid))
            n += 1
            total += D(s["net_a_payer"])
        if a_recalculer:
            raise HTTPException(409, detail={
                "code": "RECALCUL_REQUIS", "date_paiement": str(d), "fiches": a_recalculer,
                "message": "Les paramètres fiscaux en vigueur le " + d.strftime("%d/%m/%Y") + " changent la retenue de : "
                           + ", ".join(x["numero"] for x in a_recalculer)
                           + ". Recalculez ces fiches à la date de paiement, validez-les puis payez-les."})
    _audit(db, user, request, "PAIE_PAYEE", None, None, f"{n} salaire(s) payé(s), {r3(total)} TND")
    return {"payes": n, "total": float(r3(total))}


class Recalculer(BaseModel):
    date_paiement: date


@router.post("/salaires/{sid}/recalculer", dependencies=[Depends(require_roles_decorator(CHIEF))])
def recalculer(sid: int, data: Recalculer, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """"Recalculer à la date de paiement" (review R0.1): a VALIDE slip not paid yet goes back to draft with
    its planned payment date set to ``date_paiement`` and is recomputed with the parameters of that date;
    its advances become due again until it is validated. Allowed because an unpaid, undeclared slip has
    not withheld anything yet."""
    ctx = _ctx(db)
    with tx(db) as cur:
        cur.execute("SELECT * FROM salaires WHERE id=%s FOR UPDATE", (sid,))
        s = cur.fetchone()
        if not s or s["statut"] != "VALIDE":
            raise HTTPException(409, "Seule une fiche validée et non payée se recalcule à la date de paiement")
        _lock_check(cur, s["periode"], [data.date_paiement])
        cur.execute("SELECT avance_id, montant FROM avances_deductions WHERE salaire_id=%s", (sid,))
        for x in cur.fetchall():
            cur.execute("UPDATE avances_salaire SET montant_deduit = montant_deduit - %s WHERE id=%s", (x["montant"], x["avance_id"]))
        cur.execute("DELETE FROM avances_deductions WHERE salaire_id=%s", (sid,))
        cur.execute("SELECT * FROM employes WHERE id=%s", (s["employe_id"],))
        c = _calc(cur, ctx, dict(s), cur.fetchone() or {}, s["periode"], data.date_paiement, frozen=True)
        cur.execute("UPDATE salaires SET statut='BROUILLON', date_paiement_prevue=%s WHERE id=%s", (data.date_paiement, sid))
        _store_calc(cur, sid, c)
    _audit(db, user, request, "SALAIRE_RECALCULE", sid, s["numero"],
           f"Fiche {s['numero']} recalculée à la date de paiement {data.date_paiement:%d/%m/%Y} : "
           + ", ".join(f"{k} {r3(D(s[k]))} → {c[k]}" for k in _FISCAL_AMOUNTS if abs(D(c[k]) - D(s[k])) > EPS)
           + " — repassée en brouillon, à valider")
    return {"ok": True, "statut": "BROUILLON", **{k: float(c[k]) for k in _FISCAL_AMOUNTS}}


@router.get("/rattrapage-perte-emploi", dependencies=[Depends(require_roles_decorator(ROLES))])
def rattrapage_perte_emploi(annee: Optional[int] = None, db=Depends(get_db)):
    """État de rattrapage — assurance perte d'emploi (review R0.3), READ-ONLY: for each employee and
    quarter, what the job-loss insurance would have been on the validated/paid slips that did not
    apply it (slips computed before migration 0034), employee and employer parts at the rates in force
    on the last day of each slip's period. Nothing is posted and no slip is created: SOFEM decides
    whether the employee part is recovered or borne by the company."""
    from payroll.params import ParamStore, month_bounds
    st = ParamStore.load(db)
    where = "s.statut IN ('VALIDE','PAYE')"
    args: list = []
    if annee:
        where += " AND substr(s.periode, 1, 4) = %s"
        args.append(f"{int(annee):04d}")
    rows = _rows(q(db, f"""SELECT s.id, s.numero, s.periode, s.employe_id, COALESCE(s.base_cnss, s.brut) AS base_cnss,
                                  s.perte_emploi_salarie, s.perte_emploi_patronal,
                                  COALESCE(s.emp_matricule, e.matricule) AS matricule,
                                  COALESCE(s.emp_nom, trim(e.nom || ' ' || COALESCE(e.prenom, ''))) AS nom
                           FROM salaires s JOIN employes e ON e.id = s.employe_id
                           WHERE {where} ORDER BY e.matricule, s.periode""", tuple(args)))
    lignes: dict = {}
    for r in rows:
        fin = month_bounds(r["periode"])[1]
        ts = D(st.get("perte_emploi_salarie", fin) or 0)
        tp = D(st.get("perte_emploi_patronal", fin) or 0)
        du_s = r3(D(r["base_cnss"]) * ts / 100) - D(r["perte_emploi_salarie"])
        du_p = r3(D(r["base_cnss"]) * tp / 100) - D(r["perte_emploi_patronal"])
        if du_s <= EPS and du_p <= EPS:
            continue
        y, m = (int(x) for x in r["periode"].split("-"))
        k = (r["employe_id"], y, (m - 1) // 3 + 1)
        x = lignes.setdefault(k, {"employe_id": r["employe_id"], "matricule": r["matricule"], "nom": r["nom"], "annee": y,
                                  "trimestre": k[2], "nb_fiches": 0, "base_cnss": Decimal(0), "part_salariale": Decimal(0),
                                  "part_patronale": Decimal(0), "fiches": []})
        x["nb_fiches"] += 1
        x["base_cnss"] += D(r["base_cnss"])
        x["part_salariale"] += max(du_s, Decimal(0))
        x["part_patronale"] += max(du_p, Decimal(0))
        x["fiches"].append(r["numero"])
    out = sorted(lignes.values(), key=lambda x: (x["matricule"] or "", x["annee"], x["trimestre"]))
    for x in out:
        for kk in ("base_cnss", "part_salariale", "part_patronale"):
            x[kk] = float(r3(x[kk]))
    par_emp: dict = {}
    for x in out:
        e = par_emp.setdefault(x["employe_id"], {"employe_id": x["employe_id"], "matricule": x["matricule"], "nom": x["nom"],
                                                 "part_salariale": Decimal(0), "part_patronale": Decimal(0)})
        e["part_salariale"] += D(x["part_salariale"])
        e["part_patronale"] += D(x["part_patronale"])
    employes = [{**e, "part_salariale": float(r3(e["part_salariale"])), "part_patronale": float(r3(e["part_patronale"]))}
                for e in par_emp.values()]
    return {"annee": annee, "lecture_seule": True, "lignes": out, "employes": employes,
            "total": {"part_salariale": float(r3(sum(D(x["part_salariale"]) for x in out))),
                      "part_patronale": float(r3(sum(D(x["part_patronale"]) for x in out)))},
            "note": "État informatif : aucune écriture, aucune fiche de régularisation. Décision de SOFEM "
                    "(récupération de la part salariale ou prise en charge par la société)."}


@router.post("/salaires/{sid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF))])
def annuler_salaire(sid: int, data: Motif, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Cancel a slip (a paid one is reversed in the treasury); its advances become due again.
    A validated or paid slip of a declared month cannot be cancelled (P0.6)."""
    s = q(db, "SELECT * FROM salaires WHERE id=%s", (sid,), fetch_one=True)
    if not s or s["statut"] == "ANNULE":
        raise HTTPException(409, "Fiche introuvable ou déjà annulée")
    _check(db, s["date_paiement"] or date.today(), "La fiche")
    with tx(db) as cur:
        if s["statut"] in ("VALIDE", "PAYE"):
            _lock_check(cur, s["periode"], [s.get("date_paiement")])
        cur.execute("SELECT avance_id, montant FROM avances_deductions WHERE salaire_id=%s", (sid,))
        for x in cur.fetchall():
            cur.execute("UPDATE avances_salaire SET montant_deduit = montant_deduit - %s WHERE id=%s", (x["montant"], x["avance_id"]))
        cur.execute("DELETE FROM avances_deductions WHERE salaire_id=%s", (sid,))
        cur.execute("UPDATE salaires SET statut='ANNULE', notes=COALESCE(notes,'') || %s, numero = numero || '-A' || id WHERE id=%s",
                    (f"\n[ANNULÉE] {data.motif}", sid))
    _audit(db, user, request, "SALAIRE_ANNULE", sid, s["numero"], data.motif)
    return {"ok": True}


def _watermark(c, W, H, text):
    """Diagonal grey watermark across the page (draft / cancelled slips, P0.5)."""
    c.saveState()
    c.setFillColor(colors.Color(0.6, 0.6, 0.6, alpha=0.35))
    c.setFont("Helvetica-Bold", 46)
    c.translate(W / 2, H / 2)
    c.rotate(35)
    c.drawCentredString(0, 0, text)
    c.restoreState()


@router.get("/salaires/{sid}/fiche")
def fiche_paie(sid: int, user=Depends(get_pdf_user), db=Depends(get_db)):
    if (user or {}).get("role") not in ROLES:
        raise HTTPException(403, "Accès réservé")
    from routes.devis import _load_cfg, _pdf_colors, _fr_date
    from routes.facture import draw_header, draw_footer, montant_en_toutes_lettres_fr
    # Amounts, base salary and payment mode come from the slip only: the employee record may
    # have changed since (a validated or paid slip never changes after the fact).
    s = q(db, """SELECT s.*, s.id AS sid, s.notes AS s_notes,
                        COALESCE(s.emp_matricule, e.matricule) AS matricule,
                        COALESCE(s.emp_nom, trim(e.nom || ' ' || COALESCE(e.prenom, ''))) AS nom, NULL AS prenom,
                        COALESCE(s.emp_poste, e.poste) AS poste, COALESCE(s.emp_cin, e.cin) AS cin,
                        COALESCE(s.emp_cnss, e.cnss) AS cnss, COALESCE(s.emp_date_embauche, e.date_embauche) AS date_embauche
                 FROM salaires s JOIN employes e ON e.id = s.employe_id
                 WHERE s.id=%s""", (sid,), fetch_one=True)
    if not s:
        raise HTTPException(404, "Fiche introuvable")
    from payroll.engine import fr_rate
    cfg, so = _load_cfg(db)
    # rates printed are the slip's own (never today's settings: a reprint shows what was applied)
    rate = lambda k: fr_rate(s.get(k)) if s.get(k) is not None else None
    co = _pdf_colors(cfg)
    W, H = A4
    buf = io.BytesIO()
    now = datetime.now().strftime("%d/%m/%Y")
    c = rl_canvas.Canvas(buf, pagesize=A4)
    statut = s["statut"]
    titre = ("PROJET DE FICHE DE PAIE" if statut == "BROUILLON" else "FICHE DE PAIE") + f" {s['periode']}"
    draw_header(c, W, H, colors, titre, s["numero"], now, cfg=cfg)
    if statut in ("BROUILLON", "ANNULE"):
        _watermark(c, W, H, "PROJET — NON VALABLE" if statut == "BROUILLON" else "ANNULÉE")
    y = H - 62 * mm
    info = [("Employé", f"{s['nom']} {s.get('prenom') or ''}"), ("Matricule", s["matricule"]), ("Poste", s.get("poste") or "—"),
            ("CIN", s.get("cin") or "—"), ("N° CNSS", s.get("cnss") or "—"),
            ("Date d'embauche", _fr_date(s.get("date_embauche")))]
    for i, (k, v) in enumerate(info):
        x = 15 * mm + (i % 2) * 95 * mm
        yy = y - (i // 2) * 6 * mm
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8); c.drawString(x, yy, k)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9); c.drawString(x + 32 * mm, yy, str(v)[:40])
    y -= 26 * mm
    rows = [("Salaire de base", s["salaire_base"], ""), ("Heures supplémentaires", s["heures_sup"], "+"),
            ("Primes", s["primes"], "+"), ("Indemnités", s["indemnites"], "+"), ("Absences", s["absences"], "−"),
            ("SALAIRE BRUT", s["brut"], "="),
            (f"CNSS ({rate('taux_cnss_salarie')} %)" if rate('taux_cnss_salarie') else "CNSS salarié",
             D(s["cnss_salarie"]) - D(s.get("perte_emploi_salarie")), "−"),
            (f"Assurance perte d'emploi ({rate('taux_perte_emploi_salarie') or '0,00'} %)", s.get("perte_emploi_salarie") or 0, "−"),
            ("IRPP", s["irpp"], "−"), (f"CSS — contribution sociale de solidarité ({rate('taux_css') or '—'} %)", s.get("css") or 0, "−"),
            ("Autres retenues", s["autres_retenues"], "−"), ("Avances sur salaire", s["avances"], "−"),
            ("NET À PAYER", s["net_a_payer"], "=")]
    for lbl, v, sign in rows:
        big = sign == "="
        c.setFillColor(co["LIGHT"] if big else co["WHITE"]); c.rect(15 * mm, y - 2.5 * mm, W - 30 * mm, 8 * mm, fill=1, stroke=0)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold" if big else "Helvetica", 10 if big else 9)
        c.drawString(18 * mm, y, lbl)
        c.drawRightString(W - 18 * mm, y, f"{sign if sign not in ('', '=') else ''} {float(v or 0):.3f} TND")
        y -= 8 * mm
    y -= 4 * mm
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8)
    patr = sum(float(s.get(k) or 0) for k in ("cnss_patronal", "accident_travail", "tfp", "foprolos"))
    cp = D(s["cnss_patronal"]) - D(s.get("perte_emploi_patronal"))
    c.drawString(15 * mm, y, f"Charges patronales : CNSS ({rate('taux_cnss_patronal') or '—'} %) {float(cp):.3f} · perte d'emploi "
                             f"({rate('taux_perte_emploi_patronal') or '0,00'} %) {float(s.get('perte_emploi_patronal') or 0):.3f} · "
                             f"accident du travail ({rate('taux_accident_travail') or '—'} %) {float(s.get('accident_travail') or 0):.3f}")
    y -= 5 * mm
    c.drawString(15 * mm, y, f"TFP ({rate('taux_tfp') or '—'} %) {float(s.get('tfp') or 0):.3f} · FOPROLOS ({rate('taux_foprolos') or '—'} %) "
                             f"{float(s.get('foprolos') or 0):.3f} TND — coût employeur {float(s['brut']) + patr:.3f} TND")
    y -= 6 * mm
    c.drawString(15 * mm, y, "Net à payer en lettres : " + montant_en_toutes_lettres_fr(float(s["net_a_payer"] or 0)))
    y -= 6 * mm
    if s["statut"] == "PAYE":
        mode = {"ESPECES": "espèces", "VIREMENT": "virement", "CHEQUE": "chèque"}.get(s.get("mode_paiement") or "",
                                                                                   (s.get("mode_paiement") or "").lower())
        c.drawString(15 * mm, y, f"Payé le {_fr_date(s['date_paiement'])} par {mode}"
                                 + (f" (réf. {s['reference']})" if s.get("reference") else ""))
    if statut in ("VALIDE", "PAYE"):
        c.drawString(W - 80 * mm, y - 18 * mm, "Signature de l'employé")
        c.drawString(15 * mm, y - 18 * mm, "Cachet de l'employeur")
    draw_footer(c, W, colors, s["numero"], now, so["nom"], so["tag"], so["addr"], so["ville"], so["web"], so["mf"], so["pied"], cfg=cfg)
    c.save()
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{s["numero"]}.pdf"'})
