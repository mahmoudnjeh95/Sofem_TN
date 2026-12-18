"""
SOFEM — Paie simplifiée (employés, avances, salaires du mois, fiche de paie)

    Employés (optionally linked to an operator of the shop floor)
    Avance sur salaire (AVS-) ── paid at once (treasury) ── deducted on the next pay slip
    Salaires du mois: "Préparer le mois" makes one draft line per active employee
        brut  = base + heures sup + primes + indemnités − absences
        CNSS salarié = brut × taux_cnss_salarie %          (Paramètres › Paie)
        net   = brut − CNSS − IRPP (typed) − autres retenues − avances
        CNSS patronale = brut × taux_cnss_patronal %       (cost, not paid to the employee)
    BROUILLON (editable) → VALIDE → PAYE (espèces / virement / chèque, account) → treasury movement

        IRPP + CSS = annual scale on 12 × (brut − CNSS) − 10 % professional expenses −
                     family deductions, divided by 12 (fiscal.calcul_irpp_mensuel);
                     typed by hand when the slip says so (irpp_manuel) or when the
                     setting irpp_calcul_auto is off
        employer: CNSS patronale, accident du travail, TFP, FOPROLOS (settings, % of brut)

Rates and the scale are settings (Paramètres › Paie) to confirm each finance law.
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


def _taux(db):
    cfg = get_all_settings(db)
    return D(cfg.get("taux_cnss_salarie", 9.18), "9.18"), D(cfg.get("taux_cnss_patronal", 16.57), "16.57")


def _rates(db) -> dict:
    """Every payroll rate, from the settings (with their defaults)."""
    cfg = get_all_settings(db)
    auto = cfg.get("irpp_calcul_auto", True)
    if isinstance(auto, str):
        auto = auto.lower() in ("true", "1", "yes")
    return {
        "cnss_salarie": D(cfg.get("taux_cnss_salarie", 9.18), "9.18"),
        "cnss_patronal": D(cfg.get("taux_cnss_patronal", 16.57), "16.57"),
        "accident_travail": D(cfg.get("taux_accident_travail", 0.5), "0.5"),
        "tfp": D(cfg.get("tfp_taux", 1), "1"),
        "foprolos": D(cfg.get("foprolos_taux", 1), "1"),
        "irpp_auto": bool(auto),
        "cfg": cfg,
    }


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


@router.get("/employes", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_employes(db=Depends(get_db)):
    return serialize(_rows(q(db, """SELECT e.*, o.nom || ' ' || COALESCE(o.prenom,'') AS operateur_nom,
                                           COALESCE((SELECT SUM(a.montant - a.montant_deduit) FROM avances_salaire a
                                                     WHERE a.employe_id = e.id AND a.statut='VALIDE'), 0) AS avances_en_cours
                                    FROM employes e LEFT JOIN operateurs o ON o.id = e.operateur_id
                                    ORDER BY e.actif DESC, e.nom, e.prenom""")))


_EMP_FIELDS = ("matricule", "nom", "prenom", "poste", "operateur_id", "cin", "cnss", "date_embauche", "salaire_base",
               "mode_paiement", "rib", "actif", "chef_famille", "nb_enfants")
_EMP_LABELS = {"salaire_base": "salaire de base", "mode_paiement": "mode de paiement", "rib": "RIB", "cin": "CIN",
               "cnss": "n° CNSS", "operateur_id": "opérateur", "date_embauche": "date d'embauche",
               "chef_famille": "chef de famille", "nb_enfants": "enfants"}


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
            r3(D(data.salaire_base)), mode, rib, data.actif, bool(data.chef_famille), int(data.nb_enfants or 0))
    if eid:
        cur.execute("""UPDATE employes SET matricule=%s, nom=%s, prenom=%s, poste=%s, operateur_id=%s, cin=%s, cnss=%s,
                           date_embauche=%s, salaire_base=%s, mode_paiement=%s, rib=%s, actif=%s, chef_famille=%s, nb_enfants=%s
                       WHERE id=%s RETURNING id""",
                    vals + (eid,))
    else:
        cur.execute("""INSERT INTO employes (matricule, nom, prenom, poste, operateur_id, cin, cnss, date_embauche, salaire_base,
                           mode_paiement, rib, actif, chef_famille, nb_enfants)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""", vals)
    r = cur.fetchone()
    if not r:
        raise HTTPException(404, "Employé introuvable")
    warnings = []
    smig = D(_cfg_value(cur, "smig_mensuel"), "528.320")
    if data.actif and D(data.salaire_base) > 0 and D(data.salaire_base) < smig:
        smig_fr = f"{smig:,.3f}".replace(",", " ").replace(".", ",")
        warnings.append(f"Salaire de base inférieur au SMIG ({smig_fr} TND par mois) : vérifiez s'il s'agit d'un temps partiel")
    return r["id"], old, dict(zip(_EMP_FIELDS, vals)), warnings


def _cfg_value(cur, cle):
    cur.execute("SELECT valeur FROM settings WHERE cle=%s", (cle,))
    r = cur.fetchone()
    return r["valeur"] if r else None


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

def _calc(s, rates: dict, emp: Optional[dict] = None):
    """One pay slip. ``emp``: the employee (family situation for the IRPP)."""
    from fiscal import calcul_irpp_mensuel
    brut = r3(D(s["salaire_base"]) + D(s["heures_sup"]) + D(s["primes"]) + D(s["indemnites"]) - D(s["absences"]))
    if brut < 0:
        raise HTTPException(400, "Brut négatif")
    cnss = r3(brut * rates["cnss_salarie"] / 100)
    manuel = bool(s.get("irpp_manuel")) or not rates["irpp_auto"]
    if manuel:
        irpp, css = r3(D(s.get("irpp"))), r3(D(s.get("css")))
    else:
        # bonuses (13th month, one-off premiums) are taxed by annual regularisation, not x 12
        k = calcul_irpp_mensuel(brut, cnss, bool((emp or {}).get("chef_famille")), int((emp or {}).get("nb_enfants") or 0),
                                rates["cfg"], exceptionnel_mois=D(s.get("primes") or 0))
        irpp, css = k["irpp"], k["css"]
    net = r3(brut - cnss - irpp - css - D(s["autres_retenues"]) - D(s["avances"]))
    if net < -EPS:
        raise HTTPException(400, f"Net à payer négatif ({net}) : réduisez les retenues ou l'avance déduite")
    pct = lambda k: r3(brut * rates[k] / 100)
    return {"brut": brut, "cnss_salarie": cnss, "irpp": irpp, "css": css, "net_a_payer": net,
            "cnss_patronal": pct("cnss_patronal"), "accident_travail": pct("accident_travail"),
            "tfp": pct("tfp"), "foprolos": pct("foprolos")}


class Preparer(BaseModel):
    periode: str


@router.post("/salaires/preparer", dependencies=[Depends(require_roles_decorator(ROLES))])
def preparer_mois(data: Preparer, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """One draft slip per active employee without one this month; outstanding advances deducted."""
    first, last = _periode(data.periode)
    _check(db, last, "La paie du mois")
    rates = _rates(db)
    n = 0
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
            e = {**e, "salaire_base": base}
            cur.execute("""SELECT COALESCE(SUM(montant - montant_deduit),0) AS m FROM avances_salaire WHERE employe_id=%s
                           AND statut='VALIDE' AND date_avance <= %s""", (e["id"], last))
            avances = D(cur.fetchone()["m"])
            s = {"salaire_base": e["salaire_base"], "heures_sup": 0, "primes": 0, "indemnites": 0, "absences": 0, "irpp": 0,
                 "css": 0, "autres_retenues": 0, "avances": 0}
            c0 = _calc(s, rates, e)
            s["avances"] = min(avances, max(Decimal(0), c0["net_a_payer"]))
            c = _calc(s, rates, e)
            numero = f"SAL-{data.periode}-{e['matricule']}"
            cur.execute("""INSERT INTO salaires (numero, employe_id, periode, salaire_base, avances, brut, cnss_salarie, irpp, css,
                               net_a_payer, cnss_patronal, accident_travail, tfp, foprolos, mode_paiement, created_by, notes)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                           ON CONFLICT (numero) DO NOTHING RETURNING id""",
                        (numero, e["id"], data.periode, e["salaire_base"], s["avances"], c["brut"], c["cnss_salarie"],
                         c["irpp"], c["css"], c["net_a_payer"], c["cnss_patronal"], c["accident_travail"], c["tfp"],
                         c["foprolos"], e["mode_paiement"], user.get("id"), note))
            if cur.fetchone():
                n += 1
    _audit(db, user, request, "PAIE_PREPAREE", None, data.periode, f"{n} fiche(s) préparée(s)")
    return {"preparees": n, **list_salaires(data.periode, db)}


@router.get("/salaires", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_salaires(periode: str, db=Depends(get_db)):
    rows = serialize(_rows(q(db, """SELECT s.*, e.matricule, e.nom || ' ' || COALESCE(e.prenom,'') AS employe_nom, e.poste,
                                           e.rib, t.nom AS compte_nom, e.chef_famille, e.nb_enfants,
                                           COALESCE((SELECT SUM(a.montant - a.montant_deduit) FROM avances_salaire a
                                                     WHERE a.employe_id = e.id AND a.statut='VALIDE'), 0) AS avances_disponibles
                                    FROM salaires s JOIN employes e ON e.id = s.employe_id
                                    LEFT JOIN comptes_tresorerie t ON t.id = s.compte_id
                                    WHERE s.periode=%s ORDER BY s.statut = 'ANNULE', e.nom""", (periode,))))
    act = [r for r in rows if r["statut"] != "ANNULE"]
    keys = ("brut", "cnss_salarie", "irpp", "css", "avances", "net_a_payer", "cnss_patronal", "accident_travail", "tfp", "foprolos")
    tot = {k: round(sum(float(r.get(k) or 0) for r in act), 3) for k in keys}
    tot["cout_total"] = round(tot["brut"] + tot["cnss_patronal"] + tot["accident_travail"] + tot["tfp"] + tot["foprolos"], 3)
    _first, last = _periode(periode)
    missing = _rows(q(db, """SELECT id, nom || ' ' || COALESCE(prenom,'') AS nom FROM employes e WHERE actif
                            AND COALESCE(e.date_embauche, %s) <= %s AND NOT EXISTS
                            (SELECT 1 FROM salaires s WHERE s.employe_id=e.id AND s.periode=%s AND s.statut <> 'ANNULE')""",
                      (last, last, periode)))
    return {"periode": periode, "salaires": rows, "totaux": tot, "employes_sans_fiche": serialize(missing),
            "taux": _taux_public(db)}


def _taux_public(db) -> dict:
    r = _rates(db)
    cfg = r["cfg"]
    out = {k: float(r[k]) for k in ("cnss_salarie", "cnss_patronal", "accident_travail", "tfp", "foprolos")}
    out["irpp_auto"] = r["irpp_auto"]
    for k, d in (("irpp_frais_pro_taux", "10"), ("irpp_frais_pro_plafond", "2000"), ("irpp_deduction_chef_famille", "300"),
                 ("irpp_deduction_enfant", "100"), ("css_taux", "0.5")):
        out[k] = float(D(cfg.get(k), d))
    return out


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


@router.put("/salaires/{sid}", dependencies=[Depends(require_roles_decorator(ROLES))])
def edit_salaire(sid: int, data: SalaireEdit, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    rates = _rates(db)
    with tx(db) as cur:
        cur.execute("SELECT * FROM salaires WHERE id=%s FOR UPDATE", (sid,))
        s = cur.fetchone()
        if not s or s["statut"] != "BROUILLON":
            raise HTTPException(409, "Seule une fiche brouillon se modifie")
        cur.execute("""SELECT COALESCE(SUM(montant - montant_deduit),0) AS m FROM avances_salaire WHERE employe_id=%s
                       AND statut='VALIDE'""", (s["employe_id"],))
        dispo = D(cur.fetchone()["m"])
        new = {**s, **{k: D(v) for k, v in data.dict(exclude={"notes", "avances", "salaire_base", "irpp", "css", "irpp_manuel"}).items()}}
        if data.irpp_manuel is not None:
            new["irpp_manuel"] = data.irpp_manuel
        elif data.irpp is not None and abs(D(data.irpp) - D(s["irpp"])) > EPS:
            new["irpp_manuel"] = True
        if data.irpp is not None:
            new["irpp"] = D(data.irpp)
        if data.css is not None:
            new["css"] = D(data.css)
        cur.execute("SELECT chef_famille, nb_enfants FROM employes WHERE id=%s", (s["employe_id"],))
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
        if any(D(new[k]) < 0 for k in ("heures_sup", "primes", "indemnites", "absences", "irpp", "css", "autres_retenues")):
            raise HTTPException(400, "Montants négatifs interdits")
        c = _calc(new, rates, emp)
        cur.execute("""UPDATE salaires SET salaire_base=%s, heures_sup=%s, primes=%s, indemnites=%s, absences=%s, irpp=%s,
                           css=%s, irpp_manuel=%s, autres_retenues=%s, avances=%s, brut=%s, cnss_salarie=%s, net_a_payer=%s,
                           cnss_patronal=%s, accident_travail=%s, tfp=%s, foprolos=%s, notes=COALESCE(%s, notes) WHERE id=%s""",
                    (new["salaire_base"], new["heures_sup"], new["primes"], new["indemnites"], new["absences"], c["irpp"],
                     c["css"], bool(new.get("irpp_manuel")), new["autres_retenues"], new["avances"], c["brut"], c["cnss_salarie"],
                     c["net_a_payer"], c["cnss_patronal"], c["accident_travail"], c["tfp"], c["foprolos"], data.notes, sid))
    keys = ("salaire_base", "heures_sup", "primes", "indemnites", "absences", "autres_retenues", "avances", "irpp", "css")
    after = {**{k: r3(D(new[k])) for k in keys if k not in ("irpp", "css")}, "irpp": c["irpp"], "css": c["css"]}
    changes = _diff({k: s[k] for k in keys}, after, {"salaire_base": "base", "heures_sup": "heures sup.",
                                                      "autres_retenues": "autres retenues"})
    if changes:
        _audit(db, user, request, "SALAIRE_UPDATE", sid, s["numero"], f"Fiche {s['numero']} : {changes} (net {c['net_a_payer']})")
    return {"ok": True, "irpp_manuel": bool(new.get("irpp_manuel")), **{k: float(v) for k, v in c.items()}}


class Valider(BaseModel):
    ids: List[int]


@router.post("/salaires/valider", dependencies=[Depends(require_roles_decorator(CHIEF))])
def valider(data: Valider, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Validate slips: they can't be edited any more; their advances are marked deducted."""
    n = 0
    with tx(db) as cur:
        for sid in data.ids:
            cur.execute("SELECT * FROM salaires WHERE id=%s FOR UPDATE", (sid,))
            s = cur.fetchone()
            if not s or s["statut"] != "BROUILLON":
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
    _audit(db, user, request, "PAIE_VALIDEE", None, None, f"{n} fiche(s) validée(s)")
    return {"validees": n}


class PayerSalaires(BaseModel):
    ids: List[int]
    mode: Optional[str] = None          # default: each employee's mode
    compte_id: Optional[int] = None
    date_paiement: Optional[date] = None
    reference: Optional[str] = None


@router.post("/salaires/payer", dependencies=[Depends(require_roles_decorator(ROLES))])
def payer(data: PayerSalaires, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    d = data.date_paiement or date.today()
    _check(db, d, "Le paiement des salaires")
    n, total = 0, Decimal(0)
    with tx(db) as cur:
        for sid in data.ids:
            cur.execute("SELECT * FROM salaires WHERE id=%s FOR UPDATE", (sid,))
            s = cur.fetchone()
            if not s or s["statut"] != "VALIDE":
                continue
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
    _audit(db, user, request, "PAIE_PAYEE", None, None, f"{n} salaire(s) payé(s), {r3(total)} TND")
    return {"payes": n, "total": float(r3(total))}


@router.post("/salaires/{sid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF))])
def annuler_salaire(sid: int, data: Motif, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Cancel a slip (a paid one is reversed in the treasury); its advances become due again."""
    s = q(db, "SELECT * FROM salaires WHERE id=%s", (sid,), fetch_one=True)
    if not s or s["statut"] == "ANNULE":
        raise HTTPException(409, "Fiche introuvable ou déjà annulée")
    _check(db, s["date_paiement"] or date.today(), "La fiche")
    with tx(db) as cur:
        cur.execute("SELECT avance_id, montant FROM avances_deductions WHERE salaire_id=%s", (sid,))
        for x in cur.fetchall():
            cur.execute("UPDATE avances_salaire SET montant_deduit = montant_deduit - %s WHERE id=%s", (x["montant"], x["avance_id"]))
        cur.execute("DELETE FROM avances_deductions WHERE salaire_id=%s", (sid,))
        cur.execute("UPDATE salaires SET statut='ANNULE', notes=COALESCE(notes,'') || %s, numero = numero || '-A' || id WHERE id=%s",
                    (f"\n[ANNULÉE] {data.motif}", sid))
    _audit(db, user, request, "SALAIRE_ANNULE", sid, s["numero"], data.motif)
    return {"ok": True}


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
    cfg, so = _load_cfg(db)
    ts, tp = _taux(db)
    co = _pdf_colors(cfg)
    W, H = A4
    buf = io.BytesIO()
    now = datetime.now().strftime("%d/%m/%Y")
    c = rl_canvas.Canvas(buf, pagesize=A4)
    draw_header(c, W, H, colors, f"FICHE DE PAIE {s['periode']}", s["numero"], now, cfg=cfg)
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
            ("SALAIRE BRUT", s["brut"], "="), (f"CNSS salarié ({float(ts):g} %)", s["cnss_salarie"], "−"),
            ("IRPP", s["irpp"], "−"), ("CSS (contribution sociale de solidarité)", s.get("css") or 0, "−"),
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
    c.drawString(15 * mm, y, f"Charges patronales : CNSS ({float(tp):g} %) {float(s['cnss_patronal']):.3f} · accident du travail "
                             f"{float(s.get('accident_travail') or 0):.3f} · TFP {float(s.get('tfp') or 0):.3f} · FOPROLOS "
                             f"{float(s.get('foprolos') or 0):.3f} TND — coût employeur {float(s['brut']) + patr:.3f} TND")
    y -= 6 * mm
    c.drawString(15 * mm, y, "Net à payer en lettres : " + montant_en_toutes_lettres_fr(float(s["net_a_payer"] or 0)))
    y -= 6 * mm
    if s["statut"] == "PAYE":
        mode = {"ESPECES": "espèces", "VIREMENT": "virement", "CHEQUE": "chèque"}.get(s.get("mode_paiement") or "",
                                                                                   (s.get("mode_paiement") or "").lower())
        c.drawString(15 * mm, y, f"Payé le {_fr_date(s['date_paiement'])} par {mode}"
                                 + (f" (réf. {s['reference']})" if s.get("reference") else ""))
    c.drawString(W - 80 * mm, y - 18 * mm, "Signature de l'employé")
    c.drawString(15 * mm, y - 18 * mm, "Cachet de l'employeur")
    draw_footer(c, W, colors, s["numero"], now, so["nom"], so["tag"], so["addr"], so["ville"], so["web"], so["mf"], so["pied"], cfg=cfg)
    c.save()
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{s["numero"]}.pdf"'})



# ════════════════════════════════════════════════════════════════
#  Déclaration trimestrielle des salaires à la CNSS
# ════════════════════════════════════════════════════════════════
MOIS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre",
           "novembre", "décembre"]


def _cnss_declaration(db, annee: int, trimestre: int) -> dict:
    """The quarter's validated or paid slips per employee: gross pay of each month, total, and the
    contributions due to the CNSS (employee + employer + work accident). TFP and FOPROLOS are paid
    to the tax office, not to the CNSS: they are not in this declaration."""
    if trimestre not in (1, 2, 3, 4) or not (2000 <= annee <= 2100):
        raise HTTPException(400, "Trimestre invalide (1 à 4)")
    mois = [f"{annee}-{m:02d}" for m in range(3 * trimestre - 2, 3 * trimestre + 1)]
    rows = q(db, """
        SELECT s.employe_id, s.periode, s.brut, s.cnss_salarie, s.cnss_patronal, s.accident_travail,
               COALESCE(s.emp_matricule, e.matricule) AS matricule,
               COALESCE(s.emp_nom, trim(e.nom || ' ' || COALESCE(e.prenom, ''))) AS nom,
               COALESCE(NULLIF(s.emp_cnss, ''), e.cnss) AS cnss, COALESCE(NULLIF(s.emp_cin, ''), e.cin) AS cin
        FROM salaires s JOIN employes e ON e.id = s.employe_id
        WHERE s.periode = ANY(%s) AND s.statut IN ('VALIDE', 'PAYE')
        ORDER BY 8, s.periode""", (mois,)) or []
    par = {}
    for r in rows:
        x = par.setdefault(r["employe_id"], {"matricule": r["matricule"], "nom": r["nom"], "cnss": r["cnss"], "cin": r["cin"],
                                             "brut_mois": [0.0, 0.0, 0.0], "cnss_salarie": D(0), "cnss_patronal": D(0),
                                             "accident_travail": D(0)})
        x["brut_mois"][mois.index(r["periode"])] = float(r["brut"] or 0)
        for k in ("cnss_salarie", "cnss_patronal", "accident_travail"):
            x[k] += D(r[k] or 0)
        x["cnss"] = x["cnss"] or r["cnss"]
    lignes = []
    for x in par.values():
        tot = sum(x["brut_mois"])
        lignes.append({**x, "brut_trimestre": round(tot, 3), "cnss_salarie": float(x["cnss_salarie"]),
                       "cnss_patronal": float(x["cnss_patronal"]), "accident_travail": float(x["accident_travail"]),
                       "cotisations": float(x["cnss_salarie"] + x["cnss_patronal"] + x["accident_travail"])})
    lignes.sort(key=lambda l: (l["nom"] or "").casefold())
    keys = ("brut_trimestre", "cnss_salarie", "cnss_patronal", "accident_travail", "cotisations")
    totaux = {k: round(sum(l[k] for l in lignes), 3) for k in keys}
    totaux["brut_mois"] = [round(sum(l["brut_mois"][i] for l in lignes), 3) for i in range(3)]
    alertes = []
    sans = [l["nom"] for l in lignes if not (l.get("cnss") or "").strip()]
    if sans:
        alertes.append(f"N° CNSS manquant pour : {', '.join(sans)} (fiche employé)")
    brouillons = int((q(db, "SELECT COUNT(*) AS n FROM salaires WHERE periode = ANY(%s) AND statut='BROUILLON'",
                        (mois,), fetch_one=True) or {}).get("n") or 0)
    if brouillons:
        alertes.append(f"{brouillons} fiche(s) de paie du trimestre encore en brouillon : validez-les pour les déclarer")
    cfg = get_all_settings(db)
    if not str(cfg.get("cnss_numero_employeur") or "").strip():
        alertes.append("Numéro d'affiliation employeur CNSS non renseigné (Paramètres › Paie)")
    fin = date(annee + (trimestre == 4), (3 * trimestre) % 12 + 1, 15)
    return {"annee": annee, "trimestre": trimestre, "mois": mois,
            "mois_libelles": [MOIS_FR[int(m[5:]) - 1] for m in mois],
            "employeur": {"nom": cfg.get("societe_nom") or "", "matricule_fiscal": cfg.get("societe_mf") or "",
                          "numero_cnss": str(cfg.get("cnss_numero_employeur") or "").strip()},
            "lignes": lignes, "totaux": totaux, "alertes": alertes, "echeance": fin.isoformat(),
            "taux": {k: float(v) for k, v in zip(("cnss_salarie", "cnss_patronal"), _taux(db))}}


@router.get("/cnss", dependencies=[Depends(require_roles_decorator(ROLES))])
def cnss_declaration(annee: int, trimestre: int, db=Depends(get_db)):
    return _cnss_declaration(db, annee, trimestre)


@router.get("/cnss/xlsx", dependencies=[Depends(require_roles_decorator(ROLES))])
def cnss_declaration_xlsx(annee: int, trimestre: int, db=Depends(get_db)):
    """The declaration as an Excel sheet, to copy into the CNSS form or send to the accountant."""
    import openpyxl
    from openpyxl.styles import Font
    d = _cnss_declaration(db, annee, trimestre)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = f"CNSS T{trimestre} {annee}"
    emp = d["employeur"]
    ws.append([f"Déclaration trimestrielle des salaires — T{trimestre} {annee}"])
    ws["A1"].font = Font(bold=True, size=13)
    ws.append(["Employeur", emp["nom"], "N° employeur CNSS", emp["numero_cnss"] or "—", "Matricule fiscal", emp["matricule_fiscal"]])
    ws.append([])
    head = ["N° assuré CNSS", "Nom et prénom", "CIN", "Matricule"] + [f"Brut {m}" for m in d["mois_libelles"]] + \
           ["Brut du trimestre", "CNSS salarié", "CNSS patronale", "Accident du travail", "Total cotisations"]
    ws.append(head)
    for c in ws[4]:
        c.font = Font(bold=True)
    for l in d["lignes"]:
        ws.append([l["cnss"] or "", l["nom"], l["cin"] or "", l["matricule"]] + l["brut_mois"] +
                  [l["brut_trimestre"], l["cnss_salarie"], l["cnss_patronal"], l["accident_travail"], l["cotisations"]])
    t = d["totaux"]
    ws.append(["", "TOTAL", "", ""] + t["brut_mois"] + [t["brut_trimestre"], t["cnss_salarie"], t["cnss_patronal"],
                                                        t["accident_travail"], t["cotisations"]])
    for c in ws[ws.max_row]:
        c.font = Font(bold=True)
    for row in ws.iter_rows(min_row=5, min_col=5):
        for c in row:
            c.number_format = "#,##0.000"
    for i, w in enumerate([16, 28, 12, 12, 14, 14, 14, 16, 14, 14, 16, 16], start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(i)].width = w
    if d["alertes"]:
        ws.append([])
        for a in d["alertes"]:
            ws.append(["⚠ " + a])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f'attachment; filename="cnss-T{trimestre}-{annee}.xlsx"'})


@router.get("/cnss/pdf")
def cnss_declaration_pdf(annee: int, trimestre: int, user=Depends(get_pdf_user), db=Depends(get_db)):
    if (user or {}).get("role") not in ROLES:
        raise HTTPException(403, "Accès réservé")
    from reportlab.lib.pagesizes import landscape
    from routes.devis import _fr_date
    d = _cnss_declaration(db, annee, trimestre)
    W, H = landscape(A4)
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=(W, H))
    c.setTitle(f"Déclaration CNSS T{trimestre} {annee}")
    emp = d["employeur"]

    def head(y):
        c.setFont("Helvetica-Bold", 14)
        c.drawString(12 * mm, y, f"Déclaration trimestrielle des salaires — {trimestre}e trimestre {annee}")
        c.setFont("Helvetica", 9)
        c.drawString(12 * mm, y - 6 * mm, f"Employeur : {emp['nom']}   ·   N° employeur CNSS : {emp['numero_cnss'] or '—'}"
                                          f"   ·   Matricule fiscal : {emp['matricule_fiscal'] or '—'}")
        c.drawString(12 * mm, y - 11 * mm, f"À déposer et payer au plus tard le {_fr_date(d['echeance'])}")
        return y - 20 * mm

    cols = [12, 42, 98, 120, 145, 170, 195, 222, 244, 264]   # mm
    labels = ["N° CNSS", "Nom et prénom", "CIN"] + [m.capitalize() for m in d["mois_libelles"]] + \
             ["Brut trim.", "CNSS sal.", "CNSS patr.", "Acc. trav."]

    def table_head(y):
        c.setFillColor(colors.HexColor("#1F4E79")); c.rect(10 * mm, y - 2 * mm, W - 20 * mm, 7 * mm, fill=1, stroke=0)
        c.setFillColor(colors.white); c.setFont("Helvetica-Bold", 8)
        for x, lb in zip(cols, labels):
            c.drawString(x * mm, y, lb)
        c.setFillColor(colors.black)
        return y - 7 * mm

    def num(v):
        return f"{float(v):,.3f}".replace(",", " ").replace(".", ",")

    y = table_head(head(H - 15 * mm))
    c.setFont("Helvetica", 8)
    for l in d["lignes"]:
        if y < 25 * mm:
            c.showPage(); y = table_head(head(H - 15 * mm)); c.setFont("Helvetica", 8)
        vals = [l["cnss"] or "—", (l["nom"] or "")[:32], l["cin"] or ""] + [num(v) for v in l["brut_mois"]] + \
               [num(l["brut_trimestre"]), num(l["cnss_salarie"]), num(l["cnss_patronal"]), num(l["accident_travail"])]
        for x, v in zip(cols, vals):
            c.drawString(x * mm, y, str(v))
        c.setStrokeColor(colors.HexColor("#DDDDDD")); c.line(10 * mm, y - 2 * mm, W - 10 * mm, y - 2 * mm)
        y -= 6 * mm
    t = d["totaux"]
    c.setFont("Helvetica-Bold", 8)
    vals = ["", f"TOTAL ({len(d['lignes'])} salarié(s))", ""] + [num(v) for v in t["brut_mois"]] + \
           [num(t["brut_trimestre"]), num(t["cnss_salarie"]), num(t["cnss_patronal"]), num(t["accident_travail"])]
    for x, v in zip(cols, vals):
        c.drawString(x * mm, y, str(v))
    y -= 10 * mm
    c.setFont("Helvetica-Bold", 11)
    c.drawString(12 * mm, y, f"Total des cotisations dues à la CNSS : {num(t['cotisations'])} TND")
    c.setFont("Helvetica", 8)
    for a in d["alertes"]:
        y -= 5 * mm
        c.setFillColor(colors.HexColor("#B00020")); c.drawString(12 * mm, y, "! " + a)
    c.setFillColor(colors.black)
    c.drawString(W - 80 * mm, 15 * mm, "Cachet et signature de l'employeur")
    c.save()
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="cnss-T{trimestre}-{annee}.pdf"'})
