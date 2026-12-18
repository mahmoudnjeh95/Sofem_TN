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
import json
import re
import logging
from datetime import date
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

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

class EnfantIn(BaseModel):
    prenom: str
    date_naissance: Optional[date] = None
    etudiant_non_boursier: bool = False
    handicape: bool = False
    a_charge: bool = True
    date_fin_charge: Optional[date] = None


class EmployeIn(BaseModel):
    matricule: Optional[str] = None
    nom: str
    prenom: Optional[str] = None
    poste: Optional[str] = None
    operateur_id: Optional[int] = None
    cin: Optional[str] = None                # compatibility: a CIN number (type_piece CIN)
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
    # P1.1 master data (an update that does not send a field keeps it)
    type_piece: Optional[str] = None         # CIN | PASSEPORT | CARTE_SEJOUR
    numero_piece: Optional[str] = None
    nationalite: Optional[str] = None
    date_naissance: Optional[date] = None
    lieu_naissance: Optional[str] = None
    sexe: Optional[str] = None
    adresse: Optional[str] = None
    ville: Optional[str] = None
    code_postal: Optional[str] = None
    situation_familiale: Optional[str] = None
    parents_a_charge: Optional[int] = None
    categorie: Optional[str] = None
    echelon: Optional[str] = None
    qualification: Optional[str] = None
    convention_collective: Optional[str] = None
    centre_cout: Optional[str] = None
    departement: Optional[str] = None
    banque: Optional[str] = None
    banque_id: Optional[int] = None          # the bank chosen in Paramètres financiers › Banques
    date_sortie: Optional[date] = None
    motif_sortie: Optional[str] = None
    type_contrat: Optional[str] = None
    date_fin_contrat: Optional[date] = None
    enfants: Optional[List[EnfantIn]] = None  # None: children unchanged; a list replaces them


@router.get("/employes", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_employes(db=Depends(get_db)):
    return serialize(_rows(q(db, """SELECT e.*, o.nom || ' ' || COALESCE(o.prenom,'') AS operateur_nom,
                                           COALESCE((SELECT SUM(a.montant - a.montant_deduit) FROM avances_salaire a
                                                     WHERE a.employe_id = e.id AND a.statut='VALIDE'), 0) AS avances_en_cours,
                                           COALESCE((SELECT json_agg(json_build_object('prenom', k.prenom,
                                                        'date_naissance', k.date_naissance, 'etudiant_non_boursier',
                                                        k.etudiant_non_boursier, 'handicape', k.handicape, 'a_charge', k.a_charge,
                                                        'date_fin_charge', k.date_fin_charge) ORDER BY k.date_naissance NULLS LAST, k.id)
                                                     FROM employe_enfants k WHERE k.employe_id = e.id), '[]'::json) AS enfants
                                    FROM employes e LEFT JOIN operateurs o ON o.id = e.operateur_id
                                    ORDER BY e.actif DESC, e.nom, e.prenom""")))


_EMP_FIELDS = ("matricule", "nom", "prenom", "poste", "operateur_id", "cin", "cnss", "date_embauche", "salaire_base",
               "mode_paiement", "rib", "actif", "chef_famille", "nb_enfants", "regime_horaire", "taux_temps_partiel")
# P1.1 master data: kept as they are when an update does not send them
_EMP_EXTRA = ("type_piece", "numero_piece", "nationalite", "date_naissance", "lieu_naissance", "sexe", "adresse", "ville",
              "code_postal", "situation_familiale", "parents_a_charge", "categorie", "echelon", "qualification",
              "convention_collective", "centre_cout", "departement", "banque", "banque_id", "date_sortie", "motif_sortie",
              "type_contrat", "date_fin_contrat")
_EMP_LABELS = {"salaire_base": "salaire de base", "mode_paiement": "mode de paiement", "rib": "RIB", "cin": "CIN",
               "cnss": "n° CNSS", "operateur_id": "opérateur", "date_embauche": "date d'embauche",
               "chef_famille": "chef de famille", "nb_enfants": "enfants", "regime_horaire": "régime horaire",
               "taux_temps_partiel": "taux de temps partiel", "type_piece": "pièce d'identité",
               "numero_piece": "n° de pièce", "situation_familiale": "situation familiale",
               "parents_a_charge": "parents à charge", "date_sortie": "date de sortie", "motif_sortie": "motif de sortie",
               "type_contrat": "type de contrat", "date_fin_contrat": "fin de contrat", "centre_cout": "centre de coût",
               "banque_id": "banque (liste)"}
TYPES_PIECE = ("CIN", "PASSEPORT", "CARTE_SEJOUR")
SITUATIONS = ("CELIBATAIRE", "MARIE", "DIVORCE", "VEUF")
TYPES_CONTRAT = ("CDI", "CDD", "CIVP", "KARAMA", "APPRENTISSAGE", "STAGIAIRE", "AUTRE")
MOTIFS_SORTIE = ("DEMISSION", "LICENCIEMENT_ECO", "LICENCIEMENT_FAUTE_GRAVE", "LICENCIEMENT_AUTRE", "FIN_CDD", "FIN_ESSAI",
                 "RETRAITE", "DECES", "RUPTURE_AMIABLE")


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


def _piece(type_piece, numero):
    """(type, number) of the identity document, validated (P1.1): a CIN is 8 digits, a passport or a
    residence card 5 to 20 letters and digits."""
    t = (type_piece or "CIN").strip().upper()
    if t not in TYPES_PIECE:
        raise HTTPException(400, "Pièce d'identité : CIN, PASSEPORT ou CARTE_SEJOUR")
    if t == "CIN":
        n = _digits(numero) or None
        if n and not re.fullmatch(r"\d{8}", n):
            raise HTTPException(400, "CIN invalide : 8 chiffres attendus")
    else:
        n = re.sub(r"[\s\-]", "", str(numero or "")).upper() or None
        if n and not re.fullmatch(r"[A-Z0-9]{5,20}", n):
            raise HTTPException(400, "N° de passeport / carte de séjour invalide : 5 à 20 lettres ou chiffres")
    return t, n


def _txt(v, size):
    v = (str(v).strip() if v is not None else "") or None
    return v[:size] if v else None


def _extra_fields(data: EmployeIn, old) -> dict:
    """The P1.1 fields to store: the ones sent, validated; the others kept from ``old``."""
    sent = data.model_fields_set
    out = {k: (old or {}).get(k) for k in _EMP_EXTRA}
    if not old:
        out.update({"type_piece": "CIN", "nationalite": "Tunisienne", "parents_a_charge": 0})
    # identity document: numero_piece/type_piece, or the legacy ``cin`` field
    if "numero_piece" in sent or "type_piece" in sent:
        t, n = _piece(data.type_piece if "type_piece" in sent else out.get("type_piece"),
                      data.numero_piece if "numero_piece" in sent else out.get("numero_piece"))
        out["type_piece"], out["numero_piece"] = t, n
    elif "cin" in sent or not old:
        _t, n = _piece("CIN", data.cin)
        out["type_piece"], out["numero_piece"] = "CIN", n
    for k, size in (("nationalite", 60), ("lieu_naissance", 120), ("adresse", 500), ("ville", 120), ("code_postal", 10),
                    ("categorie", 60), ("echelon", 30), ("qualification", 120), ("convention_collective", 120),
                    ("centre_cout", 60), ("departement", 80), ("banque", 120)):
        if k in sent:
            out[k] = _txt(getattr(data, k), size)
    for k in ("date_naissance", "date_sortie", "date_fin_contrat"):
        if k in sent:
            out[k] = getattr(data, k)
    for k, allowed, msg in (("sexe", ("M", "F"), "Sexe : M ou F"),
                            ("situation_familiale", SITUATIONS, "Situation familiale : " + ", ".join(SITUATIONS)),
                            ("type_contrat", TYPES_CONTRAT, "Type de contrat : " + ", ".join(TYPES_CONTRAT)),
                            ("motif_sortie", MOTIFS_SORTIE, "Motif de sortie : " + ", ".join(MOTIFS_SORTIE))):
        if k in sent:
            v = (getattr(data, k) or "").strip().upper() or None
            if v and v not in allowed:
                raise HTTPException(400, msg)
            out[k] = v
    if "parents_a_charge" in sent:
        n = int(data.parents_a_charge or 0)
        if not 0 <= n <= 2:
            raise HTTPException(400, "Parents à charge : 0, 1 ou 2")
        out["parents_a_charge"] = n
    if out.get("date_naissance") and out["date_naissance"] > date.today():
        raise HTTPException(400, "Date de naissance dans le futur")
    emb = data.date_embauche if ("date_embauche" in sent or not old) else (old or {}).get("date_embauche")
    if out.get("date_sortie") and emb and out["date_sortie"] < emb:
        raise HTTPException(400, "Date de sortie antérieure à la date d'embauche")
    if "type_contrat" in sent and out.get("type_contrat") != "CDD" and "date_fin_contrat" not in sent:
        out["date_fin_contrat"] = None
    return out


def _child_counts(a_charge, naissance, fin_charge, ref) -> bool:
    """A child is counted for the IRPP on the reference date when in charge, born by then and not out
    of charge before it (P1.1, T-P1.1-2)."""
    if not a_charge:
        return False
    if naissance and naissance > ref:
        return False
    return not (fin_charge and fin_charge < ref)


def _children(cur, eid, enfants) -> int:
    """Replace the dependent children of an employee; returns the number in charge today."""
    cur.execute("DELETE FROM employe_enfants WHERE employe_id=%s", (eid,))
    for x in enfants:
        prenom = (x.prenom or "").strip()
        if not prenom:
            raise HTTPException(400, "Prénom de l'enfant obligatoire")
        if x.date_naissance and x.date_naissance > date.today():
            raise HTTPException(400, f"Date de naissance de {prenom} dans le futur")
        cur.execute("""INSERT INTO employe_enfants (employe_id, prenom, date_naissance, etudiant_non_boursier, handicape,
                           a_charge, date_fin_charge) VALUES (%s,%s,%s,%s,%s,%s,%s)""",
                    (eid, prenom[:120], x.date_naissance, x.etudiant_non_boursier, x.handicape, x.a_charge, x.date_fin_charge))
    today = date.today()
    return sum(1 for x in enfants if _child_counts(x.a_charge, x.date_naissance, x.date_fin_charge, today))


def _save_employe(cur, data: EmployeIn, eid=None):
    """Create or update an employee. Returns (id, old row or None, stored values, warnings)."""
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
    extra = _extra_fields(data, old)
    banque_row = None
    if "banque_id" in data.model_fields_set:
        extra["banque_id"] = data.banque_id or None
        if data.banque_id:
            cur.execute("SELECT id, code, nom, code_rib FROM banques WHERE id=%s", (data.banque_id,))
            banque_row = cur.fetchone()
            if not banque_row:
                raise HTTPException(400, "Banque inconnue : choisissez-la dans la liste")
            extra["banque"] = banque_row["nom"]
    elif extra.get("banque_id"):
        cur.execute("SELECT id, code, nom, code_rib FROM banques WHERE id=%s", (extra["banque_id"],))
        banque_row = cur.fetchone()
    # the compatibility column ``cin`` mirrors a CIN number (NULL for a passport / residence card)
    cin = extra["numero_piece"] if extra["type_piece"] == "CIN" else None
    if extra["numero_piece"]:
        cur.execute("""SELECT matricule, nom FROM employes WHERE COALESCE(type_piece, 'CIN')=%s
                       AND COALESCE(numero_piece, cin)=%s AND id <> %s LIMIT 1""",
                    (extra["type_piece"], extra["numero_piece"], eid or 0))
        dup = cur.fetchone()
        if dup:
            what = "CIN" if extra["type_piece"] == "CIN" else "N° de pièce"
            raise HTTPException(409, f"{what} déjà utilisé par {dup['matricule']} ({dup['nom']})")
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
    nb_enf = int(data.nb_enfants or 0)
    if old and data.enfants is None and "nb_enfants" not in data.model_fields_set:
        nb_enf = int(old.get("nb_enfants") or 0)
    vals = (mat, nom, data.prenom, data.poste, data.operateur_id, cin, cnss, data.date_embauche,
            r3(D(data.salaire_base)), mode, rib, data.actif, bool(data.chef_famille), nb_enf, regime, tp)
    ex_vals = tuple(extra[k] for k in _EMP_EXTRA)
    cols = _EMP_FIELDS + _EMP_EXTRA
    if eid:
        cur.execute(f"UPDATE employes SET {', '.join(f'{k}=%s' for k in cols)} WHERE id=%s RETURNING id", vals + ex_vals + (eid,))
    else:
        cur.execute(f"INSERT INTO employes ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))}) RETURNING id",
                    vals + ex_vals)
    r = cur.fetchone()
    if not r:
        raise HTTPException(404, "Employé introuvable")
    if data.enfants is not None:
        # nb_enfants is the computed count of the children in charge (kept for the screens)
        nb_enf = _children(cur, r["id"], data.enfants)
        cur.execute("UPDATE employes SET nb_enfants=%s WHERE id=%s", (nb_enf, r["id"]))
        vals = vals[:13] + (nb_enf,) + vals[14:]
    warnings = _employe_warnings(cur, data.actif, data.salaire_base, regime, tp, bool(data.chef_famille), nb_enf, date.today())
    if rib:
        from payroll.engine import rib_cle_ok
        if rib_cle_ok(rib) is False:
            warnings.append("Clé du RIB à vérifier (contrôle 97 − (N18 × 100 mod 97) non conforme)")
        w = rib_bank_warning(cur, rib, banque_row)
        if w:
            warnings.append(w)
    return r["id"], old, {**dict(zip(_EMP_FIELDS, vals)), **extra}, warnings


def rib_bank_warning(cur, rib: str, banque) -> Optional[str]:
    """User decision 2: the first two digits of a Tunisian RIB are the bank's code; say so when they do not
    match the bank chosen in the list."""
    if not rib or len(rib) < 2 or not banque:
        return None
    if banque.get("code_rib") and banque["code_rib"] != rib[:2]:
        cur.execute("SELECT nom FROM banques WHERE code_rib=%s AND actif ORDER BY id LIMIT 1", (rib[:2],))
        other = cur.fetchone()
        return (f"Le RIB commence par {rib[:2]}" + (f" ({other['nom']})" if other else "")
                + f" mais la banque choisie est {banque['nom']} (code {banque['code_rib']}) : vérifiez")
    return None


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


def _famille(cur, emp: dict, date_fiscale, store=None) -> tuple:
    """(head of family, number of dependent children counted) for the IRPP of a slip. With children
    recorded (employe_enfants), they are counted on the reference date of the tax year
    (``irpp_date_situation_famille`` JJ-MM, default 01-01, of the payment year — P1.1, T-P1.1-2);
    without, the typed count ``nb_enfants`` is used (records made before phase 1)."""
    emp = emp or {}
    chef = bool(emp.get("chef_famille"))
    if not emp.get("id"):
        return chef, int(emp.get("nb_enfants") or 0)
    cur.execute("SELECT a_charge, date_naissance, date_fin_charge FROM employe_enfants WHERE employe_id=%s", (emp["id"],))
    rows = cur.fetchall()
    if not rows:
        return chef, int(emp.get("nb_enfants") or 0)
    from payroll.params import jj_mm, ParamStore
    d = date_fiscale if isinstance(date_fiscale, date) else date.fromisoformat(str(date_fiscale)[:10])
    if store is None:
        cur.execute("SELECT cle, date_effet, valeur FROM parametres_financiers WHERE NOT annule AND cle='irpp_date_situation_famille'")
        store = ParamStore(cur.fetchall())
    ref = jj_mm(store.raw("irpp_date_situation_famille", d), d.year, "01-01") or date(d.year, 1, 1)
    return chef, sum(1 for r in rows if _child_counts(r["a_charge"], r["date_naissance"], r["date_fin_charge"], ref))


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
        chef, enfants = _famille(cur, emp, date_prevue, ctx["store"])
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


def _cnss_trimestre_depose(cur, periode: str) -> bool:
    y, m = (int(x) for x in periode.split("-"))
    cur.execute("SELECT 1 FROM declarations_cnss WHERE annee=%s AND trimestre=%s AND statut='DEPOSEE'", (y, (m - 1) // 3 + 1))
    return bool(cur.fetchone())


def _lock_check(cur, periode: str, jours=(), paye_le=None, cnss_ok=False):
    """409 when the slip is locked by a filing (P0.6, review R1.2). The monthly return of month M declares
    the salaries PAID in M (R0.2), so it locks a slip PAID in M (``paye_le``) and any payment date in M
    (``jours``: the planned or new payment date) — an unpaid slip of period M is not in it and stays
    recomputable and payable. The CNSS quarter locks the slips of its periods. A declared slip is
    corrected by a regularisation slip, never changed. ``cnss_ok``: the caller does not change what the CNSS
    quarter declared (paying a validated slip; a tax-only recompute at the payment date, review RF.1)."""
    if paye_le:
        cur.execute("SELECT 1 FROM declarations_mensuelles WHERE periode=%s", (str(paye_le)[:7],))
        if cur.fetchone():
            raise HTTPException(409, f"Fiche payée dans un mois déclaré ({str(paye_le)[:7]}) : passez une fiche de régularisation")
    mois = sorted({str(j)[:7] for j in jours if j})
    if mois:
        cur.execute("SELECT periode FROM declarations_mensuelles WHERE periode = ANY(%s) ORDER BY periode", (mois,))
        filed = [r["periode"] for r in cur.fetchall()]
        if filed:
            raise HTTPException(409, f"Mois déclaré ({', '.join(filed)}) : un paiement ne peut plus y être daté — "
                                     "choisissez une date de paiement dans un mois non déclaré")
    if not cnss_ok and _cnss_trimestre_depose(cur, periode):
        y, m = (int(x) for x in periode.split("-"))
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


def smig_manquants(db, jour: Optional[date] = None) -> list:
    """Q-DEV-5 / user decision 1: for each working-time regime in use, a SMIG value (monthly, hourly) whose
    latest value in force is dated in an earlier year than ``jour`` — the new decree's figure has not been
    entered. Never invents a figure: only says it is missing."""
    from payroll import clock
    from payroll.engine import reference_regime, regime_of
    from payroll.params import ParamStore
    jour = jour or clock.today()
    st = ParamStore.load(db)
    defaut = st.get("paie_regime_horaire_defaut", jour)
    used: dict = {}
    for e in q(db, "SELECT regime_horaire FROM employes WHERE actif"):
        r = regime_of(e.get("regime_horaire"), defaut)
        r = reference_regime(r, defaut) if r == "PARTIEL" else r
        used[r] = used.get(r, 0) + 1
    out = []
    hist = st.history()
    for r, n in sorted(used.items()):
        for cle, what in ((f"smig_mensuel_{r}", "mensuel"), (f"smig_horaire_{r}", "horaire")):
            dates = [de for de, _v in hist.get(cle, ()) if de <= jour]
            if dates and max(dates).year < jour.year:
                out.append({"cle": cle, "regime": r, "employes": n, "depuis": str(max(dates)),
                            "message": f"SMIG {r} h {jour.year} non saisi ({what} : la valeur en vigueur date du "
                                       f"{max(dates):%d/%m/%Y}) — {n} employé(s) au régime {r} h. Saisissez-la dès la "
                                       f"publication du décret."})
    return out


@router.get("/configuration", dependencies=[Depends(require_roles_decorator(ROLES))])
def configuration(db=Depends(get_db)):
    """User decision 3: "Configuration de la paie" — what is still missing before validated slips,
    attestations and transfer orders can be printed, each item with the screen where it is filled."""
    from payroll import catalogue as cat
    from payroll import clock
    from payroll.params import ParamStore
    jour = clock.today()
    st = ParamStore.load(db)
    g = lambda k: str(st.get(k, jour) or "").strip()
    pf = lambda cle: f"/finance/parameters?tab={cat.BY_KEY[cle].ss}&cle={cle}"
    items = []

    def item(code, ok, libelle, lien, detail=None, bloquant=True):
        items.append({"code": code, "ok": bool(ok), "libelle": libelle, "lien": lien, "detail": detail, "bloquant": bloquant})

    item("cnss_employeur", g("employeur_cnss_numero"), "N° d'affiliation CNSS employeur", pf("employeur_cnss_numero"))
    item("code_exploitation", g("employeur_cnss_code_exploitation"), "Code d'exploitation CNSS", pf("employeur_cnss_code_exploitation"))
    item("convention", g("paie_convention_collective"), "Convention collective applicable", pf("paie_convention_collective"))
    item("signataire_attestations", g("paie_signataire_nom") and g("paie_signataire_qualite"),
         "Signataire des attestations (nom et qualité)", pf("paie_signataire_nom"))
    item("signataires_virement", g("paie_signataires_virement"), "Signataires des ordres de virement", pf("paie_signataires_virement"))
    item("lieu_edition", g("paie_lieu_edition"), "Lieu d'édition des documents de paie", pf("paie_lieu_edition"),
         detail="Vide : la ville de la société est imprimée", bloquant=False)
    compte = g("paie_compte_virement_id")
    ok_compte = False
    if compte.isdigit():
        ok_compte = bool(q(db, "SELECT 1 FROM comptes_tresorerie WHERE id=%s AND type='BANQUE' AND actif", (int(compte),), fetch_one=True))
    item("compte_virement", ok_compte, "Compte bancaire de virement des salaires", pf("paie_compte_virement_id"))
    # same rule as the parameter page: flagged in the catalogue, or the value in force is flagged
    flags = {r["cle"] for r in q(db, "SELECT cle FROM parametres_financiers_catalogue WHERE a_confirmer")}
    flags |= {r["cle"] for r in q(db, """SELECT DISTINCT ON (cle) cle, a_confirmer FROM parametres_financiers
                                       WHERE NOT annule AND date_effet <= %s ORDER BY cle, date_effet DESC, id DESC""",
                                  (jour,)) if r["a_confirmer"]}
    pay = sorted(c for c in flags if c in cat.BY_KEY and cat.BY_KEY[c].ss in cat.PAYROLL_SECTIONS)
    item("a_confirmer", not pay, f"Paramètres de paie « À CONFIRMER » ({len(pay)})",
         f"/finance/parameters?tab={cat.BY_KEY[pay[0]].ss}&cle={pay[0]}" if pay else "/finance/parameters",
         detail=", ".join(cat.BY_KEY[c].libelle for c in pay[:8]) + (" …" if len(pay) > 8 else "") if pay else None, bloquant=False)
    sans = q(db, "SELECT count(*) AS n FROM employes WHERE actif AND regime_horaire IS NULL", fetch_one=True)["n"]
    item("regime_employes", sans == 0, "Régime horaire de chaque employé",
         "/people/employees",
         detail=(f"{sans} employé(s) suivent le régime par défaut de la société ({g('paie_regime_horaire_defaut') or '48'} h)"
                 if sans else None), bloquant=False)
    banques = q(db, "SELECT count(*) AS n FROM employes WHERE actif AND COALESCE(mode_paiement,'VIREMENT')='VIREMENT' "
                    "AND banque_id IS NULL", fetch_one=True)["n"]
    item("banque_employes", banques == 0, "Banque de chaque employé payé par virement", "/people/employees",
         detail=f"{banques} employé(s) sans banque choisie dans la liste" if banques else None, bloquant=False)
    smig = smig_manquants(db, jour)
    for w in smig:
        items.append({"code": f"smig_{w['cle']}", "ok": False, "libelle": w["message"],
                      "lien": f"/finance/parameters?tab=smig_smag&cle={w['cle']}", "detail": None, "bloquant": False})
    manquants = [i for i in items if not i["ok"]]
    return {"date": str(jour), "complet": not any(i["bloquant"] for i in manquants), "manquants": len(manquants),
            "items": items, "smig_manquants": smig}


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


def _freeze(cur, ctx, sid):
    """Snapshot (identity, family, contract, bank, employer) and year-to-date totals of a slip being
    validated (P1.3, D3): the payslip is printed from them from now on."""
    import json
    from payroll.documents import build_snapshot, compute_cumuls
    cur.execute("SELECT * FROM salaires WHERE id=%s", (sid,))
    s = cur.fetchone()
    cur.execute("SELECT * FROM employes WHERE id=%s", (s["employe_id"],))
    snap = build_snapshot(cur, s, cur.fetchone() or {}, ctx["store"], ctx["cfg"])
    cum = compute_cumuls(cur, s["employe_id"], s["periode"])
    cur.execute("UPDATE salaires SET snapshot=%s::jsonb, cumuls=%s::jsonb WHERE id=%s", (json.dumps(snap), json.dumps(cum), sid))


class Valider(BaseModel):
    ids: List[int]


def _fiscal_drift(stored: dict, actual: dict) -> list:
    """Parameter keys whose value differs between a slip's snapshot and the dates now in force."""
    from payroll.params import to_json
    from payroll.params import NON_CALC_KEYS
    a = to_json(actual)
    return [k for k in a if not k.startswith("_") and k not in NON_CALC_KEYS and k in stored and stored.get(k) != a[k]]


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
            prevue = s.get("date_paiement_prevue") or _date_prevue(ctx, s["periode"])
            _lock_check(cur, s["periode"], [prevue])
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
            cur.execute("""UPDATE salaires s SET statut='VALIDE', valide_le=CURRENT_DATE,
                               emp_nom = trim(e.nom || ' ' || COALESCE(e.prenom, '')), emp_matricule = e.matricule,
                               emp_poste = e.poste, emp_cin = COALESCE(e.numero_piece, e.cin), emp_cnss = e.cnss,
                               emp_date_embauche = e.date_embauche
                           FROM employes e WHERE e.id = s.employe_id AND s.id=%s""", (sid,))
            _freeze(cur, ctx, sid)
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
# what the CNSS quarterly declaration carries (review RF.1): never changed once the quarter is filed
_CNSS_DECLARED = ("brut", "base_cnss", "cnss_salarie", "perte_emploi_salarie", "cnss_patronal", "perte_emploi_patronal",
                  "accident_travail")


def _at_payment_date(cur, ctx, s: dict, d: date):
    """(calc, changed) — the slip recomputed in memory with the tax parameters of the payment date ``d``
    (review R0.1). ``changed`` lists the amounts (IRPP, CSS, TFP, FOPROLOS, net) that differ."""
    cur.execute("SELECT * FROM employes WHERE id=%s", (s["employe_id"],))
    c = _calc(cur, ctx, dict(s), cur.fetchone() or {}, s["periode"], d, frozen=True)
    return c, [k for k in _FISCAL_AMOUNTS if abs(D(c[k]) - D(s[k])) > EPS]


def drift_at(cur, ctx, s: dict, d: date):
    """Amounts of slip ``s`` that would change if it were paid on ``d`` (R0.1 / R1.1): {} when it can be
    paid as it is, else {amount: [stored, at d]}."""
    if s.get("parametres") is None or not _fiscal_drift(s["parametres"], _slip_params(ctx, s["periode"], d)):
        return {}
    c, changed = _at_payment_date(cur, ctx, s, d)
    return {k: [float(D(s[k])), float(c[k])] for k in changed}


def check_payment_date(d: date, quoi="Le paiement"):
    """Recording a payment records a fact (review R1.5): never dated after today."""
    from payroll.clock import today
    if d > today():
        raise HTTPException(400, f"{quoi} ne peut pas être daté après aujourd'hui ({today():%d/%m/%Y})")


def _ordre_actif(cur, sid, sauf=None):
    """Number of the non-cancelled transfer order the slip is in (P1.6), or None."""
    cur.execute("""SELECT o.numero, o.statut FROM ordres_virement_lignes l JOIN ordres_virement o ON o.id = l.ordre_id
                   WHERE l.salaire_id=%s AND o.statut <> 'ANNULE' AND o.id <> %s LIMIT 1""", (sid, sauf or 0))
    r = cur.fetchone()
    return r["numero"] if r else None


def pay_slips(cur, ctx, ids, d: date, mode=None, compte_id=None, reference=None, ordre_id=None, alertes_out=None):
    """Pay VALIDE slips on ``d`` (inside the caller's transaction). The tax withheld is the one in force on
    the payment date (review R0.1): a slip whose tax parameters differ on that date is recomputed in
    memory; if its IRPP, CSS, TFP, FOPROLOS and net are unchanged it is paid (its parameter snapshot then
    records the payment date), otherwise nothing is paid and 409 RECALCUL_REQUIS lists the slips — there
    is no override. Returns (count, total). ``ordre_id``: paid by that transfer order (P1.6)."""
    n, total = 0, Decimal(0)
    a_recalculer, alertes = [], []
    check_payment_date(d)
    for sid in ids:
        cur.execute("SELECT * FROM salaires WHERE id=%s FOR UPDATE", (sid,))
        s = cur.fetchone()
        if not s or s["statut"] != "VALIDE":
            continue
        ov = _ordre_actif(cur, sid, sauf=ordre_id)
        if ov:
            raise HTTPException(409, f"Fiche {s['numero']} reprise dans l'ordre de virement {ov} : exécutez ou annulez l'ordre")
        _lock_check(cur, s["periode"], [d], cnss_ok=True)   # paying changes nothing the CNSS quarter declared
        if s.get("parametres") is not None and _fiscal_drift(s["parametres"], _slip_params(ctx, s["periode"], d)):
            c, changed = _at_payment_date(cur, ctx, s, d)
            if changed:
                a_recalculer.append({"id": sid, "numero": s["numero"],
                                     "ecarts": {k: [float(D(s[k])), float(c[k])] for k in changed}})
                continue
            _store_calc(cur, sid, c)     # same amounts; the snapshot now records the payment date's parameters
        m = (mode or s["mode_paiement"] or "VIREMENT").upper()
        compte = compte_id
        if compte:
            cur.execute("SELECT type FROM comptes_tresorerie WHERE id=%s", (compte,))
            c = cur.fetchone()
            if c and (c["type"] == "CAISSE") != (m == "ESPECES"):
                compte = None   # account of the other kind: use the default of this mode
        _check_compte(cur, m, compte)
        cur.execute("""UPDATE salaires SET statut='PAYE', mode_paiement=%s, compte_id=%s, date_paiement=%s, reference=%s,
                           ordre_virement_id=COALESCE(%s, ordre_virement_id) WHERE id=%s""",
                    (m, compte, d, reference, ordre_id, sid))
        if s.get("valide_le") and d < s["valide_le"]:
            alertes.append(f"{s['numero']} : payée le {d:%d/%m/%Y}, avant sa validation du {s['valide_le']:%d/%m/%Y}")
        n += 1
        total += D(s["net_a_payer"])
    if a_recalculer:
        raise HTTPException(409, detail={
            "code": "RECALCUL_REQUIS", "date_paiement": str(d), "fiches": a_recalculer,
            "message": "Les paramètres fiscaux en vigueur le " + d.strftime("%d/%m/%Y") + " changent la retenue de : "
                       + ", ".join(x["numero"] for x in a_recalculer)
                       + ". Recalculez ces fiches à la date de paiement, validez-les puis payez-les."})
    if isinstance(alertes_out, list):
        alertes_out.extend(alertes)
    return n, total


@router.post("/salaires/payer", dependencies=[Depends(require_roles_decorator(ROLES))])
def payer(data: PayerSalaires, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Pay validated slips (see ``pay_slips``: tax of the payment date, no override; a slip in a
    transfer order is paid by executing the order)."""
    from payroll.clock import today
    d = data.date_paiement or today()
    _check(db, d, "Le paiement des salaires")
    ctx = _ctx(db)
    alertes: list = []
    with tx(db) as cur:
        n, total = pay_slips(cur, ctx, data.ids, d, data.mode, data.compte_id, data.reference, alertes_out=alertes)
    _audit(db, user, request, "PAIE_PAYEE", None, None, f"{n} salaire(s) payé(s), {r3(total)} TND"
           + (" ; " + " ; ".join(alertes) if alertes else ""))
    return {"payes": n, "total": float(r3(total)), "alertes": alertes}


def _audit_cumuls(db, user, request, s, refreshed):
    """Q-DEV-8: each refresh of the year-to-date totals of a later (unpaid) slip is in the audit trail."""
    if refreshed:
        _audit(db, user, request, "CUMULS_RECALCULES", s["id"], s["numero"],
               f"Cumuls annuels mis à jour après {s['numero']} : {', '.join(refreshed)} (fiches payées inchangées)")


class Recalculer(BaseModel):
    date_paiement: date


@router.post("/salaires/{sid}/recalculer", dependencies=[Depends(require_roles_decorator(CHIEF))])
def recalculer(sid: int, data: Recalculer, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """"Recalculer à la date de paiement" (review R0.1): a VALIDE slip not paid yet goes back to draft with
    its planned payment date set to ``date_paiement`` and is recomputed with the parameters of that date;
    its advances become due again until it is validated. Allowed because an unpaid, undeclared slip has
    not withheld anything yet. When the slip's CNSS quarter is filed (review RF.1) only the tax is recomputed
    and the slip stays validated."""
    ctx = _ctx(db)
    with tx(db) as cur:
        cur.execute("SELECT * FROM salaires WHERE id=%s FOR UPDATE", (sid,))
        s = cur.fetchone()
        if not s or s["statut"] != "VALIDE":
            raise HTTPException(409, "Seule une fiche validée et non payée se recalcule à la date de paiement")
        declaree = _cnss_trimestre_depose(cur, s["periode"])
        _lock_check(cur, s["periode"], [data.date_paiement], cnss_ok=declaree)
        ov = _ordre_actif(cur, sid)
        if ov:
            raise HTTPException(409, f"Fiche reprise dans l'ordre de virement {ov} : annulez d'abord l'ordre")
        cur.execute("SELECT * FROM employes WHERE id=%s", (s["employe_id"],))
        c = _calc(cur, ctx, dict(s), cur.fetchone() or {}, s["periode"], data.date_paiement, frozen=True)
        if declaree:
            # review RF.1: the CNSS quarter of the slip is filed. Only the tax of the payment date is recomputed;
            # gross, CNSS base and contributions stay as declared, and the slip stays validated (no draft that
            # could be edited). A change of the social figures is refused: regularisation slip.
            social = [k for k in _CNSS_DECLARED if abs(D(c.get(k)) - D(s.get(k))) > EPS]
            if social:
                raise HTTPException(409, "Trimestre CNSS déclaré : le recalcul changerait les montants déclarés à la CNSS ("
                                         + ", ".join(social) + ") — passez une fiche de régularisation")
            _store_calc(cur, sid, c)
            from payroll.documents import compute_cumuls   # the frozen identity snapshot is kept; cumuls follow the tax
            cur.execute("UPDATE salaires SET date_paiement_prevue=%s, cumuls=%s::jsonb WHERE id=%s",
                        (data.date_paiement, json.dumps(compute_cumuls(cur, s["employe_id"], s["periode"])), sid))
        else:
            cur.execute("SELECT avance_id, montant FROM avances_deductions WHERE salaire_id=%s", (sid,))
            for x in cur.fetchall():
                cur.execute("UPDATE avances_salaire SET montant_deduit = montant_deduit - %s WHERE id=%s", (x["montant"], x["avance_id"]))
            cur.execute("DELETE FROM avances_deductions WHERE salaire_id=%s", (sid,))
            cur.execute("UPDATE salaires SET statut='BROUILLON', date_paiement_prevue=%s, snapshot=NULL, cumuls=NULL WHERE id=%s",
                        (data.date_paiement, sid))
            _store_calc(cur, sid, c)
        from payroll.documents import refresh_later_cumuls
        refreshed = refresh_later_cumuls(cur, s["employe_id"], s["periode"])
    _audit_cumuls(db, user, request, s, refreshed)
    _audit(db, user, request, "SALAIRE_RECALCULE", sid, s["numero"],
           f"Fiche {s['numero']} recalculée à la date de paiement {data.date_paiement:%d/%m/%Y} : "
           + ", ".join(f"{k} {r3(D(s[k]))} → {c[k]}" for k in _FISCAL_AMOUNTS if abs(D(c[k]) - D(s[k])) > EPS)
           + (" — trimestre CNSS déclaré : reste validée, montants CNSS inchangés" if declaree
              else " — repassée en brouillon, à valider"))
    return {"ok": True, "statut": "VALIDE" if declaree else "BROUILLON", **{k: float(c[k]) for k in _FISCAL_AMOUNTS}}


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
            _lock_check(cur, s["periode"], paye_le=s.get("date_paiement") if s["statut"] == "PAYE" else None)
        ov = _ordre_actif(cur, sid)
        if ov:
            raise HTTPException(409, f"Fiche reprise dans l'ordre de virement {ov} : annulez d'abord l'ordre "
                                     "(un ordre exécuté ne s'annule pas : passez une régularisation)")
        cur.execute("SELECT avance_id, montant FROM avances_deductions WHERE salaire_id=%s", (sid,))
        for x in cur.fetchall():
            cur.execute("UPDATE avances_salaire SET montant_deduit = montant_deduit - %s WHERE id=%s", (x["montant"], x["avance_id"]))
        cur.execute("DELETE FROM avances_deductions WHERE salaire_id=%s", (sid,))
        cur.execute("UPDATE salaires SET statut='ANNULE', notes=COALESCE(notes,'') || %s, numero = numero || '-A' || id WHERE id=%s",
                    (f"\n[ANNULÉE] {data.motif}", sid))
        refreshed = []
        if s["statut"] in ("VALIDE", "PAYE"):
            from payroll.documents import refresh_later_cumuls
            refreshed = refresh_later_cumuls(cur, s["employe_id"], s["periode"])
    _audit(db, user, request, "SALAIRE_ANNULE", sid, s["numero"], data.motif)
    _audit_cumuls(db, user, request, s, refreshed)
    return {"ok": True}


@router.get("/salaires/{sid}/fiche")
def fiche_paie(sid: int, lang: str = "FR", user=Depends(get_pdf_user), db=Depends(get_db)):
    """Payslip v2 (P1.3), ``lang`` FR or FR_AR. A validated/paid slip is printed from its snapshot and
    refused while the employer's CNSS number is not set (P1.2)."""
    if (user or {}).get("role") not in ROLES:
        raise HTTPException(403, "Accès réservé")
    from routes.paie_documents import slips_pdf
    s = q(db, "SELECT numero FROM salaires WHERE id=%s", (sid,), fetch_one=True)
    if not s:
        raise HTTPException(404, "Fiche introuvable")
    data = slips_pdf(db, [sid], lang)
    return StreamingResponse(io.BytesIO(data), media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="{s["numero"]}.pdf"'})
#  Déclaration trimestrielle des salaires à la CNSS
# ════════════════════════════════════════════════════════════════
MOIS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre",
           "novembre", "décembre"]


def _cnss_live(db, annee: int, trimestre: int) -> dict:
    """The quarter's validated or paid slips per employee: salary subject to CNSS (``base_cnss``) of each
    month, total, and the contributions due to the CNSS: employee and employer shares with the job-loss
    insurance shown apart (review RF.2), and work accident. TFP and FOPROLOS are paid to the tax office,
    not to the CNSS: they are not in this declaration."""
    if trimestre not in (1, 2, 3, 4) or not (2000 <= annee <= 2100):
        raise HTTPException(400, "Trimestre invalide (1 à 4)")
    mois = [f"{annee}-{m:02d}" for m in range(3 * trimestre - 2, 3 * trimestre + 1)]
    ctx = _ctx(db)
    rows = q(db, """
        SELECT s.employe_id, s.periode, s.brut, COALESCE(s.base_cnss, s.brut) AS base_cnss, s.cnss_salarie,
               COALESCE(s.perte_emploi_salarie, 0) AS perte_emploi_salarie, s.cnss_patronal,
               COALESCE(s.perte_emploi_patronal, 0) AS perte_emploi_patronal, s.accident_travail,
               COALESCE(s.emp_matricule, e.matricule) AS matricule,
               COALESCE(s.emp_nom, trim(e.nom || ' ' || COALESCE(e.prenom, ''))) AS nom,
               COALESCE(NULLIF(s.emp_cnss, ''), e.cnss) AS cnss, COALESCE(NULLIF(s.emp_cin, ''), e.cin) AS cin
        FROM salaires s JOIN employes e ON e.id = s.employe_id
        WHERE s.periode = ANY(%s) AND s.statut IN ('VALIDE', 'PAYE')
        ORDER BY 11, s.periode""", (mois,)) or []
    amounts = ("cnss_salarie", "perte_emploi_salarie", "cnss_patronal", "perte_emploi_patronal", "accident_travail")
    par = {}
    for r in rows:
        x = par.setdefault(r["employe_id"], {"matricule": r["matricule"], "nom": r["nom"], "cnss": r["cnss"], "cin": r["cin"],
                                             "brut_mois": [0.0, 0.0, 0.0], "base_mois": [0.0, 0.0, 0.0],
                                             **{k: D(0) for k in amounts}})
        x["brut_mois"][mois.index(r["periode"])] += float(r["brut"] or 0)
        x["base_mois"][mois.index(r["periode"])] += float(r["base_cnss"] or 0)
        for k in amounts:
            x[k] += D(r[k] or 0)
        x["cnss"] = x["cnss"] or r["cnss"]
    lignes = []
    for x in par.values():
        # cnss_salarie / cnss_patronal on a slip include the job-loss insurance: shown apart here
        lignes.append({**x, "brut_mois": [round(v, 3) for v in x["brut_mois"]], "base_mois": [round(v, 3) for v in x["base_mois"]],
                       "brut_trimestre": round(sum(x["brut_mois"]), 3), "base_trimestre": round(sum(x["base_mois"]), 3),
                       "cnss_salarie": float(x["cnss_salarie"]), "cnss_patronal": float(x["cnss_patronal"]),
                       "cnss_salarie_seul": float(x["cnss_salarie"] - x["perte_emploi_salarie"]),
                       "cnss_patronal_seul": float(x["cnss_patronal"] - x["perte_emploi_patronal"]),
                       "perte_emploi_salarie": float(x["perte_emploi_salarie"]),
                       "perte_emploi_patronal": float(x["perte_emploi_patronal"]),
                       "accident_travail": float(x["accident_travail"]),
                       "cotisations": float(x["cnss_salarie"] + x["cnss_patronal"] + x["accident_travail"])})
    lignes.sort(key=lambda l: (l["nom"] or "").casefold())
    keys = ("brut_trimestre", "base_trimestre", "cnss_salarie", "cnss_patronal", "cnss_salarie_seul", "cnss_patronal_seul",
            "perte_emploi_salarie", "perte_emploi_patronal", "accident_travail", "cotisations")
    totaux = {k: round(sum(l[k] for l in lignes), 3) for k in keys}
    totaux["brut_mois"] = [round(sum(l["brut_mois"][i] for l in lignes), 3) for i in range(3)]
    totaux["base_mois"] = [round(sum(l["base_mois"][i] for l in lignes), 3) for i in range(3)]
    alertes = []
    sans = [l["nom"] for l in lignes if not (l.get("cnss") or "").strip()]
    if sans:
        alertes.append(f"N° CNSS manquant pour : {', '.join(sans)} (fiche employé)")
    brouillons = int((q(db, "SELECT COUNT(*) AS n FROM salaires WHERE periode = ANY(%s) AND statut='BROUILLON'",
                        (mois,), fetch_one=True) or {}).get("n") or 0)
    if brouillons:
        alertes.append(f"{brouillons} fiche(s) de paie du trimestre encore en brouillon : validez-les pour les déclarer")
    cfg = ctx["cfg"]
    date_param = date(annee, 3 * trimestre, 1)
    numero_cnss = str(ctx["store"].get("employeur_cnss_numero", date_param)
                      or cfg.get("cnss_numero_employeur") or "").strip()
    if not numero_cnss:
        alertes.append("Numéro d'affiliation employeur CNSS non renseigné (Paramètres financiers › Paie & CNSS)")
    # review RF.2: the due day is the parameter cnss_echeance_jour (Échéances déclaratives), month after the quarter
    from routes.tva import echeances_config
    fin = date(annee + (trimestre == 4), (3 * trimestre) % 12 + 1, echeances_config(ctx["store"])["cnss"](annee, trimestre))
    taux = _taux_public(ctx, mois[-1])
    return {"annee": annee, "trimestre": trimestre, "mois": mois,
            "mois_libelles": [MOIS_FR[int(m[5:]) - 1] for m in mois],
            "employeur": {"nom": cfg.get("societe_nom") or "", "matricule_fiscal": cfg.get("societe_mf") or "",
                          "numero_cnss": numero_cnss},
            "lignes": lignes, "totaux": totaux, "alertes": alertes, "brouillons": brouillons, "echeance": fin.isoformat(),
            "taux": {k: taux[k] for k in ("cnss_salarie", "cnss_patronal", "perte_emploi_salarie", "perte_emploi_patronal")
                     if k in taux}}


def _cnss_depot(db, annee: int, trimestre: int):
    return q(db, """SELECT d.*, trim(COALESCE(u.prenom, '') || ' ' || COALESCE(u.nom, '')) AS depose_par
                    FROM declarations_cnss d LEFT JOIN users u ON u.id = d.created_by
                    WHERE d.annee=%s AND d.trimestre=%s AND d.statut='DEPOSEE'""", (annee, trimestre), fetch_one=True)


def _cnss_declaration(db, annee: int, trimestre: int) -> dict:
    """The declaration as filed (frozen at "Marquer déposée", review RF.1), otherwise computed now."""
    dep = _cnss_depot(db, annee, trimestre)
    if dep and dep.get("donnees"):
        d = dep["donnees"]
        d = dict(json.loads(d) if isinstance(d, str) else d)
        d["depot"] = {"statut": "DEPOSEE", "date_depot": str(dep["date_depot"]), "reference": dep.get("reference"),
                      "depose_par": dep.get("depose_par") or None}
        return d
    d = _cnss_live(db, annee, trimestre)
    d["depot"] = None
    return d


CNSS_DEPOT_ROLES = ["ADMIN", "FINANCE"]


@router.get("/cnss", dependencies=[Depends(require_roles_decorator(ROLES))])
def cnss_declaration(annee: int, trimestre: int, user=Depends(get_current_user), db=Depends(get_db)):
    return {**_cnss_declaration(db, annee, trimestre), "peut_deposer": user.get("role") in CNSS_DEPOT_ROLES}


class DepotCnss(BaseModel):
    annee: int
    trimestre: int
    date_depot: date
    reference: Optional[str] = None


class AnnulationDepotCnss(BaseModel):
    annee: int
    trimestre: int
    motif: str


@router.post("/cnss/deposer", dependencies=[Depends(require_roles_decorator(CNSS_DEPOT_ROLES))])
def cnss_deposer(data: DepotCnss, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """"Marquer déposée" (review RF.1): the quarter's declaration is frozen as filed (figures and PDF), the
    slips of its three months are locked (``_lock_check``: corrections by a regularisation slip) and the
    livre de paie of each month not archived yet is archived, dated with the filing date."""
    from payroll.clock import today
    a, t = data.annee, data.trimestre
    if t not in (1, 2, 3, 4) or not (2000 <= a <= 2100):
        raise HTTPException(400, "Trimestre invalide (1 à 4)")
    fin_trim = date(a + (t == 4), (3 * t) % 12 + 1, 1)
    if data.date_depot < fin_trim:
        raise HTTPException(400, f"Le trimestre se déclare après sa fin : date de dépôt à partir du {fin_trim:%d/%m/%Y}")
    if data.date_depot > today():
        raise HTTPException(400, f"Le dépôt ne peut pas être daté après aujourd'hui ({today():%d/%m/%Y})")
    if _cnss_depot(db, a, t):
        raise HTTPException(409, "Déclaration CNSS déjà déposée : annulez le dépôt pour la refaire")
    d = _cnss_live(db, a, t)
    if d["brouillons"]:
        raise HTTPException(409, f"{d['brouillons']} fiche(s) du trimestre encore en brouillon : validez-les ou annulez-les "
                                 "avant de déposer (un trimestre déposé ne se modifie plus)")
    if not d["employeur"]["numero_cnss"]:
        raise HTTPException(409, "Renseignez le n° d'affiliation CNSS de l'employeur (Paramètres financiers › Paie & CNSS)")
    if not d["lignes"]:
        raise HTTPException(409, "Aucune fiche validée ou payée dans ce trimestre")
    ref = (data.reference or "").strip()[:80] or None
    d["depot"] = {"statut": "DEPOSEE", "date_depot": str(data.date_depot), "reference": ref,
                  "depose_par": _user_nom(user) or None}
    pdf = _cnss_pdf_bytes(d)
    import hashlib
    sha = hashlib.sha256(pdf).hexdigest()
    donnees = {k: v for k, v in d.items() if k != "depot"}
    with tx(db) as cur:
        cur.execute("""INSERT INTO declarations_cnss (annee, trimestre, statut, date_depot, reference, totaux, donnees,
                                                      fichier_sha256, created_by, depose_le)
                       VALUES (%s,%s,'DEPOSEE',%s,%s,%s::jsonb,%s::jsonb,%s,%s,NOW())
                       ON CONFLICT (annee, trimestre) DO UPDATE SET statut='DEPOSEE', date_depot=EXCLUDED.date_depot,
                           reference=EXCLUDED.reference, totaux=EXCLUDED.totaux, donnees=EXCLUDED.donnees,
                           fichier_sha256=EXCLUDED.fichier_sha256, created_by=EXCLUDED.created_by, depose_le=NOW()""",
                    (a, t, data.date_depot, ref, json.dumps(d["totaux"]), json.dumps(donnees, default=str), sha, user.get("id")))
        cur.execute("""INSERT INTO documents_paie (type, periode, sha256, fichier, created_by, arrete_date, evenement)
                       VALUES ('DECLARATION_CNSS', %s, %s, %s, %s, %s, 'CNSS_TRIMESTRE')
                       ON CONFLICT (type, periode) DO UPDATE SET sha256=EXCLUDED.sha256, fichier=EXCLUDED.fichier,
                           created_by=EXCLUDED.created_by, arrete_date=EXCLUDED.arrete_date, arrete_le=NOW()""",
                    (f"{a}-T{t}", sha, pdf, user.get("id"), data.date_depot))
    archives = []
    try:   # review R1.3 / RF.1: the livre of each month not archived at the monthly filing
        from routes.paie_documents import archive_livres_trimestre
        archives = archive_livres_trimestre(db, a, t, data.date_depot, user.get("id"))
    except Exception as e:  # noqa: BLE001
        logger.warning(f"archive des livres de paie T{t} {a}: {e}")
    _audit(db, user, request, "CNSS_DEPOSEE", None, f"CNSS-{a}-T{t}",
           f"Déclaration CNSS T{t} {a} déposée le {data.date_depot:%d/%m/%Y}" + (f" (réf. {ref})" if ref else "")
           + f" : {d['totaux']['cotisations']:.3f} TND, {len(d['lignes'])} salarié(s)"
           + (f" ; livres de paie archivés : {', '.join(archives)}" if archives else ""))
    return {**_cnss_declaration(db, a, t), "livres_archives": archives, "peut_deposer": True}


@router.post("/cnss/annuler-depot", dependencies=[Depends(require_roles_decorator(CNSS_DEPOT_ROLES))])
def cnss_annuler_depot(data: AnnulationDepotCnss, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Undo "Marquer déposée" of the LAST filed quarter (e.g. to file a corrected declaration): the quarter's
    slips are unlocked and the copies archived at that filing are removed."""
    a, t = data.annee, data.trimestre
    motif = (data.motif or "").strip()
    if len(motif) < 3:
        raise HTTPException(400, "Motif obligatoire (3 caractères minimum)")
    if not _cnss_depot(db, a, t):
        raise HTTPException(404, "Aucun dépôt pour ce trimestre")
    if q(db, """SELECT 1 FROM declarations_cnss WHERE statut='DEPOSEE' AND (annee > %s OR (annee = %s AND trimestre > %s))
                LIMIT 1""", (a, a, t), fetch_one=True):
        raise HTTPException(409, "Un trimestre suivant est déjà déposé : annulez d'abord le plus récent")
    with tx(db) as cur:
        cur.execute("""UPDATE declarations_cnss SET statut='BROUILLON', date_depot=NULL, reference=NULL, donnees=NULL,
                           fichier_sha256=NULL, depose_le=NULL WHERE annee=%s AND trimestre=%s""", (a, t))
        cur.execute("DELETE FROM documents_paie WHERE type='DECLARATION_CNSS' AND periode=%s", (f"{a}-T{t}",))
        cur.execute("DELETE FROM documents_paie WHERE type='LIVRE_PAIE' AND evenement='CNSS_TRIMESTRE' AND periode = ANY(%s)",
                    ([f"{a}-{m:02d}" for m in range(3 * t - 2, 3 * t + 1)],))
    _audit(db, user, request, "CNSS_DEPOT_ANNULE", None, f"CNSS-{a}-T{t}", f"Dépôt de la déclaration CNSS T{t} {a} annulé : {motif}")
    return {**_cnss_declaration(db, a, t), "peut_deposer": True}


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
    dep = d.get("depot")
    ws.append([f"Déposée le {_fr_d(dep['date_depot'])}" + (f" — réf. {dep['reference']}" if dep.get("reference") else "")]
              if dep else ["Non déposée (provisoire)"])
    head = ["N° assuré CNSS", "Nom et prénom", "CIN", "Matricule"] + [f"Salaire soumis {m}" for m in d["mois_libelles"]] + \
           ["Salaire soumis du trimestre", "CNSS salarié", "Perte d'emploi salarié", "CNSS patronale",
            "Perte d'emploi patronale", "Accident du travail", "Total cotisations"]
    ws.append(head)
    for c in ws[4]:
        c.font = Font(bold=True)

    def vals(l):
        return _base_mois(l) + [_base_trim(l), l.get("cnss_salarie_seul", l["cnss_salarie"]), l.get("perte_emploi_salarie", 0),
                                l.get("cnss_patronal_seul", l["cnss_patronal"]), l.get("perte_emploi_patronal", 0),
                                l["accident_travail"], l["cotisations"]]
    for l in d["lignes"]:
        ws.append([l["cnss"] or "", l["nom"], l["cin"] or "", l["matricule"]] + vals(l))
    ws.append(["", "TOTAL", "", ""] + vals(d["totaux"]))
    for c in ws[ws.max_row]:
        c.font = Font(bold=True)
    for row in ws.iter_rows(min_row=5, min_col=5):
        for c in row:
            c.number_format = "#,##0.000"
    for i, w in enumerate([16, 28, 12, 12, 14, 14, 14, 16, 14, 14, 14, 14, 14, 16], start=1):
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


def _fr_d(v) -> str:
    v = str(v or "")[:10]
    return f"{v[8:10]}/{v[5:7]}/{v[:4]}" if len(v) == 10 else v


def _base_mois(l: dict) -> list:
    """Salary subject to CNSS per month (a declaration frozen before review RF.2 only has the gross)."""
    return list(l.get("base_mois") or l["brut_mois"])


def _base_trim(l: dict):
    return l.get("base_trimestre", l.get("brut_trimestre"))


def _cnss_pdf_bytes(d: dict) -> bytes:
    """The quarterly CNSS declaration (A4 landscape): salary subject to CNSS per month, contributions with
    the job-loss insurance apart (review RF.2), and the filing mention once filed (RF.1)."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.units import mm
    from reportlab.pdfgen import canvas as rl_canvas
    from routes.devis import _fr_date
    annee, trimestre = d["annee"], d["trimestre"]
    W, H = landscape(A4)
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=(W, H))
    c.setTitle(f"Déclaration CNSS T{trimestre} {annee}")
    emp = d["employeur"]
    dep = d.get("depot")

    def head(y):
        c.setFont("Helvetica-Bold", 14)
        c.drawString(12 * mm, y, f"Déclaration trimestrielle des salaires — {trimestre}e trimestre {annee}")
        c.setFont("Helvetica", 9)
        c.drawString(12 * mm, y - 6 * mm, f"Employeur : {emp['nom']}   ·   N° employeur CNSS : {emp['numero_cnss'] or '—'}"
                                          f"   ·   Matricule fiscal : {emp['matricule_fiscal'] or '—'}")
        c.drawString(12 * mm, y - 11 * mm, f"À déposer et payer au plus tard le {_fr_date(d['echeance'])}")
        if dep:
            c.setFont("Helvetica-Bold", 9)
            c.drawRightString(W - 12 * mm, y - 11 * mm, f"Déposée le {_fr_d(dep['date_depot'])}"
                              + (f" — réf. {dep['reference']}" if dep.get("reference") else ""))
        else:
            c.setFillColor(colors.HexColor("#B00020")); c.setFont("Helvetica-Bold", 9)
            c.drawRightString(W - 12 * mm, y - 11 * mm, "Provisoire — non déposée")
            c.setFillColor(colors.black)
        return y - 20 * mm

    cols = [12, 36, 86, 106, 128, 150, 172, 196, 216, 236, 258, 278]   # mm
    labels = ["N° CNSS", "Nom et prénom", "CIN"] + [m.capitalize()[:9] for m in d["mois_libelles"]] + \
             ["Soumis trim.", "CNSS sal.", "P. empl. sal.", "CNSS patr.", "P. empl. pat.", "Acc. trav."]

    def table_head(y):
        c.setFillColor(colors.HexColor("#1F4E79")); c.rect(10 * mm, y - 2 * mm, W - 20 * mm, 7 * mm, fill=1, stroke=0)
        c.setFillColor(colors.white); c.setFont("Helvetica-Bold", 7.5)
        for x, lb in zip(cols, labels):
            c.drawString(x * mm, y, lb)
        c.setFillColor(colors.black)
        return y - 7 * mm

    def num(v):
        return f"{float(v):,.3f}".replace(",", " ").replace(".", ",")

    def amounts(l):
        return [num(v) for v in _base_mois(l)] + [num(_base_trim(l)), num(l.get("cnss_salarie_seul", l["cnss_salarie"])),
                                                  num(l.get("perte_emploi_salarie", 0)),
                                                  num(l.get("cnss_patronal_seul", l["cnss_patronal"])),
                                                  num(l.get("perte_emploi_patronal", 0)), num(l["accident_travail"])]

    y = table_head(head(H - 15 * mm))
    c.setFont("Helvetica", 7.5)
    for l in d["lignes"]:
        if y < 25 * mm:
            c.showPage(); y = table_head(head(H - 15 * mm)); c.setFont("Helvetica", 7.5)
        vals = [l["cnss"] or "—", (l["nom"] or "")[:28], l["cin"] or ""] + amounts(l)
        for x, v in zip(cols, vals):
            c.drawString(x * mm, y, str(v))
        c.setStrokeColor(colors.HexColor("#DDDDDD")); c.line(10 * mm, y - 2 * mm, W - 10 * mm, y - 2 * mm)
        y -= 6 * mm
    t = d["totaux"]
    c.setFont("Helvetica-Bold", 7.5)
    vals = ["", f"TOTAL ({len(d['lignes'])} salarié(s))", ""] + amounts(t)
    for x, v in zip(cols, vals):
        c.drawString(x * mm, y, str(v))
    y -= 10 * mm
    c.setFont("Helvetica-Bold", 11)
    c.drawString(12 * mm, y, f"Total des cotisations dues à la CNSS : {num(t['cotisations'])} TND")
    c.setFont("Helvetica", 8)
    y -= 5 * mm
    c.drawString(12 * mm, y, "Les parts salariale et patronale comprennent l'assurance perte d'emploi (colonnes « P. empl. »).")
    for a in d["alertes"]:
        y -= 5 * mm
        c.setFillColor(colors.HexColor("#B00020")); c.drawString(12 * mm, y, "! " + a)
    c.setFillColor(colors.black)
    c.drawString(W - 80 * mm, 15 * mm, "Cachet et signature de l'employeur")
    c.save()
    return buf.getvalue()


@router.get("/cnss/pdf")
def cnss_declaration_pdf(annee: int, trimestre: int, user=Depends(get_pdf_user), db=Depends(get_db)):
    if (user or {}).get("role") not in ROLES:
        raise HTTPException(403, "Accès réservé")
    if not (1 <= trimestre <= 4):
        raise HTTPException(400, "Trimestre invalide (1 à 4)")
    doc = q(db, "SELECT fichier FROM documents_paie WHERE type='DECLARATION_CNSS' AND periode=%s",
            (f"{annee}-T{trimestre}",), fetch_one=True) if _cnss_depot(db, annee, trimestre) else None
    data = bytes(doc["fichier"]) if doc else _cnss_pdf_bytes(_cnss_declaration(db, annee, trimestre))
    return StreamingResponse(io.BytesIO(data), media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="cnss-T{trimestre}-{annee}.pdf"'})
