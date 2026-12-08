"""
SOFEM — Immobilisations et amortissements

A fixed asset (machine, vehicle, building works, IT…) is recorded at its cost excluding the
deductible VAT (the non-deductible VAT is part of the cost). It is depreciated on a straight
line from the day it is put into service, pro rata of the days (a year = 365 or 366 days),
until its cost less its residual value is fully depreciated, or until it leaves (sold or
scrapped).

  amortissement cumulé au jour J = base × taux × jours en service jusqu'à J / jours de l'année,
                                   year by year, capped at the depreciable base
  dotation d'une période          = cumul (fin) − cumul (veille du début)

Accounting (routes/comptabilite.py): acquisition in AC (or reclassed from the supplier invoice),
a monthly depreciation entry D 681 / C 28xx (the asset account with 8 after the 2: 2234 → 28234),
and on disposal the asset leaves its accounts with the gain or loss.
"""
import calendar
import logging
from datetime import date, timedelta
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from auth import get_current_user, require_roles_decorator
from database import get_db, log_activity, q, serialize
from routes.ventes_stock import D, r3, tx, _user_nom

logger = logging.getLogger("sofem-immo")
router = APIRouter(prefix="/api/immobilisations", tags=["immobilisations"])
FIN = ["ADMIN", "MANAGER", "FINANCE"]
CHIEF = ["ADMIN", "MANAGER"]
ZERO = Decimal(0)

# Category → (default account, usual straight-line rate %): editable on each asset
CATEGORIES = {
    "LOGICIEL": ("211", 33.33), "CONSTRUCTION": ("222", 5), "MATERIEL_INDUSTRIEL": ("223", 10),
    "OUTILLAGE": ("223", 15), "TRANSPORT": ("224", 20), "MOBILIER": ("228", 10), "INFORMATIQUE": ("228", 33.33),
    "AGENCEMENT": ("228", 10), "AUTRE": ("228", 10),
}


def compte_amortissement(compte: str) -> str:
    """2234 → 28234 ; 211 → 2811 (NCT: the depreciation account inserts 8 after the class)."""
    c = str(compte or "228")
    return "28" + c[1:] if c.startswith("2") else "28" + c


def base_amortissable(i) -> Decimal:
    base = D(i.get("valeur_ht")) + (ZERO if i.get("tva_deductible", True) else D(i.get("montant_tva")))
    return max(base - D(i.get("valeur_residuelle")), ZERO)


def _days_in_year(y):
    return 366 if calendar.isleap(y) else 365


def cumul_au(i, d: date) -> Decimal:
    """Accumulated depreciation at the end of day d."""
    start = i.get("date_mise_service") or i.get("date_acquisition")
    if not start or d < start or i.get("statut") == "ANNULEE":
        return ZERO
    end = d
    if i.get("date_sortie") and i.get("statut") in ("CEDEE", "REBUTEE"):
        end = min(end, i["date_sortie"])
    base = base_amortissable(i)
    taux = D(i.get("taux_amortissement")) / 100
    if base <= 0 or taux <= 0:
        return ZERO
    total = ZERO
    for y in range(start.year, end.year + 1):
        a = max(start, date(y, 1, 1))
        b = min(end, date(y, 12, 31))
        if b < a:
            continue
        total += base * taux * Decimal((b - a).days + 1) / Decimal(_days_in_year(y))
        if total >= base:
            return r3(base)
    return r3(min(total, base))


def dotation(i, du: date, au: date) -> Decimal:
    return r3(cumul_au(i, au) - cumul_au(i, du - timedelta(days=1)))


def plan_amortissement(i):
    start = i.get("date_mise_service") or i.get("date_acquisition")
    base = base_amortissable(i)
    rows = []
    if not start or base <= 0 or D(i.get("taux_amortissement")) <= 0:
        return rows
    y = start.year
    prev = ZERO
    while True:
        c = cumul_au(i, date(y, 12, 31))
        rows.append({"annee": y, "base": float(base), "dotation": float(r3(c - prev)), "cumul": float(c),
                     "vnc": float(r3(base + D(i.get("valeur_residuelle")) - c))})
        if c >= base or (i.get("date_sortie") and i.get("statut") in ("CEDEE", "REBUTEE") and y >= i["date_sortie"].year) or y - start.year > 100:
            break
        prev = c
        y += 1
    return rows


def _rows(r):
    return r if isinstance(r, list) else ([r] if r else [])


def actifs(db, au: date):
    return _rows(q(db, """SELECT * FROM immobilisations WHERE statut <> 'ANNULEE'
                          AND COALESCE(date_mise_service, date_acquisition) <= %s ORDER BY id""", (au,)))


def dotations_periode(db, du: date, au: date) -> Decimal:
    return r3(sum((dotation(i, du, au) for i in actifs(db, au)), ZERO))


def _enrich(i, d: date):
    c = cumul_au(i, d)
    cout = D(i.get("valeur_ht")) + (ZERO if i.get("tva_deductible", True) else D(i.get("montant_tva")))
    out = serialize(dict(i))
    out.update({"cout": float(r3(cout)), "base_amortissable": float(base_amortissable(i)), "cumul": float(c),
                "vnc": float(r3(cout - c)), "compte_amortissement": compte_amortissement(i.get("compte_comptable")),
                "dotation_annee": float(dotation(i, date(d.year, 1, 1), date(d.year, 12, 31)))})
    return out


def _audit(db, user, request, action, numero, summary):
    try:
        log_activity(db, action=action, entity_type="IMMOBILISATION", entity_id=None, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None, changes_summary=summary)
    except Exception:
        logger.exception("audit")


@router.get("/categories", dependencies=[Depends(require_roles_decorator(FIN))])
def categories():
    return [{"code": k, "compte": v[0], "taux": v[1]} for k, v in CATEGORIES.items()]


@router.get("", dependencies=[Depends(require_roles_decorator(FIN))])
def list_immos(au: Optional[date] = None, db=Depends(get_db)):
    d = au or date.today()
    rows = _rows(q(db, """SELECT i.*, f.nom AS fournisseur_nom, m.nom AS machine_nom FROM immobilisations i
                          LEFT JOIN fournisseurs f ON f.id = i.fournisseur_id LEFT JOIN machines m ON m.id = i.machine_id
                          ORDER BY i.date_acquisition DESC, i.id DESC"""))
    items = [_enrich(i, d) for i in rows]
    live = [x for x in items if x["statut"] == "EN_SERVICE"]
    return {"au": str(d), "immobilisations": items,
            "totaux": {"cout": round(sum(x["cout"] for x in live), 3), "cumul": round(sum(x["cumul"] for x in live), 3),
                       "vnc": round(sum(x["vnc"] for x in live), 3),
                       "dotation_annee": round(sum(x["dotation_annee"] for x in items if x["statut"] != "ANNULEE"), 3)}}


@router.get("/tableau", dependencies=[Depends(require_roles_decorator(FIN))])
def tableau(annee: Optional[int] = None, db=Depends(get_db)):
    """Tableau des immobilisations et des amortissements of a year, by account (annual statements)."""
    y = annee or date.today().year
    d0, d1 = date(y, 1, 1), date(y, 12, 31)
    acc = {}
    for i in _rows(q(db, "SELECT * FROM immobilisations WHERE statut <> 'ANNULEE' AND date_acquisition <= %s", (d1,))):
        k = i["compte_comptable"] or "228"
        a = acc.setdefault(k, {"compte": k, "brut_debut": ZERO, "acquisitions": ZERO, "sorties": ZERO, "brut_fin": ZERO,
                               "amort_debut": ZERO, "dotations": ZERO, "amort_sorties": ZERO, "amort_fin": ZERO})
        cout = D(i["valeur_ht"]) + (ZERO if i["tva_deductible"] else D(i["montant_tva"]))
        sorti = i["statut"] in ("CEDEE", "REBUTEE") and i["date_sortie"]
        if sorti and i["date_sortie"] < d0:
            continue
        if i["date_acquisition"] < d0:
            a["brut_debut"] += cout
            a["amort_debut"] += cumul_au(i, d0 - timedelta(days=1))
        else:
            a["acquisitions"] += cout
        a["dotations"] += dotation(i, d0, d1)
        if sorti and i["date_sortie"] <= d1:
            a["sorties"] += cout
            a["amort_sorties"] += cumul_au(i, i["date_sortie"])
    rows = []
    for k, a in sorted(acc.items()):
        a["brut_fin"] = a["brut_debut"] + a["acquisitions"] - a["sorties"]
        a["amort_fin"] = a["amort_debut"] + a["dotations"] - a["amort_sorties"]
        rows.append({kk: (float(r3(v)) if isinstance(v, Decimal) else v) for kk, v in a.items()}
                    | {"vnc_fin": float(r3(a["brut_fin"] - a["amort_fin"]))})
    tot = {k: round(sum(r[k] for r in rows), 3) for k in (rows[0].keys() if rows else []) if k != "compte"}
    return {"annee": y, "lignes": rows, "totaux": tot}


@router.get("/{iid}", dependencies=[Depends(require_roles_decorator(FIN))])
def get_immo(iid: int, db=Depends(get_db)):
    i = q(db, "SELECT * FROM immobilisations WHERE id=%s", (iid,), fetch_one=True)
    if not i:
        raise HTTPException(404, "Immobilisation introuvable")
    out = _enrich(i, date.today())
    out["plan"] = plan_amortissement(i)
    return out


class ImmoIn(BaseModel):
    designation: str
    categorie: str = "MATERIEL_INDUSTRIEL"
    compte_comptable: Optional[str] = None
    date_acquisition: date
    date_mise_service: Optional[date] = None
    valeur_ht: float = Field(gt=0)
    montant_tva: float = Field(0, ge=0)
    tva_deductible: bool = True
    taux_amortissement: Optional[float] = Field(None, ge=0, le=100)
    valeur_residuelle: float = Field(0, ge=0)
    fournisseur_id: Optional[int] = None
    fa_id: Optional[int] = None
    machine_id: Optional[int] = None
    reference_facture: Optional[str] = None
    notes: Optional[str] = None


def _validate(db, data: ImmoIn):
    from routes.tresorerie_comptes import check_periode
    cat = (data.categorie or "AUTRE").upper()
    if cat not in CATEGORIES:
        raise HTTPException(400, f"Catégorie parmi {', '.join(CATEGORIES)}")
    compte = (data.compte_comptable or CATEGORIES[cat][0]).strip()
    if not compte.isdigit() or not compte.startswith("2") or compte.startswith("28"):
        raise HTTPException(400, "Le compte d'une immobilisation est en classe 2 (hors 28 : amortissements)")
    if len((data.designation or "").strip()) < 2:
        raise HTTPException(400, "Désignation obligatoire")
    if data.date_mise_service and data.date_mise_service < data.date_acquisition:
        raise HTTPException(400, "La mise en service ne peut précéder l'acquisition")
    if D(data.valeur_residuelle) >= D(data.valeur_ht):
        raise HTTPException(400, "La valeur résiduelle doit être inférieure à la valeur d'acquisition")
    if data.fa_id and not q(db, "SELECT 1 FROM factures_achat WHERE id=%s", (data.fa_id,), fetch_one=True):
        raise HTTPException(400, "Facture fournisseur introuvable")
    check_periode(db, data.date_acquisition, "L'acquisition")
    taux = data.taux_amortissement if data.taux_amortissement is not None else CATEGORIES[cat][1]
    return cat, compte, taux


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
def create_immo(data: ImmoIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    cat, compte, taux = _validate(db, data)
    with tx(db) as cur:
        cur.execute("SELECT pg_advisory_xact_lock(hashtext('immobilisations'))")
        y = data.date_acquisition.year
        cur.execute("SELECT COUNT(*) AS n FROM immobilisations WHERE code LIKE %s", (f"IMM-{y}-%",))
        code = f"IMM-{y}-{cur.fetchone()['n'] + 1:04d}"
        cur.execute("""INSERT INTO immobilisations (code, designation, categorie, compte_comptable, date_acquisition, date_mise_service,
                           valeur_ht, montant_tva, tva_deductible, taux_amortissement, valeur_residuelle, fournisseur_id, fa_id,
                           machine_id, reference_facture, notes, created_by)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (code, data.designation.strip(), cat, compte, data.date_acquisition, data.date_mise_service or data.date_acquisition,
                     r3(D(data.valeur_ht)), r3(D(data.montant_tva)), data.tva_deductible, taux, r3(D(data.valeur_residuelle)),
                     data.fournisseur_id, data.fa_id, data.machine_id, (data.reference_facture or "").strip() or None,
                     data.notes, user.get("id")))
        iid = cur.fetchone()["id"]
    _audit(db, user, request, "IMMOBILISATION_CREEE", code, f"{code} {data.designation.strip()} — {data.valeur_ht:.3f} HT, {taux} %/an")
    return {"id": iid, "code": code}


@router.put("/{iid}", dependencies=[Depends(require_roles_decorator(CHIEF))])
def update_immo(iid: int, data: ImmoIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    from routes.tresorerie_comptes import periode_cloturee
    i = q(db, "SELECT * FROM immobilisations WHERE id=%s", (iid,), fetch_one=True)
    if not i:
        raise HTTPException(404, "Immobilisation introuvable")
    if i["statut"] != "EN_SERVICE":
        raise HTTPException(409, "Seule une immobilisation en service se modifie")
    lock = periode_cloturee(db)
    start = i["date_mise_service"] or i["date_acquisition"]
    if lock and start <= lock:
        # Depreciation already in closed months: only the description fields change
        if (D(data.valeur_ht) != D(i["valeur_ht"]) or data.date_acquisition != i["date_acquisition"]
                or (data.date_mise_service or data.date_acquisition) != start
                or (data.taux_amortissement is not None and D(data.taux_amortissement) != D(i["taux_amortissement"]))
                or D(data.valeur_residuelle) != D(i["valeur_residuelle"]) or D(data.montant_tva) != D(i["montant_tva"])
                or data.tva_deductible != i["tva_deductible"]):
            raise HTTPException(409, f"Des amortissements sont déjà dans une période clôturée (jusqu'au {lock}) : "
                                     "seuls la désignation, la machine et les notes se modifient")
        with tx(db) as cur:
            cur.execute("UPDATE immobilisations SET designation=%s, machine_id=%s, notes=%s WHERE id=%s",
                        (data.designation.strip(), data.machine_id, data.notes, iid))
        return {"ok": True}
    cat, compte, taux = _validate(db, data)
    with tx(db) as cur:
        cur.execute("""UPDATE immobilisations SET designation=%s, categorie=%s, compte_comptable=%s, date_acquisition=%s,
                           date_mise_service=%s, valeur_ht=%s, montant_tva=%s, tva_deductible=%s, taux_amortissement=%s,
                           valeur_residuelle=%s, fournisseur_id=%s, fa_id=%s, machine_id=%s, reference_facture=%s, notes=%s
                       WHERE id=%s""",
                    (data.designation.strip(), cat, compte, data.date_acquisition, data.date_mise_service or data.date_acquisition,
                     r3(D(data.valeur_ht)), r3(D(data.montant_tva)), data.tva_deductible, taux, r3(D(data.valeur_residuelle)),
                     data.fournisseur_id, data.fa_id, data.machine_id, (data.reference_facture or "").strip() or None, data.notes, iid))
    _audit(db, user, request, "IMMOBILISATION_MODIFIEE", i["code"], f"{i['code']} modifiée")
    return {"ok": True}


class Sortie(BaseModel):
    type: str                    # CESSION | REBUT | ANNULATION
    date_sortie: Optional[date] = None
    prix_cession: float = Field(0, ge=0)
    motif: Optional[str] = None


@router.post("/{iid}/sortie", dependencies=[Depends(require_roles_decorator(CHIEF))])
def sortie(iid: int, data: Sortie, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    from routes.tresorerie_comptes import check_periode
    i = q(db, "SELECT * FROM immobilisations WHERE id=%s", (iid,), fetch_one=True)
    if not i:
        raise HTTPException(404, "Immobilisation introuvable")
    if i["statut"] != "EN_SERVICE":
        raise HTTPException(409, "Immobilisation déjà sortie")
    t = (data.type or "").upper()
    if t == "ANNULATION":
        # Recorded by mistake: only while nothing of it is in a closed period
        check_periode(db, i["date_acquisition"], "L'acquisition")
        if len((data.motif or "").strip()) < 3:
            raise HTTPException(400, "Motif obligatoire")
        with tx(db) as cur:
            cur.execute("UPDATE immobilisations SET statut='ANNULEE', notes=COALESCE(notes,'') || %s WHERE id=%s",
                        (f"\nAnnulée : {data.motif.strip()}", iid))
        _audit(db, user, request, "IMMOBILISATION_ANNULEE", i["code"], f"{i['code']} annulée : {data.motif.strip()}")
        return {"ok": True}
    if t not in ("CESSION", "REBUT"):
        raise HTTPException(400, "Type de sortie : CESSION, REBUT ou ANNULATION")
    d = data.date_sortie or date.today()
    start = i["date_mise_service"] or i["date_acquisition"]
    if d < start:
        raise HTTPException(400, "La sortie ne peut précéder la mise en service")
    if t == "CESSION" and D(data.prix_cession) <= 0:
        raise HTTPException(400, "Prix de cession obligatoire (sinon : mise au rebut)")
    check_periode(db, d, "La sortie")
    statut = "CEDEE" if t == "CESSION" else "REBUTEE"
    with tx(db) as cur:
        cur.execute("""UPDATE immobilisations SET statut=%s, date_sortie=%s, prix_cession=%s,
                           notes=COALESCE(notes,'') || %s WHERE id=%s""",
                    (statut, d, r3(D(data.prix_cession)) if t == "CESSION" else 0,
                     f"\nSortie ({t.lower()}) : {data.motif.strip()}" if data.motif else "", iid))
    i2 = dict(i, statut=statut, date_sortie=d)
    vnc = r3(D(i["valeur_ht"]) + (ZERO if i["tva_deductible"] else D(i["montant_tva"])) - cumul_au(i2, d))
    resultat = r3(D(data.prix_cession) - vnc) if t == "CESSION" else -vnc
    _audit(db, user, request, "IMMOBILISATION_SORTIE", i["code"],
           f"{i['code']} {'cédée' if t == 'CESSION' else 'mise au rebut'} le {d} — VNC {vnc}, résultat {resultat}")
    return {"ok": True, "vnc": float(vnc), "resultat": float(resultat)}
