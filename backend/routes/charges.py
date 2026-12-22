"""
SOFEM — Charges (general expenses of the workshop)

    saisie (BROUILLON) ──soumettre──► APPROUVEE (≤ seuil, or entered by a manager)
                                  └─► A_APPROUVER ──manager──► APPROUVEE | REJETEE
    APPROUVEE ──payer (espèces / virement / chèque, compte)──► PAYEE  → treasury movement
              (with a withholding on fees, rents, services: the supplier gets TTC − RS,
               an RS certificate is numbered and the RS is declared with the others)
    any state ──annuler (managers, motif)──► ANNULEE  (a paid one is reversed in the treasury)

An expense can be charged to a production order (OF: sub-contracting, transport of
that job) or to a machine (maintenance). Its VAT is deductible when its category
says so. Recurring charges (rent, insurance, internet, leasing…) are generated for a month when
their frequency (monthly, quarterly, half-yearly, yearly…) makes them due that month.
"""
import base64
import logging
from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel

from auth import get_current_user, get_pdf_user, require_pdf_roles, require_roles_decorator
from database import get_db, log_activity, q, serialize
from safe_files import validate_upload, safe_file_response, clean_filename
from routes.settings import get_all_settings
from routes.creances_ext import next_numero
from routes.ventes_stock import D, EPS, r3, tx, _rows, _user_nom
from safe import swallow_audit

logger = logging.getLogger("sofem-charges")
router = APIRouter(prefix="/api/charges", tags=["charges"])

ENTRY_ROLES = ["ADMIN", "MANAGER", "FINANCE", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER"]
PAY_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
CHIEF = ["ADMIN", "MANAGER"]
MODES = {"ESPECES", "VIREMENT", "CHEQUE"}
MAX_FILE = 5 * 1024 * 1024


def _audit(db, user, request, action, cid, numero, summary):
    try:
        log_activity(db, action=action, entity_type="CHARGE", entity_id=cid, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None, changes_summary=summary)
    except Exception:
        swallow_audit()


def _check(db, d, quoi):
    from routes.tresorerie_comptes import check_periode
    check_periode(db, d, quoi)


# ── Categories ──────────────────────────────────────────────────────

class CategorieIn(BaseModel):
    code: str
    nom: str
    compte_comptable: Optional[str] = None
    tva_deductible: bool = True
    actif: bool = True


@router.get("/categories", dependencies=[Depends(require_roles_decorator(ENTRY_ROLES))])
def list_categories(db=Depends(get_db)):
    return serialize(_rows(q(db, "SELECT * FROM categories_charges ORDER BY actif DESC, nom")))


@router.post("/categories", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
def save_categorie(data: CategorieIn, db=Depends(get_db)):
    with tx(db) as cur:
        cur.execute("""INSERT INTO categories_charges (code, nom, compte_comptable, tva_deductible, actif) VALUES (%s,%s,%s,%s,%s)
                       ON CONFLICT (code) DO UPDATE SET nom=EXCLUDED.nom, compte_comptable=EXCLUDED.compte_comptable,
                       tva_deductible=EXCLUDED.tva_deductible, actif=EXCLUDED.actif RETURNING id""",
                    (data.code.strip().upper(), data.nom.strip(), data.compte_comptable, data.tva_deductible, data.actif))
        return {"id": cur.fetchone()["id"]}


# ── Expenses ────────────────────────────────────────────────────────

class ChargeIn(BaseModel):
    date_charge: Optional[date] = None
    categorie_id: int
    fournisseur_id: Optional[int] = None
    fournisseur_nom: Optional[str] = None
    libelle: str
    numero_piece: Optional[str] = None
    montant_ht: float
    taux_tva: float = 0
    timbre: float = 0
    of_id: Optional[int] = None
    machine_id: Optional[int] = None
    date_echeance: Optional[date] = None
    soumettre: bool = True                 # False = keep as draft
    # Pay at once (only when it is approved straight away)
    payer_mode: Optional[str] = None
    compte_id: Optional[int] = None
    reference_paiement: Optional[str] = None
    retenue_nature: Optional[str] = None   # ACHATS / HONORAIRES / LOYERS / NON_RESIDENT (None = no RS)
    retenue_taux: Optional[float] = None   # default: the supplier's rate, else the nature's rate
    justificatif_base64: Optional[str] = None
    justificatif_nom: Optional[str] = None
    justificatif_type: Optional[str] = None


def _seuil(db):
    return D(get_all_settings(db).get("seuil_approbation_charge", 500), "500")


def _amounts(ht, taux, timbre):
    ht = r3(D(ht))
    tva = r3(ht * D(taux) / 100)
    return ht, tva, r3(D(timbre)), ht + tva + r3(D(timbre))


def _retenue(cur, ch, nature, taux, d):
    """The withholding SOFEM makes when paying this expense: (nature, rate, base, amount, certificate)."""
    nature = (nature or "").upper() or None
    if not nature or nature == "AUCUNE":
        return None
    from fiscal import NATURES_RETENUE
    from routes.achats_finance import next_rs_certificat, retenue_fournisseur_taux, retenue_seuil_applicable
    if nature not in NATURES_RETENUE:
        raise HTTPException(400, "Nature de retenue invalide : " + ", ".join(k for k in NATURES_RETENUE if k != "AUCUNE"))
    cfg = get_all_settings(cur.connection)
    ttc = D(ch["montant_ttc"])
    if not retenue_seuil_applicable(cfg, nature, ttc):
        raise HTTPException(400, f"{ch['numero']} ({r3(ttc)} TND TTC) est sous le seuil de "
                                 f"{D(cfg.get('retenue_fournisseur_seuil', 1000), '1000')} TND : pas de retenue à la source")
    f = {}
    if ch.get("fournisseur_id"):
        cur.execute("SELECT taux_retenue, nature_retenue FROM fournisseurs WHERE id=%s", (ch["fournisseur_id"],))
        f = cur.fetchone() or {}
    rate = D(taux) if taux is not None else retenue_fournisseur_taux(cfg, {"taux_retenue": f.get("taux_retenue")}, nature)
    if rate <= 0 or rate >= 100:
        raise HTTPException(400, "Taux de retenue invalide")
    base = ttc - D(ch.get("timbre") or 0)       # TTC without the stamp, as on supplier payments
    montant = r3(base * rate / 100)
    return nature, rate, base, montant, next_rs_certificat(cur, d)


def _pay(cur, ch, mode, compte_id, d, ref, ret_nature=None, ret_taux=None):
    mode = (mode or "").upper()
    if mode not in MODES:
        raise HTTPException(400, f"Mode de paiement: {', '.join(sorted(MODES))}")
    rs = _retenue(cur, ch, ret_nature, ret_taux, d)
    if rs:
        cur.execute("""UPDATE charges SET retenue_nature=%s, retenue_taux=%s, retenue_base=%s, retenue_montant=%s,
                              retenue_certificat=%s WHERE id=%s""", (*rs, ch["id"]))
    if compte_id:
        cur.execute("SELECT type FROM comptes_tresorerie WHERE id=%s AND actif", (compte_id,))
        c = cur.fetchone()
        if not c:
            raise HTTPException(404, "Compte de trésorerie introuvable")
        if (c["type"] == "CAISSE") != (mode == "ESPECES"):
            raise HTTPException(400, "Espèces ↔ caisse ; virement/chèque ↔ banque")
    cur.execute("""UPDATE charges SET statut='PAYEE', mode_paiement=%s, compte_id=%s, date_paiement=%s, reference_paiement=%s
                   WHERE id=%s""", (mode, compte_id, d, ref, ch["id"]))


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(ENTRY_ROLES))])
def create_charge(data: ChargeIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    d = data.date_charge or date.today()
    _check(db, d, "La charge")
    if len((data.libelle or "").strip()) < 3:
        raise HTTPException(400, "Libellé obligatoire")
    ht, tva, timbre, ttc = _amounts(data.montant_ht, data.taux_tva, data.timbre)
    if ht <= 0:
        raise HTTPException(400, "Montant HT invalide")
    fichier = None
    if data.justificatif_base64:
        raw = data.justificatif_base64.split(",", 1)[-1]
        if len(raw) * 3 / 4 > MAX_FILE:
            raise HTTPException(413, "Justificatif > 5 Mo")
        try:
            _decoded = base64.b64decode(raw, validate=True)
        except Exception:
            raise HTTPException(400, "Justificatif illisible")
        _jtype = validate_upload(data.justificatif_type, _decoded)   # allow-list + magic-byte check
        fichier = raw
    chief = user.get("role") in CHIEF
    with tx(db) as cur:
        cur.execute("SELECT id FROM categories_charges WHERE id=%s AND actif", (data.categorie_id,))
        if not cur.fetchone():
            raise HTTPException(404, "Catégorie introuvable")
        fnom = data.fournisseur_nom
        if data.fournisseur_id:
            cur.execute("SELECT nom FROM fournisseurs WHERE id=%s", (data.fournisseur_id,))
            f = cur.fetchone()
            if not f:
                raise HTTPException(404, "Fournisseur introuvable")
            fnom = fnom or f["nom"]
        if not data.soumettre:
            statut = "BROUILLON"
        elif chief or ttc <= _seuil(db) + EPS:
            statut = "APPROUVEE"
        else:
            statut = "A_APPROUVER"
        numero = next_numero(cur, "charges", "DEP", d)
        cur.execute("""INSERT INTO charges (numero, date_charge, categorie_id, fournisseur_id, fournisseur_nom, libelle, numero_piece,
                           montant_ht, taux_tva, montant_tva, timbre, montant_ttc, of_id, machine_id, statut, date_echeance,
                           approuve_par, approuve_le, justificatif, justificatif_nom, justificatif_type, created_by)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
                    (numero, d, data.categorie_id, data.fournisseur_id, fnom, data.libelle.strip(), data.numero_piece,
                     ht, D(data.taux_tva), tva, timbre, ttc, data.of_id, data.machine_id, statut, data.date_echeance or d,
                     user.get("id") if statut == "APPROUVEE" else None, datetime.now() if statut == "APPROUVEE" else None,
                     fichier, clean_filename(data.justificatif_nom, 'justificatif') if fichier else None, _jtype if fichier else None,
                     user.get("id")))
        ch = cur.fetchone()
        if data.payer_mode:
            if statut != "APPROUVEE":
                raise HTTPException(409, f"Charge de {ttc} TND au-dessus du seuil d'approbation ({_seuil(db)}) : "
                                         "elle sera payée après approbation")
            _pay(cur, ch, data.payer_mode, data.compte_id, d, data.reference_paiement,
                 data.retenue_nature, data.retenue_taux)
    _audit(db, user, request, "CHARGE_CREATE", ch["id"], numero, f"{numero} {data.libelle} — {ttc} TTC — {statut}"
           + (" — payée" if data.payer_mode else ""))
    return get_charge(ch["id"], db)


def _list_sql():
    return """SELECT c.id, c.numero, c.date_charge, c.categorie_id, k.nom AS categorie_nom, k.code AS categorie_code,
                     c.fournisseur_id, c.fournisseur_nom, c.libelle, c.numero_piece, c.montant_ht, c.taux_tva, c.montant_tva,
                     c.timbre, c.montant_ttc, c.of_id, o.numero AS of_numero, c.machine_id, m.nom AS machine_nom, c.statut,
                     c.date_echeance, c.mode_paiement, c.compte_id, t.nom AS compte_nom, c.date_paiement, c.reference_paiement,
                     c.motif_rejet, c.periode, c.recurrente_id, c.justificatif_nom, (c.justificatif IS NOT NULL) AS a_justificatif,
                     c.created_by, c.created_at, c.retenue_nature, c.retenue_taux, c.retenue_montant, c.retenue_certificat,
                     c.montant_ttc - COALESCE(c.retenue_montant, 0) AS net_a_payer
              FROM charges c JOIN categories_charges k ON k.id = c.categorie_id
              LEFT JOIN ordres_fabrication o ON o.id = c.of_id LEFT JOIN machines m ON m.id = c.machine_id
              LEFT JOIN comptes_tresorerie t ON t.id = c.compte_id"""


@router.get("", dependencies=[Depends(require_roles_decorator(ENTRY_ROLES))])
def list_charges(statut: Optional[str] = None, mois: Optional[str] = None, categorie_id: Optional[int] = None,
                 of_id: Optional[int] = None, db=Depends(get_db)):
    sql, params = _list_sql() + " WHERE 1=1", []
    if statut:
        sql += " AND c.statut = ANY(%s)"; params.append(statut.upper().split(","))
    if mois:
        sql += " AND TO_CHAR(c.date_charge, 'YYYY-MM') = %s"; params.append(mois)
    if categorie_id:
        sql += " AND c.categorie_id=%s"; params.append(categorie_id)
    if of_id:
        sql += " AND c.of_id=%s"; params.append(of_id)
    rows = serialize(_rows(q(db, sql + " ORDER BY c.date_charge DESC, c.id DESC", params)))
    tot = lambda st: round(sum(float(r["montant_ttc"]) for r in rows if r["statut"] in st), 3)
    return {"charges": rows, "total_engage": tot({"APPROUVEE", "PAYEE"}), "total_paye": tot({"PAYEE"}),
            "a_approuver": sum(1 for r in rows if r["statut"] == "A_APPROUVER"), "seuil_approbation": float(_seuil(db))}


@router.get("/par-categorie", dependencies=[Depends(require_roles_decorator(ENTRY_ROLES))])
def par_categorie(du: Optional[date] = None, au: Optional[date] = None, db=Depends(get_db)):
    au = au or date.today()
    du = du or au.replace(day=1)
    rows = serialize(_rows(q(db, """SELECT k.id, k.nom, k.compte_comptable, COUNT(c.id) AS nb,
                                           COALESCE(SUM(c.montant_ht),0) AS ht, COALESCE(SUM(c.montant_ttc),0) AS ttc
                                    FROM categories_charges k LEFT JOIN charges c ON c.categorie_id = k.id
                                      AND c.statut IN ('APPROUVEE','PAYEE') AND c.date_charge BETWEEN %s AND %s
                                    GROUP BY k.id HAVING COUNT(c.id) > 0 ORDER BY ht DESC""", (du, au))))
    return {"du": str(du), "au": str(au), "categories": rows, "total_ht": round(sum(float(r["ht"]) for r in rows), 3)}


@router.get("/{cid}", dependencies=[Depends(require_roles_decorator(ENTRY_ROLES))])
def get_charge(cid: int, db=Depends(get_db)):
    r = q(db, _list_sql() + " WHERE c.id=%s", (cid,), fetch_one=True)
    if not r:
        raise HTTPException(404, "Charge introuvable")
    return serialize(r)


@router.get("/{cid}/certificat-retenue")
def certificat_retenue_charge(cid: int, user=Depends(require_pdf_roles(PAY_ROLES)), db=Depends(get_db)):
    """The withholding certificate of a paid expense, for the supplier."""
    from routes.achats_finance import certificat_pdf, _dmy
    r = q(db, """SELECT c.*, COALESCE(f.nom, c.fournisseur_nom) AS fournisseur_nom, f.matricule_fiscal, f.adresse, f.ville
                 FROM charges c LEFT JOIN fournisseurs f ON f.id = c.fournisseur_id
                 WHERE c.id=%s AND c.statut='PAYEE' AND c.retenue_montant > 0""", (cid,), fetch_one=True)
    if not r:
        raise HTTPException(404, "Aucune retenue sur cette charge")
    r = dict(r)
    r.update(piece=f"{r.get('numero_piece') or r['numero']} du {_dmy(r.get('date_charge'))}", base=r["retenue_base"],
             nature_retenue=r["retenue_nature"], taux=r["retenue_taux"], montant=r["retenue_montant"])
    return certificat_pdf(db, r, r["retenue_certificat"] or f"RS-DEP-{cid}")


@router.get("/{cid}/justificatif")
def get_justificatif(cid: int, user=Depends(require_pdf_roles(ENTRY_ROLES)), db=Depends(get_db)):
    r = q(db, "SELECT justificatif, justificatif_nom, justificatif_type FROM charges WHERE id=%s", (cid,), fetch_one=True)
    if not r or not r["justificatif"]:
        raise HTTPException(404, "Pas de justificatif")
    return safe_file_response(base64.b64decode(r["justificatif"]), r["justificatif_type"], r["justificatif_nom"] or "justificatif")


def _get_for_update(cur, cid):
    cur.execute("SELECT * FROM charges WHERE id=%s FOR UPDATE", (cid,))
    ch = cur.fetchone()
    if not ch:
        raise HTTPException(404, "Charge introuvable")
    return ch


@router.post("/{cid}/soumettre", dependencies=[Depends(require_roles_decorator(ENTRY_ROLES))])
def soumettre(cid: int, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    with tx(db) as cur:
        ch = _get_for_update(cur, cid)
        if ch["statut"] != "BROUILLON":
            raise HTTPException(409, "Seul un brouillon se soumet")
        ok = user.get("role") in CHIEF or D(ch["montant_ttc"]) <= _seuil(db) + EPS
        cur.execute("UPDATE charges SET statut=%s, approuve_par=%s, approuve_le=%s WHERE id=%s",
                    ("APPROUVEE" if ok else "A_APPROUVER", user.get("id") if ok else None, datetime.now() if ok else None, cid))
    _audit(db, user, request, "CHARGE_SOUMISE", cid, ch["numero"], "Soumise")
    return get_charge(cid, db)


class Decision(BaseModel):
    approuver: bool
    motif: Optional[str] = None


@router.post("/{cid}/decision", dependencies=[Depends(require_roles_decorator(CHIEF))])
def decision(cid: int, data: Decision, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    with tx(db) as cur:
        ch = _get_for_update(cur, cid)
        if ch["statut"] != "A_APPROUVER":
            raise HTTPException(409, "Cette charge n'attend pas d'approbation")
        if not data.approuver and len((data.motif or "").strip()) < 3:
            raise HTTPException(400, "Motif du refus obligatoire")
        cur.execute("UPDATE charges SET statut=%s, approuve_par=%s, approuve_le=CURRENT_TIMESTAMP, motif_rejet=%s WHERE id=%s",
                    ("APPROUVEE" if data.approuver else "REJETEE", user.get("id"), None if data.approuver else data.motif, cid))
    _audit(db, user, request, "CHARGE_" + ("APPROUVEE" if data.approuver else "REJETEE"), cid, ch["numero"], data.motif or "")
    return get_charge(cid, db)


class Paiement(BaseModel):
    mode: str
    compte_id: Optional[int] = None
    date_paiement: Optional[date] = None
    reference: Optional[str] = None
    retenue_nature: Optional[str] = None
    retenue_taux: Optional[float] = None


@router.post("/{cid}/payer", dependencies=[Depends(require_roles_decorator(PAY_ROLES))])
def payer(cid: int, data: Paiement, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    d = data.date_paiement or date.today()
    _check(db, d, "Le paiement")
    with tx(db) as cur:
        ch = _get_for_update(cur, cid)
        if ch["statut"] != "APPROUVEE":
            raise HTTPException(409, f"Charge {ch['statut'].lower()} : seule une charge approuvée se paie")
        _pay(cur, ch, data.mode, data.compte_id, d, data.reference, data.retenue_nature, data.retenue_taux)
    _audit(db, user, request, "CHARGE_PAYEE", cid, ch["numero"], f"Payée {data.mode} {ch['montant_ttc']}"
           + (f" — retenue {data.retenue_nature}" if data.retenue_nature else ""))
    return get_charge(cid, db)


class Motif(BaseModel):
    motif: str


@router.post("/{cid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF))])
def annuler(cid: int, data: Motif, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Cancel; a paid expense is reversed in the treasury (the sync writes the reversal)."""
    if len((data.motif or "").strip()) < 3:
        raise HTTPException(400, "Motif obligatoire")
    with tx(db) as cur:
        ch = _get_for_update(cur, cid)
        if ch["statut"] == "ANNULEE":
            raise HTTPException(409, "Déjà annulée")
        _check(db, ch["date_charge"], "La charge")
        cur.execute("UPDATE charges SET statut='ANNULEE', motif_rejet=%s WHERE id=%s", (data.motif.strip(), cid))
    _audit(db, user, request, "CHARGE_ANNULEE", cid, ch["numero"], data.motif)
    return {"ok": True}


# ── Recurring charges ───────────────────────────────────────────────
# A recurring charge falls due every `periodicite` months (1 = monthly, 3 = quarterly,
# 6 = half-yearly, 12 = yearly…) from `mois_debut`, until `mois_fin` when set.

PERIODICITES = {1, 2, 3, 4, 6, 12}


def _ym(s: Optional[str], champ: str):
    if s is None or s == "":
        return None
    try:
        y, m = (int(x) for x in str(s).strip().split("-"))
        if not 1 <= m <= 12 or y < 2000:
            raise ValueError
        return y, m
    except Exception:
        raise HTTPException(400, f"{champ} au format AAAA-MM")


def _idx(ym):
    return ym[0] * 12 + ym[1] - 1


def _fmt(i):
    return f"{i // 12:04d}-{i % 12 + 1:02d}"


def est_due(r, mois: str) -> bool:
    """Is recurring charge `r` due for month `mois` (YYYY-MM)?"""
    cur = _idx(_ym(mois, "Mois"))
    per = int(r.get("periodicite") or 1)
    deb = _ym((r.get("mois_debut") or "").strip() or None, "Début")
    fin = _ym((r.get("mois_fin") or "").strip() or None, "Fin")
    if fin and cur > _idx(fin):
        return False
    if not deb:
        return per == 1 or cur % per == 0
    return cur >= _idx(deb) and (cur - _idx(deb)) % per == 0


def prochaine_periode(r, depuis: str) -> Optional[str]:
    """First month >= `depuis` when `r` is due, or None (ended / inactive)."""
    if not r.get("actif"):
        return None
    start = _idx(_ym(depuis, "Mois"))
    for i in range(start, start + 13):
        if est_due(r, _fmt(i)):
            return _fmt(i)
    return None


class RecurrenteIn(BaseModel):
    libelle: str
    categorie_id: int
    fournisseur_id: Optional[int] = None
    fournisseur_nom: Optional[str] = None
    montant_ht: float
    taux_tva: float = 0
    timbre: float = 0
    jour_echeance: int = 5
    periodicite: int = 1
    mois_debut: Optional[str] = None
    mois_fin: Optional[str] = None
    actif: bool = True


@router.get("/recurrentes/liste", dependencies=[Depends(require_roles_decorator(PAY_ROLES))])
def list_recurrentes(db=Depends(get_db)):
    rows = serialize(_rows(q(db, """SELECT r.*, k.nom AS categorie_nom,
                                           (SELECT MAX(c.periode) FROM charges c WHERE c.recurrente_id = r.id
                                              AND c.statut <> 'ANNULEE') AS derniere_periode
                                    FROM charges_recurrentes r
                                    JOIN categories_charges k ON k.id = r.categorie_id ORDER BY r.actif DESC, r.libelle""")))
    today = date.today().strftime("%Y-%m")
    for r in rows:
        r["periodicite"] = int(r.get("periodicite") or 1)
        r["mois_debut"] = (r.get("mois_debut") or "").strip() or None
        r["mois_fin"] = (r.get("mois_fin") or "").strip() or None
        r["prochaine_periode"] = prochaine_periode(r, today)
        _, _, _, ttc = _amounts(r["montant_ht"], r["taux_tva"], r.get("timbre") or 0)
        r["montant_ttc"] = float(ttc)
    return rows


def _recurrente_vals(data: RecurrenteIn):
    if len((data.libelle or "").strip()) < 3:
        raise HTTPException(400, "Libellé obligatoire")
    if not 1 <= data.jour_echeance <= 28:
        raise HTTPException(400, "Jour d'échéance entre 1 et 28")
    if data.periodicite not in PERIODICITES:
        raise HTTPException(400, "Périodicité : 1, 2, 3, 4, 6 ou 12 mois")
    if r3(D(data.montant_ht)) <= 0:
        raise HTTPException(400, "Montant HT invalide")
    deb = _ym(data.mois_debut, "Mois de début")
    fin = _ym(data.mois_fin, "Mois de fin")
    if deb and fin and _idx(fin) < _idx(deb):
        raise HTTPException(400, "Le mois de fin précède le mois de début")
    return (data.libelle.strip(), data.categorie_id, data.fournisseur_id, (data.fournisseur_nom or "").strip() or None,
            r3(D(data.montant_ht)), D(data.taux_tva), r3(D(data.timbre)), data.jour_echeance, data.periodicite,
            _fmt(_idx(deb)) if deb else None, _fmt(_idx(fin)) if fin else None, data.actif)


@router.post("/recurrentes", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
def save_recurrente(data: RecurrenteIn, request: Request, rid: Optional[int] = None,
                    user=Depends(get_current_user), db=Depends(get_db)):
    vals = _recurrente_vals(data)
    with tx(db) as cur:
        cur.execute("SELECT id FROM categories_charges WHERE id=%s", (data.categorie_id,))
        if not cur.fetchone():
            raise HTTPException(404, "Catégorie introuvable")
        if rid:
            cur.execute("""UPDATE charges_recurrentes SET libelle=%s, categorie_id=%s, fournisseur_id=%s, fournisseur_nom=%s,
                               montant_ht=%s, taux_tva=%s, timbre=%s, jour_echeance=%s, periodicite=%s, mois_debut=%s,
                               mois_fin=%s, actif=%s WHERE id=%s RETURNING id""", vals + (rid,))
        else:
            cur.execute("""INSERT INTO charges_recurrentes (libelle, categorie_id, fournisseur_id, fournisseur_nom, montant_ht,
                               taux_tva, timbre, jour_echeance, periodicite, mois_debut, mois_fin, actif)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""", vals)
        r = cur.fetchone()
        if not r:
            raise HTTPException(404, "Charge récurrente introuvable")
    _audit(db, user, request, "CHARGE_RECURRENTE_" + ("MODIFIEE" if rid else "CREEE"), None, vals[0],
           f"{vals[0]} — {vals[4]} HT tous les {data.periodicite} mois")
    return {"id": r["id"]}


@router.put("/recurrentes/{rid}", dependencies=[Depends(require_roles_decorator(CHIEF))])
def update_recurrente(rid: int, data: RecurrenteIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    return save_recurrente(data, request, rid, user, db)


@router.delete("/recurrentes/{rid}", dependencies=[Depends(require_roles_decorator(CHIEF))])
def delete_recurrente(rid: int, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Remove the template. Charges already generated stay (their link is set to NULL)."""
    with tx(db) as cur:
        cur.execute("DELETE FROM charges_recurrentes WHERE id=%s RETURNING libelle", (rid,))
        r = cur.fetchone()
        if not r:
            raise HTTPException(404, "Charge récurrente introuvable")
    _audit(db, user, request, "CHARGE_RECURRENTE_SUPPRIMEE", None, r["libelle"], r["libelle"])
    return {"ok": True}


class Generer(BaseModel):
    mois: str        # YYYY-MM


@router.post("/recurrentes/generer", dependencies=[Depends(require_roles_decorator(PAY_ROLES))])
def generer_recurrentes(data: Generer, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Create the month's expenses from the recurring list: each one due that month, at most once."""
    ym = _ym(data.mois, "Mois")
    mois = _fmt(_idx(ym))
    first = date(ym[0], ym[1], 1)
    _check(db, first, "Les charges du mois")
    created = []
    with tx(db) as cur:
        cur.execute("""SELECT r.* FROM charges_recurrentes r WHERE r.actif AND NOT EXISTS
                       (SELECT 1 FROM charges c WHERE c.recurrente_id = r.id AND c.periode = %s AND c.statut <> 'ANNULEE')""",
                    (mois,))
        for r in cur.fetchall():
            if not est_due(r, mois):
                continue
            ht, tva, timbre, ttc = _amounts(r["montant_ht"], r["taux_tva"], r.get("timbre") or 0)
            numero = next_numero(cur, "charges", "DEP", first)
            ech = first.replace(day=r["jour_echeance"])
            cur.execute("""INSERT INTO charges (numero, date_charge, categorie_id, fournisseur_id, fournisseur_nom, libelle, montant_ht,
                               taux_tva, montant_tva, timbre, montant_ttc, statut, date_echeance, approuve_par, approuve_le,
                               recurrente_id, periode, created_by)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'APPROUVEE',%s,%s,CURRENT_TIMESTAMP,%s,%s,%s)""",
                        (numero, ech, r["categorie_id"], r["fournisseur_id"], r["fournisseur_nom"], f"{r['libelle']} — {mois}",
                         ht, r["taux_tva"], tva, timbre, ttc, ech, user.get("id"), r["id"], mois, user.get("id")))
            created.append(numero)
    _audit(db, user, request, "CHARGES_RECURRENTES", None, mois, f"{len(created)} charge(s) générée(s)")
    return {"creees": created}
