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

The CNSS rates are settings and IRPP is typed per slip: the legal scale (IRPP, CSS,
family deductions…) must be confirmed with the accountant before it is computed here.
"""
import io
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


@router.get("/employes", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_employes(db=Depends(get_db)):
    return serialize(_rows(q(db, """SELECT e.*, o.nom || ' ' || COALESCE(o.prenom,'') AS operateur_nom,
                                           COALESCE((SELECT SUM(a.montant - a.montant_deduit) FROM avances_salaire a
                                                     WHERE a.employe_id = e.id AND a.statut='VALIDE'), 0) AS avances_en_cours
                                    FROM employes e LEFT JOIN operateurs o ON o.id = e.operateur_id
                                    ORDER BY e.actif DESC, e.nom, e.prenom""")))


def _save_employe(cur, data: EmployeIn, eid=None):
    mode = (data.mode_paiement or "VIREMENT").upper()
    if mode not in MODES:
        raise HTTPException(400, "Mode de paiement invalide")
    if D(data.salaire_base) < 0:
        raise HTTPException(400, "Salaire de base invalide")
    mat = (data.matricule or "").strip()
    if not mat:
        cur.execute("SELECT COUNT(*) + 1 AS n FROM employes")
        mat = f"EMP-{int(cur.fetchone()['n']):03d}"
    vals = (mat, data.nom.strip(), data.prenom, data.poste, data.operateur_id, data.cin, data.cnss, data.date_embauche,
            r3(D(data.salaire_base)), mode, data.rib, data.actif)
    if eid:
        cur.execute("""UPDATE employes SET matricule=%s, nom=%s, prenom=%s, poste=%s, operateur_id=%s, cin=%s, cnss=%s,
                           date_embauche=%s, salaire_base=%s, mode_paiement=%s, rib=%s, actif=%s WHERE id=%s RETURNING id""",
                    vals + (eid,))
    else:
        cur.execute("""INSERT INTO employes (matricule, nom, prenom, poste, operateur_id, cin, cnss, date_embauche, salaire_base,
                           mode_paiement, rib, actif) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""", vals)
    r = cur.fetchone()
    if not r:
        raise HTTPException(404, "Employé introuvable")
    return r["id"]


@router.post("/employes", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
def create_employe(data: EmployeIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    with tx(db) as cur:
        eid = _save_employe(cur, data)
    _audit(db, user, request, "EMPLOYE_CREATE", eid, data.matricule, f"{data.nom} {data.prenom or ''}")
    return {"id": eid}


@router.put("/employes/{eid}", dependencies=[Depends(require_roles_decorator(CHIEF))])
def update_employe(eid: int, data: EmployeIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    with tx(db) as cur:
        _save_employe(cur, data, eid)
    _audit(db, user, request, "EMPLOYE_UPDATE", eid, data.matricule, "Modifié")
    return {"ok": True}


@router.post("/employes/depuis-operateurs", dependencies=[Depends(require_roles_decorator(CHIEF))])
def import_operateurs(request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Create an employee for each active operator not linked yet (salary to fill in)."""
    n = 0
    with tx(db) as cur:
        cur.execute("""SELECT o.* FROM operateurs o WHERE COALESCE(o.actif, TRUE)
                       AND NOT EXISTS (SELECT 1 FROM employes e WHERE e.operateur_id = o.id) ORDER BY o.id""")
        for o in cur.fetchall():
            _save_employe(cur, EmployeIn(nom=o["nom"], prenom=o.get("prenom"), poste=o.get("specialite"), operateur_id=o["id"]))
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

def _calc(s, taux_s, taux_p):
    brut = r3(D(s["salaire_base"]) + D(s["heures_sup"]) + D(s["primes"]) + D(s["indemnites"]) - D(s["absences"]))
    if brut < 0:
        raise HTTPException(400, "Brut négatif")
    cnss = r3(brut * taux_s / 100)
    net = r3(brut - cnss - D(s["irpp"]) - D(s["autres_retenues"]) - D(s["avances"]))
    if net < -EPS:
        raise HTTPException(400, f"Net à payer négatif ({net}) : réduisez les retenues ou l'avance déduite")
    return {"brut": brut, "cnss_salarie": cnss, "net_a_payer": net, "cnss_patronal": r3(brut * taux_p / 100)}


class Preparer(BaseModel):
    periode: str


@router.post("/salaires/preparer", dependencies=[Depends(require_roles_decorator(ROLES))])
def preparer_mois(data: Preparer, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """One draft slip per active employee without one this month; outstanding advances deducted."""
    first, last = _periode(data.periode)
    _check(db, last, "La paie du mois")
    ts, tp = _taux(db)
    n = 0
    with tx(db) as cur:
        cur.execute("""SELECT e.* FROM employes e WHERE e.actif AND NOT EXISTS
                       (SELECT 1 FROM salaires s WHERE s.employe_id = e.id AND s.periode = %s AND s.statut <> 'ANNULE')
                       ORDER BY e.nom""", (data.periode,))
        for e in cur.fetchall():
            cur.execute("""SELECT COALESCE(SUM(montant - montant_deduit),0) AS m FROM avances_salaire WHERE employe_id=%s
                           AND statut='VALIDE' AND date_avance <= %s""", (e["id"], last))
            avances = D(cur.fetchone()["m"])
            s = {"salaire_base": e["salaire_base"], "heures_sup": 0, "primes": 0, "indemnites": 0, "absences": 0, "irpp": 0,
                 "autres_retenues": 0, "avances": 0}
            c0 = _calc(s, ts, tp)
            s["avances"] = min(avances, max(Decimal(0), c0["net_a_payer"]))
            c = _calc(s, ts, tp)
            numero = f"SAL-{data.periode}-{e['matricule']}"
            cur.execute("""INSERT INTO salaires (numero, employe_id, periode, salaire_base, avances, brut, cnss_salarie, net_a_payer,
                               cnss_patronal, mode_paiement, created_by) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                           ON CONFLICT (numero) DO NOTHING RETURNING id""",
                        (numero, e["id"], data.periode, e["salaire_base"], s["avances"], c["brut"], c["cnss_salarie"],
                         c["net_a_payer"], c["cnss_patronal"], e["mode_paiement"], user.get("id")))
            if cur.fetchone():
                n += 1
    _audit(db, user, request, "PAIE_PREPAREE", None, data.periode, f"{n} fiche(s) préparée(s)")
    return {"preparees": n, **list_salaires(data.periode, db)}


@router.get("/salaires", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_salaires(periode: str, db=Depends(get_db)):
    rows = serialize(_rows(q(db, """SELECT s.*, e.matricule, e.nom || ' ' || COALESCE(e.prenom,'') AS employe_nom, e.poste,
                                           e.rib, t.nom AS compte_nom,
                                           COALESCE((SELECT SUM(a.montant - a.montant_deduit) FROM avances_salaire a
                                                     WHERE a.employe_id = e.id AND a.statut='VALIDE'), 0) AS avances_disponibles
                                    FROM salaires s JOIN employes e ON e.id = s.employe_id
                                    LEFT JOIN comptes_tresorerie t ON t.id = s.compte_id
                                    WHERE s.periode=%s ORDER BY s.statut = 'ANNULE', e.nom""", (periode,))))
    act = [r for r in rows if r["statut"] != "ANNULE"]
    keys = ("brut", "cnss_salarie", "irpp", "avances", "net_a_payer", "cnss_patronal")
    tot = {k: round(sum(float(r[k]) for r in act), 3) for k in keys}
    tot["cout_total"] = round(tot["brut"] + tot["cnss_patronal"], 3)
    missing = _rows(q(db, """SELECT id, nom || ' ' || COALESCE(prenom,'') AS nom FROM employes e WHERE actif AND NOT EXISTS
                            (SELECT 1 FROM salaires s WHERE s.employe_id=e.id AND s.periode=%s AND s.statut <> 'ANNULE')""", (periode,)))
    return {"periode": periode, "salaires": rows, "totaux": tot, "employes_sans_fiche": serialize(missing),
            "taux": {k: float(v) for k, v in zip(("cnss_salarie", "cnss_patronal"), _taux(db))}}


class SalaireEdit(BaseModel):
    heures_sup: float = 0
    primes: float = 0
    indemnites: float = 0
    absences: float = 0
    irpp: float = 0
    autres_retenues: float = 0
    avances: Optional[float] = None
    salaire_base: Optional[float] = None
    notes: Optional[str] = None


@router.put("/salaires/{sid}", dependencies=[Depends(require_roles_decorator(ROLES))])
def edit_salaire(sid: int, data: SalaireEdit, db=Depends(get_db)):
    ts, tp = _taux(db)
    with tx(db) as cur:
        cur.execute("SELECT * FROM salaires WHERE id=%s FOR UPDATE", (sid,))
        s = cur.fetchone()
        if not s or s["statut"] != "BROUILLON":
            raise HTTPException(409, "Seule une fiche brouillon se modifie")
        cur.execute("""SELECT COALESCE(SUM(montant - montant_deduit),0) AS m FROM avances_salaire WHERE employe_id=%s
                       AND statut='VALIDE'""", (s["employe_id"],))
        dispo = D(cur.fetchone()["m"])
        new = {**s, **{k: D(v) for k, v in data.dict(exclude={"notes", "avances", "salaire_base"}).items()}}
        if data.salaire_base is not None:
            new["salaire_base"] = D(data.salaire_base)
        if data.avances is not None:
            if D(data.avances) < 0 or D(data.avances) > dispo + EPS:
                raise HTTPException(409, f"Avance déduite ≤ avances en cours ({dispo})")
            new["avances"] = D(data.avances)
        if any(D(new[k]) < 0 for k in ("heures_sup", "primes", "indemnites", "absences", "irpp", "autres_retenues")):
            raise HTTPException(400, "Montants négatifs interdits")
        c = _calc(new, ts, tp)
        cur.execute("""UPDATE salaires SET salaire_base=%s, heures_sup=%s, primes=%s, indemnites=%s, absences=%s, irpp=%s,
                           autres_retenues=%s, avances=%s, brut=%s, cnss_salarie=%s, net_a_payer=%s, cnss_patronal=%s,
                           notes=COALESCE(%s, notes) WHERE id=%s""",
                    (new["salaire_base"], new["heures_sup"], new["primes"], new["indemnites"], new["absences"], new["irpp"],
                     new["autres_retenues"], new["avances"], c["brut"], c["cnss_salarie"], c["net_a_payer"], c["cnss_patronal"],
                     data.notes, sid))
    return {"ok": True, **{k: float(v) for k, v in c.items()}}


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
            cur.execute("UPDATE salaires SET statut='VALIDE' WHERE id=%s", (sid,))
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
    from routes.devis import _load_cfg, _pdf_colors
    from routes.facture import draw_header, draw_footer, montant_en_toutes_lettres_fr
    s = q(db, """SELECT s.*, e.* , s.id AS sid, s.notes AS s_notes FROM salaires s JOIN employes e ON e.id = s.employe_id
                 WHERE s.id=%s""", (sid,), fetch_one=True)
    if not s:
        raise HTTPException(404, "Fiche introuvable")
    cfg, so = _load_cfg(db)
    ts, tp = _taux(db)
    co = _pdf_colors()
    W, H = A4
    buf = io.BytesIO()
    now = datetime.now().strftime("%d / %m / %Y")
    c = rl_canvas.Canvas(buf, pagesize=A4)
    draw_header(c, W, H, colors, f"FICHE DE PAIE {s['periode']}", s["numero"], now)
    y = H - 62 * mm
    info = [("Employé", f"{s['nom']} {s.get('prenom') or ''}"), ("Matricule", s["matricule"]), ("Poste", s.get("poste") or "—"),
            ("CIN", s.get("cin") or "—"), ("N° CNSS", s.get("cnss") or "—"),
            ("Date d'embauche", str(s.get("date_embauche") or "—")[:10])]
    for i, (k, v) in enumerate(info):
        x = 15 * mm + (i % 2) * 95 * mm
        yy = y - (i // 2) * 6 * mm
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8); c.drawString(x, yy, k)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9); c.drawString(x + 32 * mm, yy, str(v)[:40])
    y -= 26 * mm
    rows = [("Salaire de base", s["salaire_base"], ""), ("Heures supplémentaires", s["heures_sup"], "+"),
            ("Primes", s["primes"], "+"), ("Indemnités", s["indemnites"], "+"), ("Absences", s["absences"], "−"),
            ("SALAIRE BRUT", s["brut"], "="), (f"CNSS salarié ({float(ts):g} %)", s["cnss_salarie"], "−"),
            ("IRPP", s["irpp"], "−"), ("Autres retenues", s["autres_retenues"], "−"), ("Avances sur salaire", s["avances"], "−"),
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
    c.drawString(15 * mm, y, f"Charge patronale CNSS ({float(tp):g} %) : {float(s['cnss_patronal']):.3f} TND — coût employeur "
                             f"{float(s['brut']) + float(s['cnss_patronal']):.3f} TND")
    y -= 6 * mm
    c.drawString(15 * mm, y, "Net à payer en lettres : " + montant_en_toutes_lettres_fr(float(s["net_a_payer"] or 0)))
    y -= 6 * mm
    if s["statut"] == "PAYE":
        c.drawString(15 * mm, y, f"Payé le {str(s['date_paiement'])[:10]} par {s['mode_paiement'].lower()}"
                                 + (f" (réf. {s['reference']})" if s.get("reference") else ""))
    c.drawString(W - 80 * mm, y - 18 * mm, "Signature de l'employé")
    c.drawString(15 * mm, y - 18 * mm, "Cachet de l'employeur")
    draw_footer(c, W, colors, s["numero"], now, so["nom"], so["tag"], so["addr"], so["ville"], so["web"], so["mf"], so["pied"])
    c.save()
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{s["numero"]}.pdf"'})
