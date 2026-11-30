"""
SOFEM — Charges (general expenses of the workshop)

    saisie (BROUILLON) ──soumettre──► APPROUVEE (≤ seuil, or entered by a manager)
                                  └─► A_APPROUVER ──manager──► APPROUVEE | REJETEE
    APPROUVEE ──payer (espèces / virement / chèque, compte)──► PAYEE  → treasury movement
    any state ──annuler (managers, motif)──► ANNULEE  (a paid one is reversed in the treasury)

An expense can be charged to a production order (OF: sub-contracting, transport of
that job) or to a machine (maintenance). Its VAT is deductible when its category
says so. Recurring charges (rent, internet, leasing…) are generated once per month.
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
        pass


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
    justificatif_base64: Optional[str] = None
    justificatif_nom: Optional[str] = None
    justificatif_type: Optional[str] = None


def _seuil(db):
    return D(get_all_settings(db).get("seuil_approbation_charge", 500), "500")


def _amounts(ht, taux, timbre):
    ht = r3(D(ht))
    tva = r3(ht * D(taux) / 100)
    return ht, tva, r3(D(timbre)), ht + tva + r3(D(timbre))


def _pay(cur, ch, mode, compte_id, d, ref):
    mode = (mode or "").upper()
    if mode not in MODES:
        raise HTTPException(400, f"Mode de paiement: {', '.join(sorted(MODES))}")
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
            _pay(cur, ch, data.payer_mode, data.compte_id, d, data.reference_paiement)
    _audit(db, user, request, "CHARGE_CREATE", ch["id"], numero, f"{numero} {data.libelle} — {ttc} TTC — {statut}"
           + (" — payée" if data.payer_mode else ""))
    return get_charge(ch["id"], db)


def _list_sql():
    return """SELECT c.id, c.numero, c.date_charge, c.categorie_id, k.nom AS categorie_nom, k.code AS categorie_code,
                     c.fournisseur_id, c.fournisseur_nom, c.libelle, c.numero_piece, c.montant_ht, c.taux_tva, c.montant_tva,
                     c.timbre, c.montant_ttc, c.of_id, o.numero AS of_numero, c.machine_id, m.nom AS machine_nom, c.statut,
                     c.date_echeance, c.mode_paiement, c.compte_id, t.nom AS compte_nom, c.date_paiement, c.reference_paiement,
                     c.motif_rejet, c.periode, c.recurrente_id, c.justificatif_nom, (c.justificatif IS NOT NULL) AS a_justificatif,
                     c.created_by, c.created_at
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


@router.post("/{cid}/payer", dependencies=[Depends(require_roles_decorator(PAY_ROLES))])
def payer(cid: int, data: Paiement, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    d = data.date_paiement or date.today()
    _check(db, d, "Le paiement")
    with tx(db) as cur:
        ch = _get_for_update(cur, cid)
        if ch["statut"] != "APPROUVEE":
            raise HTTPException(409, f"Charge {ch['statut'].lower()} : seule une charge approuvée se paie")
        _pay(cur, ch, data.mode, data.compte_id, d, data.reference)
    _audit(db, user, request, "CHARGE_PAYEE", cid, ch["numero"], f"Payée {data.mode} {ch['montant_ttc']}")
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

class RecurrenteIn(BaseModel):
    libelle: str
    categorie_id: int
    fournisseur_id: Optional[int] = None
    fournisseur_nom: Optional[str] = None
    montant_ht: float
    taux_tva: float = 0
    jour_echeance: int = 5
    actif: bool = True


@router.get("/recurrentes/liste", dependencies=[Depends(require_roles_decorator(PAY_ROLES))])
def list_recurrentes(db=Depends(get_db)):
    return serialize(_rows(q(db, """SELECT r.*, k.nom AS categorie_nom FROM charges_recurrentes r
                                    JOIN categories_charges k ON k.id = r.categorie_id ORDER BY r.actif DESC, r.libelle""")))


@router.post("/recurrentes", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
def save_recurrente(data: RecurrenteIn, rid: Optional[int] = None, db=Depends(get_db)):
    if not 1 <= data.jour_echeance <= 28:
        raise HTTPException(400, "Jour d'échéance entre 1 et 28")
    vals = (data.libelle.strip(), data.categorie_id, data.fournisseur_id, data.fournisseur_nom, r3(D(data.montant_ht)),
            D(data.taux_tva), data.jour_echeance, data.actif)
    with tx(db) as cur:
        if rid:
            cur.execute("""UPDATE charges_recurrentes SET libelle=%s, categorie_id=%s, fournisseur_id=%s, fournisseur_nom=%s,
                               montant_ht=%s, taux_tva=%s, jour_echeance=%s, actif=%s WHERE id=%s RETURNING id""", vals + (rid,))
        else:
            cur.execute("""INSERT INTO charges_recurrentes (libelle, categorie_id, fournisseur_id, fournisseur_nom, montant_ht,
                               taux_tva, jour_echeance, actif) VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""", vals)
        r = cur.fetchone()
        if not r:
            raise HTTPException(404, "Charge récurrente introuvable")
        return {"id": r["id"]}


class Generer(BaseModel):
    mois: str        # YYYY-MM


@router.post("/recurrentes/generer", dependencies=[Depends(require_roles_decorator(PAY_ROLES))])
def generer_recurrentes(data: Generer, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Create the month's expenses from the recurring list (once per month each)."""
    try:
        y, m = (int(x) for x in data.mois.split("-"))
        first = date(y, m, 1)
    except Exception:
        raise HTTPException(400, "Mois au format AAAA-MM")
    _check(db, first, "Les charges du mois")
    created = []
    with tx(db) as cur:
        cur.execute("""SELECT r.* FROM charges_recurrentes r WHERE r.actif AND NOT EXISTS
                       (SELECT 1 FROM charges c WHERE c.recurrente_id = r.id AND c.periode = %s AND c.statut <> 'ANNULEE')""",
                    (data.mois,))
        for r in cur.fetchall():
            ht, tva, timbre, ttc = _amounts(r["montant_ht"], r["taux_tva"], 0)
            numero = next_numero(cur, "charges", "DEP", first)
            ech = first.replace(day=r["jour_echeance"])
            cur.execute("""INSERT INTO charges (numero, date_charge, categorie_id, fournisseur_id, fournisseur_nom, libelle, montant_ht,
                               taux_tva, montant_tva, timbre, montant_ttc, statut, date_echeance, approuve_par, approuve_le,
                               recurrente_id, periode, created_by)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'APPROUVEE',%s,%s,CURRENT_TIMESTAMP,%s,%s,%s)""",
                        (numero, ech, r["categorie_id"], r["fournisseur_id"], r["fournisseur_nom"], f"{r['libelle']} — {data.mois}",
                         ht, r["taux_tva"], tva, timbre, ttc, ech, user.get("id"), r["id"], data.mois, user.get("id")))
            created.append(numero)
    _audit(db, user, request, "CHARGES_RECURRENTES", None, data.mois, f"{len(created)} charge(s) générée(s)")
    return {"creees": created}
