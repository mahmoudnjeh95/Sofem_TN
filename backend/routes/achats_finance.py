"""
SOFEM — Côté fournisseur : factures depuis plusieurs BR, règlements fournisseurs,
effets émis, retenue à la source faite par SOFEM, avoirs fournisseurs et retours,
échéancier, solde / relevé / balance âgée fournisseurs.

How a supplier invoice (factures_achat) is settled
  montant_paye = payment allocations (règlements VALIDE: espèces, virement, chèque,
                 traite, and the withholding SOFEM keeps — "RETENUE" lines)
               + supplier credit notes allocated
  The breakdown is in montant_avoir / montant_retenue. recompute_fa() does the sum.
  An issued cheque/traite settles the invoice when it is issued; if the bank
  rejects it, its amount is taken back off the allocations (the supplier is owed again).

Supplier credit = payments not allocated (advances) + credit notes not allocated.
"""
import io
import logging
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from auth import get_current_user, get_pdf_user, require_pdf_roles, require_roles_decorator
from database import atomic, get_db, log_activity, q, serialize, temp_numero
from routes.settings import get_all_settings
from routes.ventes_stock import D, EPS, Q4, company_rates, r3, tx, _post_movement, _rows, _user_nom
from routes.creances_ext import next_numero

logger = logging.getLogger("sofem-achats-finance")
router = APIRouter(tags=["achats-finance"])

ACH_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
READ_ROLES = ["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER", "SUPERVISOR", "CHEF_ATELIER"]
CHIEF_ROLES = ["ADMIN", "MANAGER"]
METHODES = {"ESPECES", "VIREMENT", "CHEQUE", "TRAITE", "RETENUE"}
EFFETS = {"CHEQUE", "TRAITE"}


def _audit(db, user, request, action, entity, eid, numero, summary):
    try:
        log_activity(db, action=action, entity_type=entity, entity_id=eid, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None,
                     changes_summary=summary)
    except Exception as e:
        logger.warning(f"audit {action} {numero}: {e}")


def _f(v):
    return float(v) if isinstance(v, Decimal) else v


def _dmy(v) -> str:
    """ISO date (or datetime) -> dd/mm/yyyy for printed documents."""
    v = str(v or "")[:10]
    return f"{v[8:10]}/{v[5:7]}/{v[0:4]}" if len(v) == 10 and v[4] == "-" else v


def _ser(rows):
    return serialize(_rows(rows))


# ════════════════════════════════════════════════════════════════
#  Settlement of a supplier invoice
# ════════════════════════════════════════════════════════════════

def recompute_fa(db, fa_id):
    """montant_paye / montant_avoir / montant_retenue and the derived status."""
    if not fa_id:
        return
    with tx(db) as cur:
        cur.execute("SELECT id, montant_ttc, statut FROM factures_achat WHERE id=%s FOR UPDATE", (fa_id,))
        fa = cur.fetchone()
        if not fa:
            return
        cur.execute("""
            SELECT
              COALESCE((SELECT SUM(a.montant) FROM paiement_fournisseur_affectations a
                        JOIN paiements_fournisseurs p ON p.id = a.paiement_id
                        WHERE a.fa_id = %(f)s AND p.statut = 'VALIDE'), 0) AS paye,
              COALESCE((SELECT SUM(a.montant) FROM avoir_fournisseur_affectations a
                        JOIN avoirs_fournisseurs av ON av.id = a.avoir_id
                        WHERE a.fa_id = %(f)s AND av.statut = 'VALIDE'), 0) AS avoir,
              COALESCE((SELECT SUM(l.montant) FROM paiement_fournisseur_lignes l
                        JOIN paiements_fournisseurs p ON p.id = l.paiement_id
                        WHERE l.fa_id = %(f)s AND l.methode = 'RETENUE' AND p.statut = 'VALIDE'), 0) AS retenue,
              (SELECT MAX(p.date_paiement) FROM paiement_fournisseur_affectations a
                        JOIN paiements_fournisseurs p ON p.id = a.paiement_id
                        WHERE a.fa_id = %(f)s AND p.statut = 'VALIDE') AS last_pay,
              EXISTS (SELECT 1 FROM paiement_fournisseur_affectations WHERE fa_id = %(f)s)
              OR EXISTS (SELECT 1 FROM avoir_fournisseur_affectations WHERE fa_id = %(f)s) AS tracked
        """, {"f": fa_id})
        r = cur.fetchone()
        paye, avoir = D(r["paye"]), D(r["avoir"])
        total = paye + avoir
        ttc = D(fa["montant_ttc"])
        statut = fa["statut"]
        if statut not in ("ANNULEE", "ANNULE"):
            if ttc > 0 and total >= ttc - EPS:
                statut = "PAYEE"
            elif total > EPS:
                statut = "PARTIELLE"
            elif statut in ("PAYEE", "PARTIELLE") and r["tracked"]:
                statut = "NEW"   # payments cancelled / rejected → owed again
        cur.execute("""UPDATE factures_achat SET montant_paye=%s, montant_avoir=%s, montant_retenue=%s, statut=%s,
                           date_paiement = CASE WHEN %s = 'PAYEE' THEN COALESCE(%s, date_paiement, CURRENT_DATE)
                                                ELSE (CASE WHEN %s THEN NULL ELSE date_paiement END) END,
                           updated_at=CURRENT_TIMESTAMP WHERE id=%s""",
                    (r3(total), r3(avoir), r3(D(r["retenue"])), statut, statut, r["last_pay"],
                     bool(r["tracked"]), fa_id))


def _fa_reste(cur, fa_id):
    cur.execute("SELECT montant_ttc - montant_paye AS r FROM factures_achat WHERE id=%s", (fa_id,))
    r = cur.fetchone()
    return D(r["r"]) if r else Decimal(0)


def _supplier(cur, fid):
    cur.execute("SELECT * FROM fournisseurs WHERE id=%s", (fid,))
    f = cur.fetchone()
    if not f:
        raise HTTPException(404, "Fournisseur introuvable")
    return f


# ════════════════════════════════════════════════════════════════
#  Supplier invoice from one or several receptions (BR)
# ════════════════════════════════════════════════════════════════

_BR_OPEN = """
    FROM bons_reception br
    JOIN bons_commande bc ON bc.id = br.bc_id
    LEFT JOIN factures_achat fa ON fa.id = br.fa_id
    WHERE br.statut IN ('COMPLET','PARTIEL') AND COALESCE(br.posted_to_stock, TRUE)
      AND NOT br.litige
      AND (br.fa_id IS NULL OR fa.statut IN ('ANNULEE','ANNULE'))
      AND NOT EXISTS (SELECT 1 FROM factures_achat x WHERE x.bc_id = br.bc_id
                      AND COALESCE(x.statut,'') NOT IN ('ANNULEE','ANNULE'))
"""


def _br_ht(cur_or_db, br_id):
    sql = """SELECT COALESCE(SUM(COALESCE(brl.quantite_recue, 0)
                     * COALESCE(NULLIF(brl.prix_unitaire, 0), brl.prix_unitaire_snapshot, bcl.prix_unitaire, 0)), 0) AS ht
             FROM br_lignes brl LEFT JOIN bc_lignes bcl ON bcl.id = brl.bc_ligne_id WHERE brl.br_id = %s"""
    if hasattr(cur_or_db, "execute"):
        cur_or_db.execute(sql, (br_id,))
        return D(cur_or_db.fetchone()["ht"])
    return D((q(cur_or_db, sql, (br_id,), fetch_one=True) or {}).get("ht"))


@router.get("/api/achats/fa/{fa_id}/historique", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def fa_historique(fa_id: int, db=Depends(get_db)):
    """Timeline of a supplier invoice, newest first: creation, goods receipts invoiced,
    payments (the share allocated to this invoice, withholding included) and credit notes.
    Each event: {type, date, numero, montant, statut, detail}. Read-only."""
    fa = q(db, "SELECT id, numero, numero_fournisseur, created_at, date_facture, montant_ttc FROM factures_achat WHERE id=%s",
           (fa_id,), fetch_one=True)
    if not fa:
        raise HTTPException(404, "Facture introuvable")
    fa = serialize(fa)
    events = [{"type": "CREATION", "date": fa.get("created_at") or fa.get("date_facture"), "numero": fa["numero"],
               "montant": fa.get("montant_ttc"), "statut": None, "detail": fa.get("numero_fournisseur")}]

    def add(kind, sql):
        for r in q(db, sql, (fa_id,)) or []:
            e = serialize(r)
            e["type"] = kind
            events.append(e)

    add("RECEPTION", """SELECT date_reception::text AS date, numero, NULL AS montant, statut, NULL AS detail
                        FROM bons_reception WHERE fa_id=%s""")
    # One event per payment; detail lists its means (e.g. "VIREMENT, RETENUE"), the withholding is part of the amount.
    add("PAIEMENT", """
        SELECT p.date_paiement::text AS date, p.numero, SUM(a.montant) AS montant, p.statut,
               (SELECT string_agg(DISTINCT l.methode, ', ') FROM paiement_fournisseur_lignes l WHERE l.paiement_id = p.id) AS detail
        FROM paiement_fournisseur_affectations a JOIN paiements_fournisseurs p ON p.id = a.paiement_id
        WHERE a.fa_id=%s GROUP BY p.id""")
    add("AVOIR", """
        SELECT av.date_avoir::text AS date, av.numero, SUM(a.montant) AS montant, av.statut, av.motif AS detail
        FROM avoir_fournisseur_affectations a JOIN avoirs_fournisseurs av ON av.id = a.avoir_id
        WHERE a.fa_id=%s GROUP BY av.id""")
    events.sort(key=lambda e: (str(e.get("date") or "")[:10], e["type"] != "CREATION"), reverse=True)
    return events


@router.get("/api/achats/br-a-facturer", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def br_a_facturer(fournisseur_id: Optional[int] = None, db=Depends(get_db)):
    """Confirmed receptions not invoiced yet (and not contested), per supplier."""
    params, extra = [], ""
    if fournisseur_id:
        extra, params = " AND bc.fournisseur_id = %s", [fournisseur_id]
    rows = _ser(q(db, f"""SELECT br.id, br.numero, br.date_reception, br.statut, bc.numero AS bc_numero,
                                 bc.fournisseur_id, COALESCE(f.nom, bc.fournisseur) AS fournisseur_nom
                          {_BR_OPEN.replace('LEFT JOIN factures_achat fa', 'LEFT JOIN fournisseurs f ON f.id = bc.fournisseur_id LEFT JOIN factures_achat fa')}
                          {extra} ORDER BY fournisseur_nom, br.date_reception, br.id""", params))
    for r in rows:
        r["montant_ht"] = float(_br_ht(db, r["id"]))
    contested = _ser(q(db, """SELECT br.id, br.numero, br.litige_motif, bc.fournisseur_id
                              FROM bons_reception br JOIN bons_commande bc ON bc.id = br.bc_id
                              WHERE br.litige AND br.fa_id IS NULL"""))
    return {"brs": rows, "litiges": contested}


class FAFromBRs(BaseModel):
    br_ids: List[int]
    numero_fournisseur: Optional[str] = None
    date_facture: Optional[date] = None
    date_echeance: Optional[date] = None
    montant_papier: Optional[float] = None        # TTC printed on the supplier's invoice
    ht_papier: Optional[float] = None             # HT printed on it: replaces the computed HT (rounding gap)
    tva_papier: Optional[float] = None            # VAT printed on it: the deductible VAT is the supplier's
    taux_tva: Optional[float] = None              # default: supplier's default, else company rate
    taux_par_ligne: Optional[Dict[int, float]] = None  # {br_ligne_id: rate}
    timbre: Optional[float] = None                # default: company timbre
    notes: Optional[str] = None


@router.post("/api/achats/fa/from-brs", status_code=201, dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def fa_from_brs(data: FAFromBRs, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """One supplier invoice for one or several receptions of the same supplier."""
    ids = sorted({int(i) for i in data.br_ids or []})
    if not ids:
        raise HTTPException(400, "Choisissez au moins un BR")
    cfg = get_all_settings(db)
    tva_co, _, timbre_co = company_rates(cfg)
    day = data.date_facture or date.today()
    from routes.tresorerie_comptes import check_periode
    check_periode(db, day, "La facture fournisseur")
    with tx(db) as cur:
        cur.execute(f"""SELECT br.*, bc.fournisseur_id, bc.numero AS bc_numero, bc.fournisseur
                        {_BR_OPEN} AND br.id = ANY(%s) ORDER BY br.id FOR UPDATE OF br""", (ids,))
        brs = cur.fetchall()
        if len(brs) != len(ids):
            cur.execute("""SELECT br.numero, br.statut, br.litige, br.fa_id FROM bons_reception br
                           WHERE br.id = ANY(%s)""", (ids,))
            bad = [b for b in cur.fetchall() if b["litige"] or b["fa_id"] or b["statut"] not in ("COMPLET", "PARTIEL")]
            why = "; ".join(f"{b['numero']}: " + ("contesté" if b["litige"] else "déjà facturé" if b["fa_id"]
                                                   else f"non confirmé ({b['statut']})") for b in bad)
            raise HTTPException(409, f"BR non facturable(s) — {why or 'déjà facturé(s) avec leur BC'}")
        fourn_ids = {b["fournisseur_id"] for b in brs}
        if len(fourn_ids) != 1 or None in fourn_ids:
            raise HTTPException(400, "Tous les BR doivent être du même fournisseur")
        f = _supplier(cur, fourn_ids.pop())
        taux_def = D(data.taux_tva) if data.taux_tva is not None else (
            D(f["tva_defaut"]) if f.get("tva_defaut") is not None else tva_co)
        per_line = {int(k): D(v) for k, v in (data.taux_par_ligne or {}).items()}
        cur.execute("""
            SELECT brl.id, brl.br_id, brl.quantite_recue, bcl.id AS bc_ligne_id,
                   COALESCE(brl.materiau_id, bcl.materiau_id) AS materiau_id,
                   COALESCE(bcl.description, m.nom, 'Article') AS description, COALESCE(bcl.unite, m.unite) AS unite,
                   COALESCE(NULLIF(brl.prix_unitaire, 0), brl.prix_unitaire_snapshot, bcl.prix_unitaire, 0) AS pu
            FROM br_lignes brl LEFT JOIN bc_lignes bcl ON bcl.id = brl.bc_ligne_id
            LEFT JOIN materiaux m ON m.id = COALESCE(brl.materiau_id, bcl.materiau_id)
            WHERE brl.br_id = ANY(%s) AND COALESCE(brl.quantite_recue, 0) > 0 ORDER BY brl.br_id, brl.id
        """, (ids,))
        lignes = cur.fetchall()
        if not lignes:
            raise HTTPException(400, "Aucune quantité reçue sur ces BR")
        ht = tva = Decimal(0)
        for l in lignes:
            l["taux"] = per_line.get(l["id"], taux_def)
            l["ht"] = r3(D(l["quantite_recue"]) * D(l["pu"]))
            l["tva"] = r3(l["ht"] * l["taux"] / 100)
            ht += l["ht"]
            tva += l["tva"]
        # The supplier's own figures win over ours when they only differ by rounding: the
        # deductible VAT and the debt are what the paper invoice says. The difference is
        # carried by the largest line. A larger gap means a wrong price or quantity: refused.
        def _align(field, key, paper, computed, label):
            nonlocal ht, tva
            if paper is None:
                return
            paper = r3(D(paper))
            diff = paper - computed
            if not diff:
                return
            tol = max(Decimal("1"), abs(computed) * Decimal("0.005"))
            if abs(diff) > tol:
                fr = lambda v: f"{float(v):,.3f}".replace(",", " ").replace(".", ",")
                raise HTTPException(400, f"{label} de la facture papier ({fr(paper)}) est trop loin du calcul ({fr(computed)}) : "
                                         "corrigez les prix ou quantités du BR plutôt que le total")
            big = max(lignes, key=lambda x: abs(x[key]))
            big[key] += diff
            if field == "ht":
                ht = paper
            else:
                tva = paper
        _align("ht", "ht", data.ht_papier, ht, "Le total HT")
        _align("tva", "tva", data.tva_papier, tva, "La TVA")
        timbre = r3(D(data.timbre)) if data.timbre is not None else timbre_co
        ttc = ht + tva + timbre
        delai = f.get("delai_paiement_jours")
        if delai is None:
            try:
                delai = int(float(cfg.get("delai_paiement_fournisseur_jours", cfg.get("delai_paiement_jours", 30))))
            except Exception:
                delai = 30
        echeance = data.date_echeance or (day + timedelta(days=int(delai)))
        numero = temp_numero("FA", db)
        rates = sorted({l["taux"] for l in lignes})
        cur.execute("""
            INSERT INTO factures_achat (numero, source, fournisseur_id, fournisseur, date_facture, date_echeance,
                numero_fournisseur, montant_papier, montant_ht, montant_tva, tva, timbre, montant_ttc, statut,
                cost_locked_at, cost_locked_by, notes)
            VALUES (%s,'BR',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'NEW',CURRENT_TIMESTAMP,%s,%s) RETURNING id
        """, (numero, f["id"], f["nom"], day, echeance, (data.numero_fournisseur or "").strip() or None,
              r3(D(data.montant_papier)) if data.montant_papier is not None else None,
              ht, tva, rates[-1], timbre, ttc, user.get("id"),
              data.notes or ("BR: " + ", ".join(b["numero"] for b in brs))))
        fa_id = cur.fetchone()["id"]
        for l in lignes:
            cur.execute("""INSERT INTO fa_lignes (fa_id, bc_ligne_id, br_ligne_id, materiau_id, description, quantite,
                               unite, prix_unitaire_snapshot, montant, taux_tva, montant_tva)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                        (fa_id, l["bc_ligne_id"], l["id"], l["materiau_id"], l["description"][:500],
                         l["quantite_recue"], l["unite"], l["pu"], l["ht"], l["taux"], l["tva"]))
        cur.execute("UPDATE bons_reception SET fa_id=%s WHERE id = ANY(%s)", (fa_id, ids))
    ecart = None
    if data.montant_papier is not None and abs(D(data.montant_papier) - ttc) > Decimal("0.0005"):
        ecart = float(r3(D(data.montant_papier) - ttc))
    _audit(db, user, request, "CREATE", "FA", fa_id, numero,
           f"FA {numero} ({data.numero_fournisseur or 's/n'}) {f['nom']} depuis {len(ids)} BR — TTC {ttc}"
           + (f" — ÉCART papier {ecart}" if ecart else ""))
    return {"id": fa_id, "fa_numero": numero, "numero": numero, "montant_ht": float(ht), "montant_tva": float(tva),
            "timbre": float(timbre), "montant_ttc": float(ttc), "date_echeance": str(echeance), "ecart_papier": ecart,
            "message": f"Facture achat {numero} créée" + (f" — attention: écart de {ecart} TND avec la facture papier" if ecart else "")}


class Litige(BaseModel):
    motif: str


@router.post("/api/achats/br/{br_id}/litige", dependencies=[Depends(require_roles_decorator(READ_ROLES))])
def contester_br(br_id: int, data: Litige, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Reception contested with the supplier (wrong grade, damaged sheets, short weight):
    it can't be invoiced until the dispute is lifted. Stock is not changed."""
    if len((data.motif or "").strip()) < 3:
        raise HTTPException(400, "Motif de contestation obligatoire")
    br = q(db, "SELECT id, numero, fa_id FROM bons_reception WHERE id=%s", (br_id,), fetch_one=True)
    if not br:
        raise HTTPException(404, "BR introuvable")
    if br.get("fa_id"):
        f = q(db, "SELECT statut FROM factures_achat WHERE id=%s", (br["fa_id"],), fetch_one=True) or {}
        if f.get("statut") not in ("ANNULEE", "ANNULE"):
            raise HTTPException(409, "BR déjà facturé: faites un avoir fournisseur")
    with tx(db) as cur:
        cur.execute("UPDATE bons_reception SET litige=TRUE, litige_motif=%s, litige_le=CURRENT_TIMESTAMP WHERE id=%s",
                    (data.motif.strip(), br_id))
    _audit(db, user, request, "LITIGE", "BR", br_id, br["numero"], f"BR {br['numero']} contesté: {data.motif}")
    return {"ok": True}


@router.delete("/api/achats/br/{br_id}/litige", dependencies=[Depends(require_roles_decorator(READ_ROLES))])
def lever_litige(br_id: int, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    br = q(db, "SELECT id, numero, litige_motif FROM bons_reception WHERE id=%s", (br_id,), fetch_one=True)
    if not br:
        raise HTTPException(404, "BR introuvable")
    with tx(db) as cur:
        cur.execute("""UPDATE bons_reception SET litige=FALSE,
                           notes = COALESCE(notes,'') || %s WHERE id=%s""",
                    (f"\n[Litige levé] {br.get('litige_motif') or ''}", br_id))
    _audit(db, user, request, "LITIGE_LEVE", "BR", br_id, br["numero"], f"Litige levé sur {br['numero']}")
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  Supplier payments (règlements fournisseurs)
# ════════════════════════════════════════════════════════════════

class PFLigne(BaseModel):
    methode: str
    montant: Optional[float] = None
    reference: Optional[str] = None
    banque: Optional[str] = None
    date_echeance: Optional[date] = None
    fa_id: Optional[int] = None      # RETENUE: the invoice the withholding is on
    taux: Optional[float] = None     # RETENUE rate (default: supplier's, else the nature's)
    nature: Optional[str] = None     # RETENUE nature (default: supplier's, else ACHATS)
    compte_id: Optional[int] = None  # treasury account paid from (default: caisse / banque)


class PFAffect(BaseModel):
    fa_id: int
    montant: float


class PaiementIn(BaseModel):
    fournisseur_id: int
    date_paiement: Optional[date] = None
    lignes: List[PFLigne]
    affectations: Optional[List[PFAffect]] = None
    auto: bool = True               # no affectations given → oldest due first
    confirmer_especes: bool = False
    notes: Optional[str] = None


def nature_retenue(f) -> str:
    from fiscal import NATURES_RETENUE
    n = (f.get("nature_retenue") or "ACHATS").upper()
    return n if n in NATURES_RETENUE else "ACHATS"


def retenue_fournisseur_taux(cfg, f, nature=None):
    """Rate withheld on a supplier: its own rate if set, else the rate of the nature of
    the operation (achats 1 %, honoraires 10 %, loyers 10 %, non-résidents 15 % by default)."""
    from fiscal import NATURES_RETENUE
    if f.get("taux_retenue") is not None:
        return D(f["taux_retenue"])
    _, key, default, _ = NATURES_RETENUE[nature or nature_retenue(f)]
    return D(cfg.get(key, default), default) if key else Decimal(0)


def next_rs_certificat(cur, day) -> str:
    """RS-YYYY-NNN: one sequence for every withholding certificate SOFEM issues
    (supplier payments and paid expenses), gap-free per year."""
    year = day.year
    cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (f"paiement_fournisseur_lignes:RS:{year}",))
    pat = f"^RS-{year}-[0-9]+$"
    cur.execute("""SELECT COALESCE(MAX(n), 0) + 1 AS n FROM (
                       SELECT CAST(SPLIT_PART(numero_certificat, '-', 3) AS INTEGER) AS n
                       FROM paiement_fournisseur_lignes WHERE numero_certificat ~ %s
                       UNION ALL
                       SELECT CAST(SPLIT_PART(retenue_certificat, '-', 3) AS INTEGER)
                       FROM charges WHERE retenue_certificat ~ %s) x""", (pat, pat))
    return f"RS-{year}-{int(cur.fetchone()['n']):03d}"


def retenue_seuil_applicable(cfg, nature, ttc) -> bool:
    """Purchases of goods and services are withheld only from the threshold (1 000 DT TTC);
    fees, rents and non-residents from the first dinar."""
    from fiscal import NATURES_RETENUE
    if not NATURES_RETENUE[nature][3]:
        return True
    return D(ttc) >= D(cfg.get("retenue_fournisseur_seuil", 1000), "1000")


def _open_fas(cur, fournisseur_id):
    cur.execute("""SELECT id, numero, montant_ttc - montant_paye AS reste,
                          COALESCE(date_echeance, date_facture) AS ech
                   FROM factures_achat WHERE fournisseur_id=%s AND COALESCE(statut,'') NOT IN ('ANNULEE','ANNULE')
                     AND montant_ttc - montant_paye > 0.0005
                   ORDER BY COALESCE(date_echeance, date_facture), id""", (fournisseur_id,))
    return cur.fetchall()


@router.post("/api/achats/paiements", status_code=201, dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
@atomic
def create_paiement(data: PaiementIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    cfg = get_all_settings(db)
    day = data.date_paiement or date.today()
    from routes.tresorerie_comptes import check_periode
    check_periode(db, day, "Le règlement")
    with tx(db) as cur:
        f = _supplier(cur, data.fournisseur_id)
        lignes, total, cash = [], Decimal(0), Decimal(0)
        alloc = {}   # fa_id → amount
        for i, l in enumerate(data.lignes, 1):
            m = (l.methode or "").upper()
            if m not in METHODES:
                raise HTTPException(400, f"Ligne {i}: moyen invalide ({', '.join(sorted(METHODES))})")
            rec = {"methode": m, "reference": (l.reference or "").strip() or None, "banque": l.banque,
                   "date_echeance": l.date_echeance, "fa_id": None, "taux": None, "base": None,
                   "compte_id": l.compte_id}
            if m == "RETENUE":
                if not l.fa_id:
                    raise HTTPException(400, f"Ligne {i}: la retenue à la source porte sur une facture (fa_id)")
                cur.execute("SELECT * FROM factures_achat WHERE id=%s FOR UPDATE", (l.fa_id,))
                fa = cur.fetchone()
                if not fa or fa["fournisseur_id"] != f["id"]:
                    raise HTTPException(400, f"Ligne {i}: facture d'un autre fournisseur")
                cur.execute("""SELECT 1 FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p
                               ON p.id = l.paiement_id WHERE l.fa_id=%s AND l.methode='RETENUE' AND p.statut='VALIDE'""",
                            (fa["id"],))
                if cur.fetchone():
                    raise HTTPException(409, f"Retenue déjà faite sur {fa['numero']}")
                nature = (getattr(l, "nature", None) or nature_retenue(f)).upper()
                from fiscal import NATURES_RETENUE
                if nature not in NATURES_RETENUE or nature == "AUCUNE":
                    raise HTTPException(400, f"Ligne {i}: nature de retenue invalide")
                if not retenue_seuil_applicable(cfg, nature, fa["montant_ttc"]):
                    raise HTTPException(400, f"Ligne {i}: {fa['numero']} ({r3(D(fa['montant_ttc']))} TND TTC) est sous le seuil "
                                             f"de {D(cfg.get('retenue_fournisseur_seuil', 1000), '1000')} TND : pas de retenue à la source")
                taux = D(l.taux) if l.taux is not None else retenue_fournisseur_taux(cfg, f, nature)
                rec["nature"] = nature
                # Base: TTC without the stamp duty, the same figure the TEJ return declares
                base = D(fa["montant_ttc"]) - D(fa.get("timbre") or 0)
                montant = r3(D(l.montant)) if l.montant is not None else r3(base * taux / 100)
                rec.update(fa_id=fa["id"], taux=taux, base=base, statut="RETENU", montant=montant)
                alloc[fa["id"]] = alloc.get(fa["id"], Decimal(0)) + montant
            else:
                montant = r3(D(l.montant))
                rec.update(statut="EMIS" if m in EFFETS else "DEBITE", montant=montant)
                if m in EFFETS and not rec["reference"]:
                    raise HTTPException(400, f"Ligne {i}: n° du {m.lower()} obligatoire")
                if m == "ESPECES":
                    cash += montant
            if montant <= 0:
                raise HTTPException(400, f"Ligne {i}: montant invalide")
            total += montant
            lignes.append(rec)
        if not lignes:
            raise HTTPException(400, "Au moins une ligne de règlement")
        plafond = D(cfg.get("plafond_especes_fournisseur", 5000), "5000")
        if cash >= plafond and not data.confirmer_especes:
            raise HTTPException(409, f"Paiement en espèces de {cash} TND ≥ {plafond} TND : confirmez "
                                     "(au-delà, la charge peut ne pas être déductible)")
        # Allocation of the money (withholding lines are already bound to their invoice)
        money = total - sum(alloc.values(), Decimal(0))
        if data.affectations:
            # An amount typed on an invoice is what this payment settles on it, the
            # withholding included: only the rest is money allocated.
            for a in data.affectations:
                rs_here = alloc.get(a.fa_id, Decimal(0))
                alloc[a.fa_id] = rs_here + max(Decimal(0), r3(D(a.montant)) - rs_here)
        elif data.auto:
            reste_money = money
            for fa in _open_fas(cur, f["id"]):
                if reste_money <= EPS:
                    break
                room = D(fa["reste"]) - alloc.get(fa["id"], Decimal(0))
                take = min(room, reste_money)
                if take > EPS:
                    alloc[fa["id"]] = alloc.get(fa["id"], Decimal(0)) + take
                    reste_money -= take
        # A withholding is made when its invoice is paid: money paid on other invoices only does not withhold on this one
        rs_par_fa = {}
        for r in lignes:
            if r["methode"] == "RETENUE":
                rs_par_fa[r["fa_id"]] = rs_par_fa.get(r["fa_id"], Decimal(0)) + r["montant"]
        payees = {i for i, m in alloc.items() if m - rs_par_fa.get(i, Decimal(0)) > EPS}
        for fa_id, rs in rs_par_fa.items():
            if payees and fa_id not in payees and rs < _fa_reste(cur, fa_id) - EPS:
                cur.execute("SELECT numero FROM factures_achat WHERE id=%s", (fa_id,))
                raise HTTPException(400, f"Retenue à la source sur {cur.fetchone()['numero']} : ce règlement ne paie rien sur cette "
                                         "facture. Retirez la retenue, ou affectez-lui un montant")
        if sum(alloc.values(), Decimal(0)) > total + EPS:
            raise HTTPException(400, "Le total affecté dépasse le règlement")
        for fa_id, m in sorted(alloc.items()):   # same order for everybody: two payments never wait for each other
            cur.execute("SELECT fournisseur_id, numero, statut FROM factures_achat WHERE id=%s FOR UPDATE", (fa_id,))
            fa = cur.fetchone()
            if not fa or fa["fournisseur_id"] != f["id"] or fa["statut"] in ("ANNULEE", "ANNULE"):
                raise HTTPException(400, f"Facture {fa_id} introuvable, annulée ou d'un autre fournisseur")
            if m > _fa_reste(cur, fa_id) + EPS:
                raise HTTPException(409, f"{fa['numero']}: affectation {m} > reste {_fa_reste(cur, fa_id)}")
        numero = next_numero(cur, "paiements_fournisseurs", "PF", day)
        cur.execute("""INSERT INTO paiements_fournisseurs (numero, fournisseur_id, date_paiement, montant_total, notes, created_by)
                       VALUES (%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (numero, f["id"], day, total, data.notes, user.get("id")))
        pid = cur.fetchone()["id"]
        for rec in lignes:
            cert = next_rs_certificat(cur, day) if rec["methode"] == "RETENUE" else None
            cur.execute("""INSERT INTO paiement_fournisseur_lignes (paiement_id, methode, montant, reference, banque,
                               date_echeance, statut, date_debit, fa_id, taux, base, numero_certificat, compte_id, nature_retenue)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                        (pid, rec["methode"], rec["montant"], rec["reference"], rec["banque"], rec["date_echeance"],
                         rec["statut"], day if rec["statut"] == "DEBITE" else None, rec["fa_id"], rec["taux"],
                         rec["base"], cert, rec["compte_id"] if rec["methode"] != "RETENUE" else None, rec.get("nature")))
        for fa_id, m in alloc.items():
            if m > EPS:
                cur.execute("INSERT INTO paiement_fournisseur_affectations (paiement_id, fa_id, montant) VALUES (%s,%s,%s)",
                            (pid, fa_id, r3(m)))
    for fa_id in alloc:
        recompute_fa(db, fa_id)
    _audit(db, user, request, "PAIEMENT_FOURNISSEUR", "FOURNISSEUR", f["id"], numero,
           f"{numero}: {total} TND à {f['nom']} — " + ", ".join(f"{r['methode']} {r['montant']}" for r in lignes))
    return paiement_detail(db, pid)


def paiement_detail(db, pid):
    p = q(db, """SELECT p.*, f.nom AS fournisseur_nom FROM paiements_fournisseurs p
                 LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id WHERE p.id=%s""", (pid,), fetch_one=True)
    if not p:
        raise HTTPException(404, "Règlement introuvable")
    p = serialize(p)
    p["lignes"] = _ser(q(db, """SELECT l.*, fa.numero AS fa_numero FROM paiement_fournisseur_lignes l
                                LEFT JOIN factures_achat fa ON fa.id = l.fa_id WHERE l.paiement_id=%s ORDER BY l.id""", (pid,)))
    p["affectations"] = _ser(q(db, """SELECT a.*, fa.numero AS fa_numero, fa.numero_fournisseur FROM paiement_fournisseur_affectations a
                                      JOIN factures_achat fa ON fa.id = a.fa_id WHERE a.paiement_id=%s ORDER BY a.id""", (pid,)))
    alloc = sum(float(a["montant"]) for a in p["affectations"])
    rej = sum(float(l["montant_rejete"] or 0) for l in p["lignes"])
    p["montant_affecte"] = round(alloc, 3)
    p["disponible"] = round(float(p["montant_total"]) - alloc - rej, 3) if p["statut"] == "VALIDE" else 0.0
    return p


@router.get("/api/achats/paiements", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def list_paiements(fournisseur_id: Optional[int] = None, db=Depends(get_db)):
    sql = """SELECT p.*, f.nom AS fournisseur_nom,
                    (SELECT string_agg(l.methode || ' ' || l.montant::text, ' + ' ORDER BY l.id)
                     FROM paiement_fournisseur_lignes l WHERE l.paiement_id = p.id) AS moyens,
                    (SELECT string_agg(fa.numero, ', ') FROM paiement_fournisseur_affectations a
                     JOIN factures_achat fa ON fa.id = a.fa_id WHERE a.paiement_id = p.id) AS factures,
                    p.montant_total - COALESCE((SELECT SUM(montant) FROM paiement_fournisseur_affectations
                                                WHERE paiement_id = p.id), 0)
                      - COALESCE((SELECT SUM(montant_rejete) FROM paiement_fournisseur_lignes
                                  WHERE paiement_id = p.id), 0) AS disponible
             FROM paiements_fournisseurs p LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id"""
    params = []
    if fournisseur_id:
        sql += " WHERE p.fournisseur_id=%s"; params.append(fournisseur_id)
    return _ser(q(db, sql + " ORDER BY p.date_paiement DESC, p.id DESC", params))


@router.get("/api/achats/paiements/{pid}", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def get_paiement(pid: int, db=Depends(get_db)):
    return paiement_detail(db, pid)


@router.post("/api/achats/paiements/{pid}/affecter", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
@atomic
def affecter_paiement(pid: int, data: PFAffect, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Use an advance (payment not allocated) on an invoice."""
    with tx(db) as cur:
        cur.execute("SELECT * FROM paiements_fournisseurs WHERE id=%s FOR UPDATE", (pid,))
        p = cur.fetchone()
        if not p or p["statut"] != "VALIDE":
            raise HTTPException(404, "Règlement introuvable ou annulé")
        cur.execute("""SELECT %s - COALESCE((SELECT SUM(montant) FROM paiement_fournisseur_affectations WHERE paiement_id=%s),0)
                              - COALESCE((SELECT SUM(montant_rejete) FROM paiement_fournisseur_lignes WHERE paiement_id=%s),0) AS d""",
                    (p["montant_total"], pid, pid))
        dispo = D(cur.fetchone()["d"])
        cur.execute("SELECT fournisseur_id, numero FROM factures_achat WHERE id=%s FOR UPDATE", (data.fa_id,))
        fa = cur.fetchone()
        if not fa or fa["fournisseur_id"] != p["fournisseur_id"]:
            raise HTTPException(400, "Facture d'un autre fournisseur")
        m = r3(D(data.montant))
        if m <= 0 or m > dispo + EPS or m > _fa_reste(cur, data.fa_id) + EPS:
            raise HTTPException(409, f"Montant invalide (disponible {dispo}, reste {_fa_reste(cur, data.fa_id)})")
        cur.execute("INSERT INTO paiement_fournisseur_affectations (paiement_id, fa_id, montant) VALUES (%s,%s,%s)",
                    (pid, data.fa_id, m))
    recompute_fa(db, data.fa_id)
    _audit(db, user, request, "PAIEMENT_AFFECT", "FOURNISSEUR", p["fournisseur_id"], p["numero"],
           f"{p['numero']}: {m} affectés à {fa['numero']}")
    return {"ok": True}


class Annulation(BaseModel):
    motif: str


@router.post("/api/achats/paiements/{pid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF_ROLES))])
@atomic
def annuler_paiement(pid: int, data: Annulation, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    if len((data.motif or "").strip()) < 3:
        raise HTTPException(400, "Motif obligatoire")
    with tx(db) as cur:
        cur.execute("SELECT * FROM paiements_fournisseurs WHERE id=%s FOR UPDATE", (pid,))
        p = cur.fetchone()
        if not p or p["statut"] != "VALIDE":
            raise HTTPException(409, "Règlement introuvable ou déjà annulé")
        cur.execute("SELECT DISTINCT fa_id FROM paiement_fournisseur_affectations WHERE paiement_id=%s", (pid,))
        touched = [r["fa_id"] for r in cur.fetchall()]
        cur.execute("UPDATE paiements_fournisseurs SET statut='ANNULE', annule_motif=%s WHERE id=%s", (data.motif.strip(), pid))
    for fa_id in touched:
        recompute_fa(db, fa_id)
    _audit(db, user, request, "PAIEMENT_ANNULE", "FOURNISSEUR", p["fournisseur_id"], p["numero"], f"Annulé: {data.motif}")
    return {"ok": True}


class EffetUpdate(BaseModel):
    statut: str            # DEBITE | REJETE
    date: Optional[date] = None
    motif: Optional[str] = None


@router.put("/api/achats/paiements/lignes/{lid}/effet", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
@atomic
def update_effet(lid: int, data: EffetUpdate, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """An issued cheque/traite: debited by the bank, or rejected (the supplier is owed again)."""
    statut = (data.statut or "").upper()
    if statut not in ("DEBITE", "REJETE"):
        raise HTTPException(400, "Statut: DEBITE ou REJETE")
    touched = []
    with tx(db) as cur:
        cur.execute("""SELECT l.*, p.statut AS p_statut, p.montant_total, p.numero AS p_numero, p.fournisseur_id
                       FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
                       WHERE l.id=%s FOR UPDATE OF l""", (lid,))
        l = cur.fetchone()
        if not l or l["methode"] not in EFFETS:
            raise HTTPException(404, "Effet introuvable")
        if l["p_statut"] != "VALIDE" or l["statut"] != "EMIS":
            raise HTTPException(409, f"Effet déjà {l['statut'].lower()} ou règlement annulé")
        if statut == "DEBITE":
            cur.execute("UPDATE paiement_fournisseur_lignes SET statut='DEBITE', date_debit=%s WHERE id=%s",
                        (data.date or date.today(), lid))
        else:
            if len((data.motif or "").strip()) < 3:
                raise HTTPException(400, "Motif du rejet obligatoire")
            amount = D(l["montant"])
            # Free the payment's unallocated part first, then take allocations back (latest first)
            cur.execute("""SELECT %s - COALESCE((SELECT SUM(montant) FROM paiement_fournisseur_affectations WHERE paiement_id=%s),0)
                                  - COALESCE((SELECT SUM(montant_rejete) FROM paiement_fournisseur_lignes WHERE paiement_id=%s),0) AS d""",
                        (l["montant_total"], l["paiement_id"], l["paiement_id"]))
            need = amount - max(Decimal(0), D(cur.fetchone()["d"]))
            cur.execute("""SELECT a.* FROM paiement_fournisseur_affectations a WHERE a.paiement_id=%s
                           AND NOT EXISTS (SELECT 1 FROM paiement_fournisseur_lignes r WHERE r.paiement_id=a.paiement_id
                                           AND r.methode='RETENUE' AND r.fa_id=a.fa_id AND r.montant >= a.montant)
                           ORDER BY a.id DESC""", (l["paiement_id"],))
            for a in cur.fetchall():
                if need <= EPS:
                    break
                take = min(D(a["montant"]), need)
                if take >= D(a["montant"]) - EPS:
                    cur.execute("DELETE FROM paiement_fournisseur_affectations WHERE id=%s", (a["id"],))
                else:
                    cur.execute("UPDATE paiement_fournisseur_affectations SET montant = montant - %s WHERE id=%s",
                                (take, a["id"]))
                touched.append(a["fa_id"])
                need -= take
            cur.execute("""UPDATE paiement_fournisseur_lignes SET statut='REJETE', date_debit=%s, motif_rejet=%s,
                               montant_rejete=%s WHERE id=%s""",
                        (data.date or date.today(), data.motif.strip(), amount, lid))
    for fa_id in set(touched):
        recompute_fa(db, fa_id)
    _audit(db, user, request, "EFFET_" + statut, "FOURNISSEUR", l["fournisseur_id"], l["p_numero"],
           f"{l['methode']} {l['reference']} ({l['montant']}) → {statut}" + (f": {data.motif}" if data.motif else ""))
    return {"ok": True, "statut": statut}


@router.get("/api/achats/effets", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def list_effets(statut: Optional[str] = "EMIS", db=Depends(get_db)):
    """Cheques and traites SOFEM issued (default: not yet debited), by due date."""
    sql = """SELECT l.*, p.numero AS paiement_numero, p.date_paiement, f.nom AS fournisseur_nom, p.fournisseur_id
             FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
             LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
             WHERE l.methode IN ('CHEQUE','TRAITE') AND p.statut = 'VALIDE'"""
    params = []
    if statut:
        sql += " AND l.statut=%s"; params.append(statut.upper())
    return _ser(q(db, sql + " ORDER BY l.date_echeance NULLS LAST, l.id", params))


# ── Withholding SOFEM made (to declare monthly, certificate for the supplier) ──

@router.get("/api/achats/retenues", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def list_retenues_fournisseurs(year: Optional[int] = None, month: Optional[int] = None, db=Depends(get_db)):
    sql = """SELECT l.id, l.numero_certificat, l.montant, l.taux, l.base, p.date_paiement, p.numero AS paiement_numero,
                    COALESCE(l.nature_retenue, f.nature_retenue, 'ACHATS') AS nature,
                    fa.numero AS fa_numero, fa.numero_fournisseur, f.nom AS fournisseur_nom, f.matricule_fiscal
             FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
             LEFT JOIN factures_achat fa ON fa.id = l.fa_id LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
             WHERE l.methode = 'RETENUE' AND p.statut = 'VALIDE'"""
    params = []
    if year and month:
        sql += " AND EXTRACT(YEAR FROM p.date_paiement)=%s AND EXTRACT(MONTH FROM p.date_paiement)=%s"
        params += [year, month]
    rows = _ser(q(db, sql + " ORDER BY p.date_paiement, l.id", params))
    from fiscal import NATURES_RETENUE
    par_nature = {}
    for r in rows:
        k = par_nature.setdefault(r["nature"], {"nature": r["nature"], "libelle": NATURES_RETENUE.get(r["nature"], (r["nature"],))[0],
                                                "base": 0.0, "montant": 0.0, "nb": 0})
        k["base"] = round(k["base"] + float(r["base"] or 0), 3)
        k["montant"] = round(k["montant"] + float(r["montant"] or 0), 3)
        k["nb"] += 1
    return {"retenues": rows, "total": round(sum(float(r["montant"]) for r in rows), 3),
            "par_nature": list(par_nature.values())}


@router.get("/api/achats/retenues/{lid}/certificat")
def certificat_retenue(lid: int, user=Depends(require_pdf_roles(READ_ROLES)), db=Depends(get_db)):
    r = q(db, """SELECT l.*, p.date_paiement, fa.numero AS fa_numero, fa.numero_fournisseur, fa.date_facture,
                        f.nom AS fournisseur_nom, f.matricule_fiscal, f.adresse, f.ville
                 FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
                 LEFT JOIN factures_achat fa ON fa.id = l.fa_id LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
                 WHERE l.id=%s AND l.methode='RETENUE'""", (lid,), fetch_one=True)
    if not r:
        raise HTTPException(404, "Retenue introuvable")
    r = dict(r)
    r["piece"] = f"{r.get('numero_fournisseur') or r.get('fa_numero')} du {_dmy(r.get('date_facture'))}"
    return certificat_pdf(db, r, r["numero_certificat"] or f"RS-{lid}")


def certificat_pdf(db, r, num):
    """The withholding certificate given to the supplier (supplier payment or paid expense).
    ``r``: fournisseur_nom, matricule_fiscal, adresse, ville, piece, date_paiement, base,
    nature_retenue, taux, montant."""
    from routes.devis import _load_cfg, _pdf_colors
    from routes.facture import draw_header, draw_footer, montant_en_toutes_lettres_fr
    cfg, s = _load_cfg(db)
    co = _pdf_colors(cfg)
    W, H = A4
    buf = io.BytesIO()
    now = datetime.now().strftime("%d/%m/%Y")
    c = rl_canvas.Canvas(buf, pagesize=A4)
    draw_header(c, W, H, colors, "CERTIFICAT DE RETENUE", num, now, cfg=cfg)
    y = H - 70 * mm
    rows = [
        ("Payeur (retenue effectuée par)", f"{s['nom']} — MF {s['mf']}"),
        ("Adresse du payeur", f"{s['addr']}, {s['ville']}"),
        ("Bénéficiaire", r["fournisseur_nom"] or "—"),
        ("Matricule fiscal du bénéficiaire", r.get("matricule_fiscal") or "—"),
        ("Adresse du bénéficiaire", ", ".join(x for x in [r.get("adresse"), r.get("ville")] if x) or "—"),
        ("Facture", r.get("piece") or "—"),
        ("Date du paiement", _dmy(r["date_paiement"])),
        ("Montant brut (base)", f"{float(r['base'] or 0):.3f} TND"),
        ("Nature de l'opération", __import__("fiscal").NATURES_RETENUE.get(r.get("nature_retenue") or "ACHATS", ("—",))[0]),
        ("Taux de la retenue", f"{float(r['taux'] or 0):g} %"),
        ("Montant retenu", f"{float(r['montant']):.3f} TND"),
        ("Montant net payé", f"{float(r['base'] or 0) - float(r['montant']):.3f} TND"),
    ]
    for lbl, val in rows:
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8.5); c.drawString(20 * mm, y, lbl)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9.5); c.drawString(85 * mm, y, str(val)[:70])
        y -= 9 * mm
    c.setFont("Helvetica", 8.5)
    c.drawString(20 * mm, y - 4 * mm, "Arrêté le montant retenu à: " + montant_en_toutes_lettres_fr(float(r["montant"])))
    c.drawString(W - 75 * mm, y - 25 * mm, "Cachet et signature du payeur")
    draw_footer(c, W, colors, num, now, s["nom"], s["tag"], s["addr"], s["ville"], s["web"], s["mf"], s["pied"], cfg=cfg)
    c.save()
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{num}.pdf"'})


# ════════════════════════════════════════════════════════════════
#  Supplier credit notes (returns / price reductions)
# ════════════════════════════════════════════════════════════════

class AFLigne(BaseModel):
    materiau_id: Optional[int] = None
    description: Optional[str] = None
    quantite: float
    prix_unitaire_ht: float
    taux_tva: Optional[float] = None
    action_stock: str = "AUCUN"          # RETOURNER (goods sent back: stock out) | AUCUN
    lot_numero: Optional[str] = None


class AvoirFournIn(BaseModel):
    fournisseur_id: int
    fa_id: Optional[int] = None
    reference_fournisseur: Optional[str] = None
    date_avoir: Optional[date] = None
    motif: str
    lignes: List[AFLigne]


@router.post("/api/achats/avoirs", status_code=201, dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
@atomic
def create_avoir_fournisseur(data: AvoirFournIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    from routes.ventes_stock import lots_on_hand
    if len((data.motif or "").strip()) < 3:
        raise HTTPException(400, "Motif obligatoire")
    cfg = get_all_settings(db)
    tva_co, _, _ = company_rates(cfg)
    day = data.date_avoir or date.today()
    from routes.tresorerie_comptes import check_periode
    check_periode(db, day, "L'avoir fournisseur")
    with tx(db) as cur:
        f = _supplier(cur, data.fournisseur_id)
        fa = None
        if data.fa_id:
            cur.execute("SELECT * FROM factures_achat WHERE id=%s FOR UPDATE", (data.fa_id,))
            fa = cur.fetchone()
            if not fa or fa["fournisseur_id"] != f["id"] or fa["statut"] in ("ANNULEE", "ANNULE"):
                raise HTTPException(400, "Facture introuvable, annulée ou d'un autre fournisseur")
        lignes = []
        for i, l in enumerate(data.lignes, 1):
            qte, pu = D(l.quantite), D(l.prix_unitaire_ht)
            if qte <= 0 or pu < 0:
                continue
            act = (l.action_stock or "AUCUN").upper()
            if act not in ("RETOURNER", "AUCUN"):
                raise HTTPException(400, f"Ligne {i}: action stock RETOURNER ou AUCUN")
            mat = None
            if l.materiau_id:
                cur.execute("SELECT id, nom, unite, COALESCE(prix_wac, prix_unitaire, 0) AS wac FROM materiaux WHERE id=%s",
                            (l.materiau_id,))
                mat = cur.fetchone()
                if not mat:
                    raise HTTPException(404, f"Ligne {i}: matériau introuvable")
            if act == "RETOURNER" and not mat:
                raise HTTPException(400, f"Ligne {i}: choisissez le matériau renvoyé")
            taux = D(l.taux_tva) if l.taux_tva is not None else (
                D(f["tva_defaut"]) if f.get("tva_defaut") is not None else tva_co)
            ht = r3(qte * pu)
            lignes.append({"mat": mat, "desc": (l.description or (mat or {}).get("nom") or "Avoir").strip(),
                           "qte": qte, "pu": pu, "taux": taux, "ht": ht, "tva": r3(ht * taux / 100),
                           "act": act, "lot": (l.lot_numero or "").strip() or None})
        if not lignes:
            raise HTTPException(400, "Aucune ligne")
        ht = sum((l["ht"] for l in lignes), Decimal(0))
        tva = sum((l["tva"] for l in lignes), Decimal(0))
        ttc = ht + tva
        numero = next_numero(cur, "avoirs_fournisseurs", "AVF", day)
        cur.execute("""INSERT INTO avoirs_fournisseurs (numero, fournisseur_id, fa_id, reference_fournisseur, date_avoir,
                           motif, montant_ht, montant_tva, montant_ttc, created_by)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (numero, f["id"], data.fa_id, data.reference_fournisseur, day, data.motif.strip(), ht, tva, ttc,
                     user.get("id")))
        aid = cur.fetchone()["id"]
        for mid in sorted({int(l["mat"]["id"]) for l in lignes if l["act"] == "RETOURNER"}):
            cur.execute("SELECT id FROM materiaux WHERE id=%s FOR UPDATE", (mid,))
        for l in lignes:
            cost = None
            if l["act"] == "RETOURNER":
                info = lots_on_hand(cur, int(l["mat"]["id"]))
                if l["lot"]:
                    have = next((x["quantite"] for x in info["lots"] if x["lot_numero"] == l["lot"]), Decimal(0))
                    lot_info = next((x for x in info["lots"] if x["lot_numero"] == l["lot"]), None)
                else:
                    have, lot_info = info["stock_actuel"], None
                if have + EPS < l["qte"]:
                    raise HTTPException(409, f"« {l['desc']} »: stock {have} < {l['qte']} à renvoyer")
                cost = (lot_info or {}).get("unit_cost") or D(l["mat"]["wac"])
                _post_movement(cur, int(l["mat"]["id"]), "SORTIE", l["qte"], l["lot"],
                               (lot_info or {}).get("date_expiration"), D(cost).quantize(Q4),
                               f"Retour fournisseur {numero}", aid, numero, doc_type="AVOIR_FOURN")
            cur.execute("""INSERT INTO avoir_fournisseur_lignes (avoir_id, materiau_id, description, quantite, prix_unitaire_ht,
                               taux_tva, montant_ht, montant_tva, action_stock, lot_numero, unit_cost)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                        (aid, (l["mat"] or {}).get("id"), l["desc"][:500], l["qte"], l["pu"], l["taux"], l["ht"], l["tva"],
                         l["act"], l["lot"], D(cost).quantize(Q4) if cost is not None else None))
        if fa:
            alloc = min(ttc, max(Decimal(0), _fa_reste(cur, fa["id"])))
            if alloc > EPS:
                cur.execute("INSERT INTO avoir_fournisseur_affectations (avoir_id, fa_id, montant) VALUES (%s,%s,%s)",
                            (aid, fa["id"], alloc))
    if fa:
        recompute_fa(db, fa["id"])
    _audit(db, user, request, "AVOIR_FOURNISSEUR", "FOURNISSEUR", f["id"], numero,
           f"{numero} {f['nom']} — {ttc} TTC — {data.motif}")
    return avoir_fournisseur_detail(db, aid)


def avoir_fournisseur_detail(db, aid):
    a = q(db, """SELECT a.*, f.nom AS fournisseur_nom, fa.numero AS fa_numero FROM avoirs_fournisseurs a
                 LEFT JOIN fournisseurs f ON f.id = a.fournisseur_id LEFT JOIN factures_achat fa ON fa.id = a.fa_id
                 WHERE a.id=%s""", (aid,), fetch_one=True)
    if not a:
        raise HTTPException(404, "Avoir fournisseur introuvable")
    a = serialize(a)
    a["lignes"] = _ser(q(db, "SELECT * FROM avoir_fournisseur_lignes WHERE avoir_id=%s ORDER BY id", (aid,)))
    a["affectations"] = _ser(q(db, """SELECT x.*, fa.numero AS fa_numero FROM avoir_fournisseur_affectations x
                                      JOIN factures_achat fa ON fa.id = x.fa_id WHERE x.avoir_id=%s""", (aid,)))
    a["disponible"] = round(float(a["montant_ttc"]) - sum(float(x["montant"]) for x in a["affectations"]), 3) \
        if a["statut"] == "VALIDE" else 0.0
    return a


@router.get("/api/achats/avoirs", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def list_avoirs_fournisseurs(fournisseur_id: Optional[int] = None, db=Depends(get_db)):
    sql = """SELECT a.*, f.nom AS fournisseur_nom, fa.numero AS fa_numero,
                    a.montant_ttc - COALESCE((SELECT SUM(montant) FROM avoir_fournisseur_affectations
                                              WHERE avoir_id = a.id), 0) AS disponible,
                    (SELECT string_agg(DISTINCT action_stock, ',') FROM avoir_fournisseur_lignes WHERE avoir_id = a.id) AS actions
             FROM avoirs_fournisseurs a LEFT JOIN fournisseurs f ON f.id = a.fournisseur_id
             LEFT JOIN factures_achat fa ON fa.id = a.fa_id"""
    params = []
    if fournisseur_id:
        sql += " WHERE a.fournisseur_id=%s"; params.append(fournisseur_id)
    rows = _ser(q(db, sql + " ORDER BY a.date_avoir DESC, a.id DESC", params))
    for r in rows:
        if r["statut"] != "VALIDE":
            r["disponible"] = 0.0
    return rows


@router.get("/api/achats/avoirs/{aid}", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def get_avoir_fournisseur(aid: int, db=Depends(get_db)):
    return avoir_fournisseur_detail(db, aid)


@router.post("/api/achats/avoirs/{aid}/affecter", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
@atomic
def affecter_avoir_fournisseur(aid: int, data: PFAffect, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    with tx(db) as cur:
        cur.execute("SELECT * FROM avoirs_fournisseurs WHERE id=%s FOR UPDATE", (aid,))
        a = cur.fetchone()
        if not a or a["statut"] != "VALIDE":
            raise HTTPException(404, "Avoir introuvable ou annulé")
        cur.execute("SELECT COALESCE(SUM(montant),0) AS s FROM avoir_fournisseur_affectations WHERE avoir_id=%s", (aid,))
        dispo = D(a["montant_ttc"]) - D(cur.fetchone()["s"])
        cur.execute("SELECT fournisseur_id, numero FROM factures_achat WHERE id=%s FOR UPDATE", (data.fa_id,))
        fa = cur.fetchone()
        if not fa or fa["fournisseur_id"] != a["fournisseur_id"]:
            raise HTTPException(400, "Facture d'un autre fournisseur")
        m = r3(D(data.montant))
        if m <= 0 or m > dispo + EPS or m > _fa_reste(cur, data.fa_id) + EPS:
            raise HTTPException(409, f"Montant invalide (avoir disponible {dispo}, reste {_fa_reste(cur, data.fa_id)})")
        cur.execute("INSERT INTO avoir_fournisseur_affectations (avoir_id, fa_id, montant) VALUES (%s,%s,%s)", (aid, data.fa_id, m))
    recompute_fa(db, data.fa_id)
    _audit(db, user, request, "AVOIR_FOURN_AFFECT", "FOURNISSEUR", a["fournisseur_id"], a["numero"], f"{m} sur {fa['numero']}")
    return {"ok": True}


@router.post("/api/achats/avoirs/{aid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF_ROLES))])
@atomic
def annuler_avoir_fournisseur(aid: int, data: Annulation, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Cancel: goods sent back come back into stock, allocations removed."""
    with tx(db) as cur:
        cur.execute("SELECT * FROM avoirs_fournisseurs WHERE id=%s FOR UPDATE", (aid,))
        a = cur.fetchone()
        if not a or a["statut"] != "VALIDE":
            raise HTTPException(409, "Avoir introuvable ou déjà annulé")
        cur.execute("SELECT * FROM avoir_fournisseur_lignes WHERE avoir_id=%s AND action_stock='RETOURNER'", (aid,))
        for l in cur.fetchall():
            cur.execute("SELECT id FROM materiaux WHERE id=%s FOR UPDATE", (l["materiau_id"],))
            _post_movement(cur, int(l["materiau_id"]), "ENTREE", D(l["quantite"]), l["lot_numero"], None,
                           D(l["unit_cost"] or 0), f"Annulation {a['numero']}", aid, a["numero"], doc_type="AVOIR_FOURN")
        cur.execute("SELECT DISTINCT fa_id FROM avoir_fournisseur_affectations WHERE avoir_id=%s", (aid,))
        touched = [r["fa_id"] for r in cur.fetchall()]
        cur.execute("DELETE FROM avoir_fournisseur_affectations WHERE avoir_id=%s", (aid,))
        cur.execute("UPDATE avoirs_fournisseurs SET statut='ANNULE', annule_motif=%s WHERE id=%s", (data.motif, aid))
    for fa_id in touched:
        recompute_fa(db, fa_id)
    _audit(db, user, request, "AVOIR_FOURN_ANNULE", "FOURNISSEUR", a["fournisseur_id"], a["numero"], f"Annulé: {data.motif}")
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  Échéancier, supplier balance, statement, aged balance
# ════════════════════════════════════════════════════════════════

_DUE = "COALESCE(fa.date_echeance, fa.date_facture + COALESCE(f.delai_paiement_jours, 30))"


@router.get("/api/achats/echeancier", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def echeancier_fournisseurs(jours: int = 90, db=Depends(get_db)):
    """What SOFEM must pay: open supplier invoices by due date, and its cheques/traites
    not debited yet by due date (overdue included)."""
    limite = date.today() + timedelta(days=max(0, jours))
    factures = _ser(q(db, f"""
        SELECT fa.id, fa.numero, fa.numero_fournisseur, fa.date_facture, {_DUE} AS echeance,
               COALESCE(f.nom, fa.fournisseur) AS fournisseur_nom, fa.fournisseur_id,
               fa.montant_ttc, fa.montant_paye, fa.montant_ttc - fa.montant_paye AS reste
        FROM factures_achat fa LEFT JOIN fournisseurs f ON f.id = fa.fournisseur_id
        WHERE COALESCE(fa.statut,'') NOT IN ('ANNULEE','ANNULE','PAYEE')
          AND fa.montant_ttc - fa.montant_paye > 0.0005 AND {_DUE} <= %s
        ORDER BY echeance, fa.id""", (limite,)))
    effets = _ser(q(db, """
        SELECT l.id, l.methode, l.reference, l.banque, l.montant, l.date_echeance AS echeance,
               f.nom AS fournisseur_nom, p.numero AS paiement_numero
        FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
        LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
        WHERE l.methode IN ('CHEQUE','TRAITE') AND l.statut = 'EMIS' AND p.statut = 'VALIDE'
          AND COALESCE(l.date_echeance, p.date_paiement) <= %s
        ORDER BY l.date_echeance NULLS FIRST, l.id""", (limite,)))
    today = date.today()

    def wk(d):
        d = date.fromisoformat(str(d)[:10]) if d else today
        return "En retard" if d < today else (d - timedelta(days=d.weekday())).isoformat()
    semaines = {}
    for x in factures:
        s = semaines.setdefault(wk(x["echeance"]), {"factures": 0.0, "effets": 0.0})
        s["factures"] = round(s["factures"] + float(x["reste"]), 3)
    for x in effets:
        s = semaines.setdefault(wk(x["echeance"]), {"factures": 0.0, "effets": 0.0})
        s["effets"] = round(s["effets"] + float(x["montant"]), 3)
    return {"factures": factures, "effets": effets,
            "semaines": [{"semaine": k, **v} for k, v in sorted(semaines.items(), key=lambda kv: (kv[0] != "En retard", kv[0]))],
            "total_factures": round(sum(float(x["reste"]) for x in factures), 3),
            "total_effets": round(sum(float(x["montant"]) for x in effets), 3)}


def situation_fournisseur(db, fid):
    r = q(db, f"""
        SELECT
          COALESCE(SUM(fa.montant_ttc), 0) AS facture,
          COALESCE(SUM(fa.montant_paye - fa.montant_avoir), 0) AS paye,
          COALESCE(SUM(fa.montant_avoir), 0) AS avoirs,
          COALESCE(SUM(fa.montant_retenue), 0) AS retenues,
          COALESCE(SUM(fa.montant_ttc - fa.montant_paye), 0) AS du,
          COALESCE(SUM(fa.montant_ttc - fa.montant_paye) FILTER (WHERE {_DUE} < CURRENT_DATE), 0) AS echu
        FROM factures_achat fa LEFT JOIN fournisseurs f ON f.id = fa.fournisseur_id
        WHERE fa.fournisseur_id = %s AND COALESCE(fa.statut,'') NOT IN ('ANNULEE','ANNULE')
    """, (fid,), fetch_one=True) or {}
    eff = q(db, """SELECT COALESCE(SUM(l.montant),0) AS m FROM paiement_fournisseur_lignes l
                   JOIN paiements_fournisseurs p ON p.id = l.paiement_id
                   WHERE p.fournisseur_id=%s AND p.statut='VALIDE' AND l.statut='EMIS'""", (fid,), fetch_one=True) or {}
    av = q(db, """SELECT COALESCE(SUM(p.montant_total
                     - COALESCE((SELECT SUM(montant) FROM paiement_fournisseur_affectations WHERE paiement_id=p.id),0)
                     - COALESCE((SELECT SUM(montant_rejete) FROM paiement_fournisseur_lignes WHERE paiement_id=p.id),0)),0) AS m
                  FROM paiements_fournisseurs p WHERE p.fournisseur_id=%s AND p.statut='VALIDE'""", (fid,), fetch_one=True) or {}
    ao = q(db, """SELECT COALESCE(SUM(a.montant_ttc - COALESCE((SELECT SUM(montant) FROM avoir_fournisseur_affectations
                     WHERE avoir_id=a.id),0)),0) AS m FROM avoirs_fournisseurs a WHERE a.fournisseur_id=%s AND a.statut='VALIDE'""",
           (fid,), fetch_one=True) or {}
    out = {k: round(float(v or 0), 3) for k, v in r.items()}
    out["effets_en_circulation"] = round(float(eff.get("m") or 0), 3)
    out["avances"] = round(float(av.get("m") or 0), 3)
    out["avoirs_disponibles"] = round(float(ao.get("m") or 0), 3)
    out["solde_net"] = round(out["du"] - out["avances"] - out["avoirs_disponibles"], 3)
    return out


@router.get("/api/fournisseurs/{fid}/situation", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def get_situation_fournisseur(fid: int, db=Depends(get_db)):
    f = q(db, """SELECT id, nom, delai_paiement_jours, soumis_retenue, taux_retenue, nature_retenue
                 FROM fournisseurs WHERE id=%s""", (fid,), fetch_one=True)
    if not f:
        raise HTTPException(404, "Fournisseur introuvable")
    f = serialize(f)
    cfg = get_all_settings(db)
    f["nature_retenue_effective"] = nature_retenue(f)
    f["taux_retenue_effectif"] = float(retenue_fournisseur_taux(cfg, f))
    f["seuil_retenue"] = float(D(cfg.get("retenue_fournisseur_seuil", 1000), "1000")) if f["nature_retenue_effective"] == "ACHATS" else 0.0
    return {"fournisseur": f, **situation_fournisseur(db, fid)}


@router.get("/api/fournisseurs/{fid}/releve", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def releve_fournisseur(fid: int, db=Depends(get_db)):
    """Supplier statement: invoices (we owe more), payments, credit notes, rejected
    effets, with the running balance (what SOFEM owes the supplier)."""
    mv = _ser(q(db, """
        SELECT fa.date_facture AS d, 'FACTURE' AS type, fa.numero AS ref, fa.numero_fournisseur AS ref2,
               fa.montant_ttc AS debit, 0 AS credit, fa.id AS sort_id
        FROM factures_achat fa WHERE fa.fournisseur_id=%(f)s AND COALESCE(fa.statut,'') NOT IN ('ANNULEE','ANNULE')
        UNION ALL
        SELECT p.date_paiement, 'REGLEMENT_' || l.methode, p.numero, COALESCE(l.reference, l.numero_certificat),
               0, l.montant, l.id
        FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
        WHERE p.fournisseur_id=%(f)s AND p.statut='VALIDE'
        UNION ALL
        SELECT l.date_debit, 'REJET_' || l.methode, p.numero, l.reference, l.montant_rejete, 0, l.id
        FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
        WHERE p.fournisseur_id=%(f)s AND p.statut='VALIDE' AND l.statut='REJETE'
        UNION ALL
        SELECT a.date_avoir, 'AVOIR', a.numero, a.reference_fournisseur, 0, a.montant_ttc, a.id
        FROM avoirs_fournisseurs a WHERE a.fournisseur_id=%(f)s AND a.statut='VALIDE'
        ORDER BY 1, 7
    """, {"f": fid}))
    solde = 0.0
    for m in mv:
        solde = round(solde + float(m["debit"] or 0) - float(m["credit"] or 0), 3)
        m["solde"] = solde
    return {"mouvements": mv, "solde": solde}


@router.get("/api/achats/balance-fournisseurs", dependencies=[Depends(require_roles_decorator(ACH_ROLES))])
def balance_fournisseurs(db=Depends(get_db)):
    """What SOFEM owes per supplier, by age past the due date."""
    rows = _ser(q(db, f"""
        SELECT fa.fournisseur_id, COALESCE(f.nom, MAX(fa.fournisseur)) AS fournisseur_nom,
               COUNT(*) AS nb_factures, SUM(fa.montant_ttc - fa.montant_paye) AS du,
               SUM(CASE WHEN {_DUE} >= CURRENT_DATE THEN fa.montant_ttc - fa.montant_paye ELSE 0 END) AS non_echu,
               SUM(CASE WHEN CURRENT_DATE - {_DUE} BETWEEN 1 AND 30 THEN fa.montant_ttc - fa.montant_paye ELSE 0 END) AS j_1_30,
               SUM(CASE WHEN CURRENT_DATE - {_DUE} BETWEEN 31 AND 60 THEN fa.montant_ttc - fa.montant_paye ELSE 0 END) AS j_31_60,
               SUM(CASE WHEN CURRENT_DATE - {_DUE} > 60 THEN fa.montant_ttc - fa.montant_paye ELSE 0 END) AS j_60_plus
        FROM factures_achat fa LEFT JOIN fournisseurs f ON f.id = fa.fournisseur_id
        WHERE COALESCE(fa.statut,'') NOT IN ('ANNULEE','ANNULE','PAYEE') AND fa.montant_ttc - fa.montant_paye > 0.0005
        GROUP BY fa.fournisseur_id, f.nom ORDER BY du DESC"""))
    keys = ("du", "non_echu", "j_1_30", "j_31_60", "j_60_plus")
    return {"fournisseurs": rows,
            "totals": {k: round(sum(float(r[k] or 0) for r in rows), 3) for k in keys}}
