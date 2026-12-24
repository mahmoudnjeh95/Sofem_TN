"""
SOFEM — Comptabilité générale

The entries are GENERATED from the documents (never typed twice, always in step with them):

  VT  ventes        issued invoices: D 411 TTC / C 701 HT, 4366 TVA, 4368 FODEC, 4371 timbre;
                    credit notes the other way round (709)
  AC  achats        supplier invoices: D 601 HT, 4364 TVA, 637 timbre / C 401 TTC; supplier
                    credit notes; approved expenses on the account of their category; fixed
                    assets on their own account (4362 for their VAT)
  BQ / CA           every bank / cash movement of the treasury ledger against 411, 401, 425,
                    581 (internal transfers), 627 (bank charges)… depending on its category
  PA  paie          each validated pay slip: D 640 gross / C 453 CNSS, 4353 IRPP + CSS, 425 net;
                    employer CNSS (647) and TFP / FOPROLOS (661)
  RS  retenues      withholding suffered on customer invoices (4351, 4365 for the VAT part)
                    and made on supplier payments (4353)
  OD  divers        write-offs (654), fixed assets reclassed from a supplier invoice, and the
                    manual entries typed by the accountant (ecritures_od)
  AN  à-nouveaux    opening balances: customer opening invoices, treasury opening balances

Every account each role posts to is in compta_parametres (editable). Customers and suppliers
post to their own account if they have one (clients.compte_comptable), else to the collective
account with their code as the auxiliary account.

From the entries: the journal, the general ledger (with the opening balance), the trial balance
(general or by auxiliary account), and a CSV export for the accountant's software.
"""
import csv
import io
import logging
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from auth import get_current_user, require_roles_decorator
from database import get_db, log_activity, q, serialize
from routes.ventes_stock import D, r3, tx, _user_nom

logger = logging.getLogger("sofem-compta")
router = APIRouter(prefix="/api/comptabilite", tags=["comptabilite"])
FIN = ["ADMIN", "MANAGER", "FINANCE"]
CHIEF = ["ADMIN", "MANAGER"]
ZERO = Decimal(0)

JOURNAUX = {
    "VT": "Ventes", "AC": "Achats", "BQ": "Banque", "CA": "Caisse", "PA": "Paie",
    "RS": "Retenues à la source", "OD": "Opérations diverses", "AN": "À-nouveaux",
}

# Treasury movement category → role of the counterpart account
_CAT_ROLE = {
    "REGLEMENT_CLIENT": "clients", "REMBOURSEMENT_CLIENT": "clients",
    "REGLEMENT_FOURNISSEUR": "fournisseurs", "CHARGES": "fournisseurs", "CHARGE": "fournisseurs",
    "SALAIRES": "personnel", "VIREMENT": "virements", "FRAIS_BANCAIRES": "frais_bancaires",
    "AGIOS": "agios", "INTERETS": "interets", "APPORT": "associes", "PRELEVEMENT": "associes",
    "IMPOTS": "impots", "CNSS": "cnss",
}


def _rows(rows):
    return rows if isinstance(rows, list) else ([rows] if rows else [])


def _all(db, sql, params=None):
    return _rows(q(db, sql, params))


def parametres(db) -> Dict[str, str]:
    return {r["role"]: r["numero"] for r in _all(db, "SELECT role, numero FROM compta_parametres")}


def plan(db) -> Dict[str, dict]:
    return {r["numero"]: r for r in _all(db, "SELECT numero, libelle, actif FROM plan_comptable")}


# ════════════════════════════════════════════════════════════════
#  Generation
# ════════════════════════════════════════════════════════════════

class _Book:
    def __init__(self):
        self.entries = []

    def entry(self, journal, d, piece, libelle, src_type=None, src_id=None):
        e = {"journal": journal, "date": d, "piece": piece or "", "libelle": libelle or "",
             "source_type": src_type, "source_id": src_id, "lignes": []}
        self.entries.append(e)
        return e

    @staticmethod
    def line(e, compte, debit=ZERO, credit=ZERO, aux=None, tiers=None, libelle=None):
        """Add a line; a negative amount goes to the other side; zero lines are dropped."""
        net = r3(D(debit) - D(credit))
        if net == 0 or not compte:
            return
        e["lignes"].append({"compte": str(compte), "auxiliaire": aux, "tiers": tiers,
                            "libelle": libelle or e["libelle"],
                            "debit": net if net > 0 else ZERO, "credit": -net if net < 0 else ZERO})


def _between(col, du, au):
    if du is None:
        return f"{col} <= %(au)s"
    return f"{col} BETWEEN %(du)s AND %(au)s"


def _tiers_maps(db, P):
    clients = {r["id"]: (r["compte_comptable"] or P["clients"], r["code"] or f"C{r['id']}", r["nom"])
               for r in _all(db, "SELECT id, code, nom, compte_comptable FROM clients")}
    fournisseurs = {r["id"]: (r["compte_comptable"] or P["fournisseurs"], r["code"] or f"F{r['id']}", r["nom"])
                    for r in _all(db, "SELECT id, code, nom, compte_comptable FROM fournisseurs")}
    employes = {r["id"]: (P["personnel"], r["matricule"], (r["nom"] or "") + (" " + r["prenom"] if r["prenom"] else ""))
                for r in _all(db, "SELECT id, matricule, nom, prenom FROM employes")}
    return clients, fournisseurs, employes


def generer(db, du: Optional[date], au: date, sync: bool = True) -> List[dict]:
    """All the entries dated du..au (du None = from the beginning), sorted."""
    if sync:
        try:
            from routes.tresorerie_comptes import sync_ledger
            sync_ledger(db)
        except Exception:
            logger.exception("Treasury ledger sync failed; journals use the ledger as it is")
            try:
                db.rollback()
            except Exception:
                pass
    P = parametres(db)
    cli, frn, emp = _tiers_maps(db, P)
    p = {"du": du, "au": au}
    B = _Book()
    L = B.line

    def client(cid, nom=None):
        c = cli.get(cid)
        return (c[0], c[1], c[2]) if c else (P["clients"], None, nom)

    def fourn(fid, nom=None):
        f = frn.get(fid)
        return (f[0], f[1], f[2]) if f else (P["fournisseurs"], None, nom)

    # ── VT: sales invoices (opening invoices go to AN) ──────────────
    for f in _all(db, f"""SELECT id, numero, date_facture, client_id, client_nom, montant_tva, montant_fodec, timbre,
                                 montant_ttc, COALESCE(source,'') AS source
                          FROM factures WHERE statut NOT IN ('ANNULEE','BROUILLON') AND {_between('date_facture', du, au)}""", p):
        ca, aux, nom = client(f["client_id"], f["client_nom"])
        ttc = D(f["montant_ttc"])
        if f["source"] == "OUVERTURE":
            e = B.entry("AN", f["date_facture"], f["numero"], f"Solde d'ouverture {nom or ''}".strip(), "FACTURE", f["id"])
            L(e, ca, debit=ttc, aux=aux, tiers=nom)
            L(e, P["reprise_soldes"], credit=ttc)
            continue
        tva, fodec, timbre = D(f["montant_tva"]), D(f["montant_fodec"]), D(f["timbre"])
        e = B.entry("VT", f["date_facture"], f["numero"], f"Facture {f['numero']} {nom or ''}".strip(), "FACTURE", f["id"])
        L(e, ca, debit=ttc, aux=aux, tiers=nom)
        L(e, P["ventes"], credit=ttc - tva - fodec - timbre)
        L(e, P["tva_collectee"], credit=tva)
        L(e, P["fodec"], credit=fodec)
        L(e, P["timbre_ventes"], credit=timbre)

    for a in _all(db, f"""SELECT av.id, av.numero, av.date_avoir, COALESCE(av.client_id, f.client_id) AS client_id, f.client_nom,
                                 av.montant_tva, av.montant_fodec, av.montant_ttc
                          FROM avoirs av LEFT JOIN factures f ON f.id = av.facture_id
                          WHERE av.statut='VALIDE' AND {_between('av.date_avoir', du, au)}""", p):
        ca, aux, nom = client(a["client_id"], a["client_nom"])
        ttc, tva, fodec = D(a["montant_ttc"]), D(a["montant_tva"]), D(a["montant_fodec"])
        e = B.entry("VT", a["date_avoir"], a["numero"], f"Avoir {a['numero']} {nom or ''}".strip(), "AVOIR", a["id"])
        L(e, P["avoirs_ventes"], debit=ttc - tva - fodec)
        L(e, P["tva_collectee"], debit=tva)
        L(e, P["fodec"], debit=fodec)
        L(e, ca, credit=ttc, aux=aux, tiers=nom)

    # ── RS: withholding suffered (customers) ────────────────────────
    for r in _all(db, f"""SELECT r.id, r.facture_id, r.client_id, r.montant, r.montant_ir, r.montant_tva_retenue, r.numero_certificat,
                                 COALESCE(r.date_certificat, DATE(r.created_at)) AS d, f.numero AS fnum, f.client_nom
                          FROM retenues_clients r LEFT JOIN factures f ON f.id = r.facture_id
                          WHERE r.statut <> 'ANNULE' AND f.statut NOT IN ('BROUILLON','ANNULEE')
                            AND {_between('COALESCE(r.date_certificat, DATE(r.created_at))', du, au)}""", p):
        ca, aux, nom = client(r["client_id"], r["client_nom"])
        m, tva = D(r["montant"]), D(r["montant_tva_retenue"])
        ir = D(r["montant_ir"]) if r["montant_ir"] is not None else m - tva
        e = B.entry("RS", r["d"], r["numero_certificat"] or f"RS-{r['id']}", f"Retenue à la source subie {r['fnum'] or ''}".strip(),
                    "RETENUE_CLIENT", r["id"])
        L(e, P["rs_subies"], debit=ir)
        L(e, P["tva_retenue_clients"], debit=tva)
        L(e, P["attente"], debit=m - ir - tva)
        L(e, ca, credit=m, aux=aux, tiers=nom)

    # ── OD: write-offs ──────────────────────────────────────────────
    for a in _all(db, f"""SELECT a.id, a.numero, a.client_id, a.montant, DATE(a.created_at) AS d, f.numero AS fnum, f.client_nom
                          FROM abandons_creances a LEFT JOIN factures f ON f.id = a.facture_id
                          WHERE a.statut='VALIDE' AND {_between('DATE(a.created_at)', du, au)}""", p):
        ca, aux, nom = client(a["client_id"], a["client_nom"])
        e = B.entry("OD", a["d"], a["numero"], f"Abandon de créance {a['fnum'] or ''}".strip(), "ABANDON", a["id"])
        L(e, P["pertes_creances"], debit=a["montant"])
        L(e, ca, credit=a["montant"], aux=aux, tiers=nom)

    # ── AC: supplier invoices, credit notes, expenses, fixed assets ─
    for f in _all(db, f"""SELECT id, numero, numero_fournisseur, date_facture, fournisseur_id, fournisseur, montant_ttc, timbre,
                                 CASE WHEN COALESCE(source,'BC') = 'BR' THEN COALESCE(montant_tva,0)
                                      ELSE GREATEST(COALESCE(montant_ttc,0) - COALESCE(montant_ht,0) - COALESCE(timbre,0), 0) END AS tva
                          FROM factures_achat WHERE COALESCE(statut,'') NOT IN ('ANNULEE','ANNULE')
                            AND {_between('date_facture', du, au)}""", p):
        cf, aux, nom = fourn(f["fournisseur_id"], f["fournisseur"])
        ttc, tva, timbre = D(f["montant_ttc"]), D(f["tva"]), D(f["timbre"])
        ref = f["numero_fournisseur"] or f["numero"]
        e = B.entry("AC", f["date_facture"], f["numero"], f"Facture {ref} {nom or ''}".strip(), "FACTURE_ACHAT", f["id"])
        L(e, P["achats"], debit=ttc - tva - timbre)
        L(e, P["tva_deductible"], debit=tva)
        L(e, P["timbre_achats"], debit=timbre)
        L(e, cf, credit=ttc, aux=aux, tiers=nom)

    for a in _all(db, f"""SELECT id, numero, reference_fournisseur, date_avoir, fournisseur_id, montant_tva, montant_ttc
                          FROM avoirs_fournisseurs WHERE statut='VALIDE' AND {_between('date_avoir', du, au)}""", p):
        cf, aux, nom = fourn(a["fournisseur_id"])
        ttc, tva = D(a["montant_ttc"]), D(a["montant_tva"])
        e = B.entry("AC", a["date_avoir"], a["numero"], f"Avoir fournisseur {a['reference_fournisseur'] or a['numero']} {nom or ''}".strip(),
                    "AVOIR_FOURNISSEUR", a["id"])
        L(e, cf, debit=ttc, aux=aux, tiers=nom)
        L(e, P["avoirs_achats"], credit=ttc - tva)
        L(e, P["tva_deductible"], credit=tva)

    for c in _all(db, f"""SELECT c.id, c.numero, c.numero_piece, c.date_charge, c.fournisseur_id, c.fournisseur_nom, c.libelle,
                                 c.montant_tva, c.timbre, c.montant_ttc, k.compte_comptable, k.tva_deductible
                          FROM charges c JOIN categories_charges k ON k.id = c.categorie_id
                          WHERE c.statut IN ('APPROUVEE','PAYEE')
                            AND {_between('c.date_charge', du, au)}""", p):
        cf, aux, nom = fourn(c["fournisseur_id"], c["fournisseur_nom"])
        nom = nom or c["fournisseur_nom"]
        ttc, tva, timbre = D(c["montant_ttc"]), D(c["montant_tva"]), D(c["timbre"])
        ded = tva if c["tva_deductible"] else ZERO
        e = B.entry("AC", c["date_charge"], c["numero"], f"{c['libelle']}" + (f" — {nom}" if nom else ""), "CHARGE", c["id"])
        L(e, c["compte_comptable"] or P["attente"], debit=ttc - ded - timbre)
        L(e, P["tva_deductible"], debit=ded)
        L(e, P["timbre_achats"], debit=timbre)
        L(e, cf, credit=ttc, aux=aux, tiers=nom)

    for i in _all(db, f"""SELECT id, code, designation, compte_comptable, date_acquisition, valeur_ht, montant_tva, tva_deductible,
                                 fournisseur_id, fa_id, reference_facture
                          FROM immobilisations WHERE statut <> 'ANNULEE' AND {_between('date_acquisition', du, au)}""", p):
        ht, tva = D(i["valeur_ht"]), D(i["montant_tva"])
        compte = i["compte_comptable"] or P["immobilisations"]
        if i["fa_id"]:
            # Already posted as a purchase: move it to the fixed-asset accounts
            e = B.entry("OD", i["date_acquisition"], i["code"], f"Immobilisation {i['designation']} (reclassement de l'achat)",
                        "IMMOBILISATION", i["id"])
            L(e, compte, debit=ht)
            L(e, P["achats"], credit=ht)
            if i["tva_deductible"]:
                L(e, P["tva_deductible_immo"], debit=tva)
                L(e, P["tva_deductible"], credit=tva)
            continue
        cf, aux, nom = fourn(i["fournisseur_id"])
        e = B.entry("AC", i["date_acquisition"], i["code"], f"Immobilisation {i['designation']}", "IMMOBILISATION", i["id"])
        L(e, compte, debit=ht + (ZERO if i["tva_deductible"] else tva))
        L(e, P["tva_deductible_immo"], debit=tva if i["tva_deductible"] else ZERO)
        L(e, cf, credit=ht + tva, aux=aux, tiers=nom)

    # ── OD: monthly depreciation (dated month end) and disposals ────
    from routes.immobilisations import compte_amortissement, cumul_au, dotation
    immos = _all(db, "SELECT * FROM immobilisations WHERE statut <> 'ANNULEE' AND COALESCE(date_mise_service, date_acquisition) <= %(au)s", p)
    if immos:
        first = min(i["date_mise_service"] or i["date_acquisition"] for i in immos)
        y, mo = (first.year, first.month) if du is None else (du.year, du.month)
        while True:
            m_start = date(y, mo, 1)
            m_end = date(y + (mo == 12), mo % 12 + 1, 1) - timedelta(days=1)
            if m_end > au:
                break
            credits, total = defaultdict(lambda: ZERO), ZERO
            for i in immos:
                v = dotation(i, m_start, m_end)
                if v:
                    credits[compte_amortissement(i["compte_comptable"] or P["immobilisations"])] += v
                    total += v
            if total:
                e = B.entry("OD", m_end, f"DOT-{y}-{mo:02d}", f"Dotations aux amortissements {mo:02d}/{y}", "DOTATION", y * 100 + mo)
                L(e, P["dotations"], debit=total)
                for c, v in sorted(credits.items()):
                    L(e, c, credit=v)
            y, mo = (y + 1, 1) if mo == 12 else (y, mo + 1)
        for i in immos:
            ds = i["date_sortie"]
            if i["statut"] not in ("CEDEE", "REBUTEE") or not ds or ds > au or (du is not None and ds < du):
                continue
            compte = i["compte_comptable"] or P["immobilisations"]
            cout = D(i["valeur_ht"]) + (ZERO if i["tva_deductible"] else D(i["montant_tva"]))
            cum = cumul_au(i, ds)
            prix = D(i["prix_cession"]) if i["statut"] == "CEDEE" else ZERO
            e = B.entry("OD", ds, i["code"], f"{'Cession' if prix else 'Mise au rebut'} {i['designation']}", "SORTIE_IMMO", i["id"])
            L(e, compte_amortissement(compte), debit=cum)
            L(e, P["attente"], debit=prix, libelle="Prix de cession à encaisser")
            L(e, compte, credit=cout)
            res = r3(cum + prix - cout)
            if res > 0:
                L(e, P["gains_cessions"], credit=res)
            else:
                L(e, P["pertes_cessions"], debit=-res)

    # ── RS: withholding made on supplier payments ───────────────────
    for r in _all(db, f"""SELECT l.id, l.montant, p.numero, p.date_paiement, p.fournisseur_id
                          FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
                          WHERE l.methode='RETENUE' AND p.statut='VALIDE' AND {_between('p.date_paiement', du, au)}""", p):
        cf, aux, nom = fourn(r["fournisseur_id"])
        e = B.entry("RS", r["date_paiement"], r["numero"], f"Retenue à la source opérée {nom or ''}".strip(), "RETENUE_FOURNISSEUR", r["id"])
        L(e, cf, debit=r["montant"], aux=aux, tiers=nom)
        L(e, P["rs_operees"], credit=r["montant"])
    for r in _all(db, f"""SELECT id, numero, retenue_certificat, retenue_montant, date_paiement, fournisseur_id, fournisseur_nom
                          FROM charges WHERE statut='PAYEE' AND retenue_montant > 0
                            AND {_between('date_paiement', du, au)}""", p):
        cf, aux, nom = fourn(r["fournisseur_id"], r["fournisseur_nom"])
        nom = nom or r["fournisseur_nom"]
        e = B.entry("RS", r["date_paiement"], r["retenue_certificat"] or r["numero"],
                    f"Retenue à la source opérée {nom or ''}".strip(), "RETENUE_CHARGE", r["id"])
        L(e, cf, debit=r["retenue_montant"], aux=aux, tiers=nom)
        L(e, P["rs_operees"], credit=r["retenue_montant"])

    # ── PA: payroll (dated the last day of the month) ───────────────
    # Payroll accounts are dated financial parameters (spec P0.8 rule 8): the account in force on the
    # entry's date, so an account change never rewrites a closed period.
    from payroll.params import ParamStore
    pst = ParamStore.load(db)

    def pc(cle, d):
        return str(pst.raw(cle, d) or "").strip()

    for s in _all(db, """SELECT id, numero, employe_id, periode, brut, cnss_salarie, irpp, css, autres_retenues, avances, net_a_payer,
                                cnss_patronal, accident_travail, tfp, foprolos
                         FROM salaires WHERE statut IN ('VALIDE','PAYE')"""):
        try:
            y, m = (int(x) for x in str(s["periode"]).split("-"))
            d = (date(y + (m == 12), m % 12 + 1, 1) - timedelta(days=1))
        except Exception:
            continue
        if d > au or (du is not None and d < du):
            continue
        _cp, aux, nom = emp.get(s["employe_id"], (P["personnel"], None, None))
        cp = pc("compte_personnel", d) or _cp
        c_cnss = pc("compte_cnss", d) or P["cnss"]
        e = B.entry("PA", d, s["numero"], f"Salaire {s['periode']} {nom or ''}".strip(), "SALAIRE", s["id"])
        L(e, pc("compte_salaires", d) or P["salaires"], debit=s["brut"])
        L(e, c_cnss, credit=s["cnss_salarie"])
        c_irpp = pc("compte_irpp_salaires", d) or P["rs_operees"]
        c_css = pc("compte_css_salaires", d) or c_irpp
        if c_css == c_irpp:
            L(e, c_irpp, credit=D(s["irpp"]) + D(s["css"]))
        else:
            L(e, c_irpp, credit=s["irpp"], libelle="IRPP retenu")
            L(e, c_css, credit=s["css"], libelle="CSS retenue")
        L(e, P["attente"], credit=s["autres_retenues"])
        L(e, cp, credit=D(s["net_a_payer"]) + D(s["avances"]), aux=aux, tiers=nom)
        c_ch = pc("compte_charges_sociales", d) or P["charges_sociales"]
        L(e, c_ch, debit=D(s["cnss_patronal"]) + D(s["accident_travail"]), libelle="Charges patronales CNSS")
        L(e, c_cnss, credit=D(s["cnss_patronal"]) + D(s["accident_travail"]), libelle="Charges patronales CNSS")
        L(e, pc("compte_taxes_salaires", d) or P["taxes_salaires"], debit=D(s["tfp"]) + D(s["foprolos"]), libelle="TFP et FOPROLOS")
        L(e, pc("compte_etat_taxes_salaires", d) or P["etat_taxes_salaires"], credit=D(s["tfp"]) + D(s["foprolos"]),
          libelle="TFP et FOPROLOS")

    # ── BQ / CA: the treasury ledger ────────────────────────────────
    tres = {t["id"]: t for t in _all(db, "SELECT id, code, nom, type, compte_comptable, solde_initial, date_ouverture FROM comptes_tresorerie")}

    def tres_compte(t):
        return t["compte_comptable"] or (P["caisse"] if t["type"] == "CAISSE" else P["banque"])

    for t in tres.values():
        si = D(t["solde_initial"])
        dt = t["date_ouverture"]
        if si != 0 and dt and dt <= au and (du is None or dt >= du):
            e = B.entry("AN", dt, f"SI-{t['code']}", f"Solde initial {t['nom']}", "TRESORERIE", t["id"])
            L(e, tres_compte(t), debit=si)
            L(e, P["reprise_soldes"], credit=si)

    mvts = _all(db, f"""
        SELECT m.id, m.compte_id, m.date_mvt, m.sens, m.montant, m.libelle, m.tiers, m.reference, m.categorie, m.source_type, m.source_id,
               CASE m.source_type
                 WHEN 'ENC' THEN (SELECT client_id FROM encaissements WHERE id = m.source_id)
                 WHEN 'ESP' THEN (SELECT client_id FROM encaissements_especes WHERE id = m.source_id)
                 WHEN 'CHQ' THEN (SELECT client_id FROM cheques WHERE id = m.source_id)
                 WHEN 'LC'  THEN (SELECT client_id FROM lettres_change WHERE id = m.source_id)
                 WHEN 'RMB' THEN (SELECT client_id FROM remboursements_clients WHERE id = m.source_id)
               END AS client_id,
               CASE m.source_type
                 WHEN 'LC'  THEN (SELECT COALESCE(l.fournisseur_id, (SELECT fournisseur_id FROM factures_achat WHERE id = l.fa_id))
                                  FROM lettres_change l WHERE l.id = m.source_id)
                 WHEN 'PFL' THEN (SELECT p.fournisseur_id FROM paiement_fournisseur_lignes l
                                  JOIN paiements_fournisseurs p ON p.id = l.paiement_id WHERE l.id = m.source_id)
                 WHEN 'DEP' THEN (SELECT fournisseur_id FROM charges WHERE id = m.source_id)
                 WHEN 'FAL' THEN (SELECT fournisseur_id FROM factures_achat WHERE id = m.source_id)
               END AS fournisseur_id,
               CASE m.source_type
                 WHEN 'AVS' THEN (SELECT employe_id FROM avances_salaire WHERE id = m.source_id)
                 WHEN 'SAL' THEN (SELECT employe_id FROM salaires WHERE id = m.source_id)
               END AS employe_id
        FROM mouvements_tresorerie m
        JOIN comptes_tresorerie ct ON ct.id = m.compte_id
        WHERE {_between('m.date_mvt', du, au)}
          -- like the treasury balance: what predates the account's opening is in its opening balance
          AND (ct.date_ouverture IS NULL OR COALESCE((SELECT o.date_mvt FROM mouvements_tresorerie o WHERE o.id = m.contrepasse_de), m.date_mvt) >= ct.date_ouverture)""", p)
    for m in mvts:
        t = tres.get(m["compte_id"])
        if not t:
            continue
        journal = "CA" if t["type"] == "CAISSE" else "BQ"
        cat = (m["categorie"] or "").upper()
        role = _CAT_ROLE.get(cat)
        if cat == "ECART_CAISSE":
            role = "ecart_caisse_gain" if m["sens"] == "ENTREE" else "ecart_caisse_perte"
        aux = tiers = None
        contre = P.get(role or "attente") or P["attente"]
        if role == "clients":
            contre, aux, tiers = client(m["client_id"], m["tiers"])
        elif role == "fournisseurs":
            contre, aux, tiers = fourn(m["fournisseur_id"], m["tiers"])
        elif role == "personnel" and m["employe_id"]:
            contre, aux, tiers = emp.get(m["employe_id"], (P["personnel"], None, m["tiers"]))
        tiers = tiers or m["tiers"]
        montant = D(m["montant"])
        e = B.entry(journal, m["date_mvt"], m["reference"] or f"MVT-{m['id']}", m["libelle"] or cat, "MOUVEMENT", m["id"])
        if m["source_type"] == "OV":
            # salary transfer order paid as one bank movement: one debit per employee on 421 (subledger kept)
            sign = 1 if m["sens"] == "SORTIE" else -1
            for x in _all(db, """SELECT s.employe_id, l.montant FROM ordres_virement_lignes l JOIN salaires s ON s.id = l.salaire_id
                                 WHERE l.ordre_id = %(o)s ORDER BY l.id""", {"o": m["source_id"]}):
                c_emp, a_emp, t_emp = emp.get(x["employe_id"], (P["personnel"], None, None))
                if sign > 0:
                    L(e, c_emp, debit=x["montant"], aux=a_emp, tiers=t_emp)
                else:
                    L(e, c_emp, credit=x["montant"], aux=a_emp, tiers=t_emp)
            if sign > 0:
                L(e, tres_compte(t), credit=montant, libelle=f"{m['libelle'] or cat} — {t['nom']}")
            else:
                L(e, tres_compte(t), debit=montant, libelle=f"{m['libelle'] or cat} — {t['nom']}")
            continue
        if m["sens"] == "ENTREE":
            L(e, tres_compte(t), debit=montant, libelle=f"{m['libelle'] or cat} — {t['nom']}")
            L(e, contre, credit=montant, aux=aux, tiers=tiers)
        else:
            L(e, contre, debit=montant, aux=aux, tiers=tiers)
            L(e, tres_compte(t), credit=montant, libelle=f"{m['libelle'] or cat} — {t['nom']}")

    # ── OD: manual entries ──────────────────────────────────────────
    od = _all(db, f"""SELECT e.id, e.numero, e.journal, e.date_ecriture, e.libelle, e.piece,
                             l.compte, l.auxiliaire, l.libelle AS llib, l.debit, l.credit
                      FROM ecritures_od e JOIN ecritures_od_lignes l ON l.ecriture_id = e.id
                      WHERE e.statut='VALIDE' AND {_between('e.date_ecriture', du, au)} ORDER BY e.id, l.id""", p)
    cur_e, cur_id = None, None
    for r in od:
        if r["id"] != cur_id:
            cur_id = r["id"]
            cur_e = B.entry(r["journal"] or "OD", r["date_ecriture"], r["piece"] or r["numero"], r["libelle"], "OD", r["id"])
        L(cur_e, r["compte"], debit=r["debit"], credit=r["credit"], aux=r["auxiliaire"], libelle=r["llib"] or r["libelle"])

    entries = [e for e in B.entries if e["lignes"]]
    order = list(JOURNAUX)
    entries.sort(key=lambda e: (e["date"], order.index(e["journal"]) if e["journal"] in order else 99,
                                str(e["piece"]), e["source_id"] or 0))
    return entries


def _bornes(du: Optional[date], au: Optional[date]):
    today = date.today()
    au = au or today
    du = du or date(au.year, 1, 1)
    if du > au:
        raise HTTPException(400, "La date de début est après la date de fin")
    return du, au


def _lignes(entries):
    for e in entries:
        for l in e["lignes"]:
            yield e, l


def _fmt(v):
    return round(float(v or 0), 3)


def _out_entry(e, labels):
    deb = sum((l["debit"] for l in e["lignes"]), ZERO)
    cre = sum((l["credit"] for l in e["lignes"]), ZERO)
    return {"journal": e["journal"], "date": str(e["date"]), "piece": e["piece"], "libelle": e["libelle"],
            "source_type": e["source_type"], "source_id": e["source_id"],
            "debit": _fmt(deb), "credit": _fmt(cre), "equilibree": deb == cre,
            "lignes": [{**l, "compte_libelle": labels.get(l["compte"], ""), "debit": _fmt(l["debit"]),
                        "credit": _fmt(l["credit"])} for l in e["lignes"]]}


def _label(pc, P_labels, numero):
    if numero in pc:
        return pc[numero]["libelle"]
    for n in range(len(numero) - 1, 1, -1):     # 41101 → 411
        if numero[:n] in pc:
            return pc[numero[:n]]["libelle"]
    return P_labels.get(numero, "")


def _labels(db, entries):
    pc = plan(db)
    pl = {r["numero"]: r["libelle"] for r in _all(db, "SELECT numero, libelle FROM compta_parametres")}
    nums = {l["compte"] for _, l in _lignes(entries)} | set(parametres(db).values())
    return {n: _label(pc, pl, n) for n in nums}


# ════════════════════════════════════════════════════════════════
#  Journal, ledger, trial balance, export
# ════════════════════════════════════════════════════════════════

@router.get("/journaux", dependencies=[Depends(require_roles_decorator(FIN))])
def journaux(du: Optional[date] = None, au: Optional[date] = None, journal: Optional[str] = None,
             limit: int = 2000, db=Depends(get_db)):
    du, au = _bornes(du, au)
    entries = generer(db, du, au)
    labels = _labels(db, entries)
    par_journal = defaultdict(lambda: [0, ZERO, ZERO])
    desequilibres = 0
    for e in entries:
        pj = par_journal[e["journal"]]
        pj[0] += 1
        for l in e["lignes"]:
            pj[1] += l["debit"]
            pj[2] += l["credit"]
        if sum((l["debit"] - l["credit"] for l in e["lignes"]), ZERO) != 0:
            desequilibres += 1
    sel = [e for e in entries if not journal or e["journal"] == journal.upper()]
    td = sum((l["debit"] for _, l in _lignes(sel)), ZERO)
    tc = sum((l["credit"] for _, l in _lignes(sel)), ZERO)
    return {
        "du": str(du), "au": str(au), "journal": journal.upper() if journal else None,
        "journaux": [{"code": k, "libelle": JOURNAUX.get(k, k), "nb": v[0], "debit": _fmt(v[1]), "credit": _fmt(v[2])}
                     for k, v in sorted(par_journal.items(), key=lambda kv: list(JOURNAUX).index(kv[0]) if kv[0] in JOURNAUX else 99)],
        "nb": len(sel), "tronque": len(sel) > limit,
        "total_debit": _fmt(td), "total_credit": _fmt(tc), "desequilibres": desequilibres,
        "ecritures": [_out_entry(e, labels) for e in sel[:max(1, min(limit, 10000))]],
    }


def _ouverture_split(entries, du):
    """Entries before du count in the opening balance: balance-sheet accounts (1–5) from the
    beginning, income/expense accounts (6–7) only from the start of du's financial year (those
    of earlier years are their result, carried on the retained-earnings account)."""
    fy = date(du.year, 1, 1)
    before, period = [], []
    for e in entries:
        if e["date"] >= du:
            period.append(e)
        else:
            before.append(e)
    return before, period, fy


def _in_opening(compte, d, fy):
    return not compte[:1] in ("6", "7") or d >= fy


def _opening_lines(db, before, fy):
    """Lines of the opening balance: income/expense lines of past financial years go to the
    retained-earnings account (their result), so the opening balance still balances."""
    report = parametres(db).get("report_resultat", "121")
    for e, l in _lignes(before):
        if _in_opening(l["compte"], e["date"], fy):
            yield e, l
        else:
            yield e, {**l, "compte": report, "auxiliaire": None, "tiers": None, "libelle": "Résultat des exercices antérieurs"}


@router.get("/grand-livre", dependencies=[Depends(require_roles_decorator(FIN))])
def grand_livre(compte: str, du: Optional[date] = None, au: Optional[date] = None, auxiliaire: Optional[str] = None,
                db=Depends(get_db)):
    """Every line of the accounts starting with `compte`, with the opening balance and running balance."""
    compte = (compte or "").strip()
    if not compte.isdigit():
        raise HTTPException(400, "Numéro de compte (chiffres) obligatoire")
    du, au = _bornes(du, au)
    entries = generer(db, None, au)
    labels = _labels(db, entries)
    before, period, fy = _ouverture_split(entries, du)

    def match(l):
        return l["compte"].startswith(compte) and (not auxiliaire or (l["auxiliaire"] or "") == auxiliaire)

    ouverture = sum((l["debit"] - l["credit"] for e, l in _opening_lines(db, before, fy) if match(l)), ZERO)
    solde = ouverture
    lignes = []
    td = tc = ZERO
    for e, l in _lignes(period):
        if not match(l):
            continue
        solde += l["debit"] - l["credit"]
        td += l["debit"]
        tc += l["credit"]
        lignes.append({"date": str(e["date"]), "journal": e["journal"], "piece": e["piece"], "compte": l["compte"],
                       "compte_libelle": labels.get(l["compte"], ""), "auxiliaire": l["auxiliaire"], "tiers": l["tiers"],
                       "libelle": l["libelle"], "debit": _fmt(l["debit"]), "credit": _fmt(l["credit"]), "solde": _fmt(solde),
                       "source_type": e["source_type"], "source_id": e["source_id"]})
    pc = plan(db)
    return {"compte": compte, "libelle": _label(pc, {}, compte) if compte else "", "auxiliaire": auxiliaire,
            "du": str(du), "au": str(au), "solde_ouverture": _fmt(ouverture), "total_debit": _fmt(td), "total_credit": _fmt(tc),
            "solde_cloture": _fmt(solde), "lignes": lignes}


def _balance(db, du, au, par_auxiliaire=False, prefixe=None):
    entries = generer(db, None, au)
    labels = _labels(db, entries)
    before, period, fy = _ouverture_split(entries, du)
    acc = defaultdict(lambda: {"od": ZERO, "oc": ZERO, "md": ZERO, "mc": ZERO, "tiers": None})

    def key(l):
        return (l["compte"], (l["auxiliaire"] or "") if par_auxiliaire else "")

    for e, l in _opening_lines(db, before, fy):
        if prefixe and not l["compte"].startswith(prefixe):
            continue
        a = acc[key(l)]
        a["od"] += l["debit"]
        a["oc"] += l["credit"]
        a["tiers"] = a["tiers"] or l["tiers"]
    for e, l in _lignes(period):
        if prefixe and not l["compte"].startswith(prefixe):
            continue
        a = acc[key(l)]
        a["md"] += l["debit"]
        a["mc"] += l["credit"]
        a["tiers"] = a["tiers"] or l["tiers"]
    rows = []
    T = defaultdict(lambda: ZERO)
    classes = defaultdict(lambda: defaultdict(lambda: ZERO))
    for (c, aux), a in sorted(acc.items()):
        o = a["od"] - a["oc"]
        s = o + a["md"] - a["mc"]
        if o == 0 and a["md"] == 0 and a["mc"] == 0:
            continue
        r = {"compte": c, "libelle": labels.get(c, ""), "auxiliaire": aux or None, "tiers": a["tiers"] if aux else None,
             "ouverture_debit": _fmt(max(o, ZERO)), "ouverture_credit": _fmt(max(-o, ZERO)),
             "mouvement_debit": _fmt(a["md"]), "mouvement_credit": _fmt(a["mc"]),
             "solde_debit": _fmt(max(s, ZERO)), "solde_credit": _fmt(max(-s, ZERO))}
        rows.append(r)
        for k in ("ouverture_debit", "ouverture_credit", "mouvement_debit", "mouvement_credit", "solde_debit", "solde_credit"):
            T[k] += D(r[k])
            classes[c[:1]][k] += D(r[k])
    return {"du": str(du), "au": str(au), "par_auxiliaire": par_auxiliaire, "lignes": rows,
            "classes": [{"classe": k, **{kk: _fmt(vv) for kk, vv in v.items()}} for k, v in sorted(classes.items())],
            "totaux": {k: _fmt(v) for k, v in T.items()},
            "equilibree": T["mouvement_debit"] == T["mouvement_credit"] and T["solde_debit"] == T["solde_credit"]}


@router.get("/balance", dependencies=[Depends(require_roles_decorator(FIN))])
def balance(du: Optional[date] = None, au: Optional[date] = None, auxiliaire: bool = False, prefixe: Optional[str] = None,
            db=Depends(get_db)):
    du, au = _bornes(du, au)
    return _balance(db, du, au, auxiliaire, (prefixe or "").strip() or None)


def _csv(rows, name):
    buf = io.StringIO()
    buf.write("﻿")
    w = csv.writer(buf, delimiter=";")
    for r in rows:
        w.writerow(r)
    return StreamingResponse(io.BytesIO(buf.getvalue().encode("utf-8")), media_type="text/csv; charset=utf-8",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


def _n(v):
    return f"{float(v or 0):.3f}".replace(".", ",")


@router.get("/export.csv", dependencies=[Depends(require_roles_decorator(FIN))])
def export_ecritures(du: Optional[date] = None, au: Optional[date] = None, journal: Optional[str] = None, db=Depends(get_db)):
    """Entries for the accountant's software: one row per line, a sequential entry number per journal."""
    du, au = _bornes(du, au)
    entries = [e for e in generer(db, du, au) if not journal or e["journal"] == journal.upper()]
    labels = _labels(db, entries)
    seq = defaultdict(int)
    rows = [["N° écriture", "Journal", "Date", "Pièce", "Compte", "Intitulé du compte", "Compte auxiliaire", "Tiers",
             "Libellé", "Débit", "Crédit"]]
    for e in entries:
        seq[e["journal"]] += 1
        num = f"{e['journal']}{seq[e['journal']]:05d}"
        for l in e["lignes"]:
            rows.append([num, e["journal"], e["date"].strftime("%d/%m/%Y"), e["piece"], l["compte"], labels.get(l["compte"], ""),
                         l["auxiliaire"] or "", l["tiers"] or "", l["libelle"], _n(l["debit"]), _n(l["credit"])])
    return _csv(rows, f"ecritures_{du}_{au}{'_' + journal.upper() if journal else ''}.csv")


@router.get("/balance.csv", dependencies=[Depends(require_roles_decorator(FIN))])
def export_balance(du: Optional[date] = None, au: Optional[date] = None, auxiliaire: bool = False, db=Depends(get_db)):
    du, au = _bornes(du, au)
    b = _balance(db, du, au, auxiliaire)
    rows = [["Compte", "Intitulé", "Auxiliaire", "Tiers", "Ouverture débit", "Ouverture crédit", "Mouvements débit",
             "Mouvements crédit", "Solde débiteur", "Solde créditeur"]]
    for r in b["lignes"]:
        rows.append([r["compte"], r["libelle"], r["auxiliaire"] or "", r["tiers"] or "", _n(r["ouverture_debit"]),
                     _n(r["ouverture_credit"]), _n(r["mouvement_debit"]), _n(r["mouvement_credit"]), _n(r["solde_debit"]),
                     _n(r["solde_credit"])])
    t = b["totaux"]
    rows.append(["TOTAL", "", "", "", _n(t.get("ouverture_debit")), _n(t.get("ouverture_credit")), _n(t.get("mouvement_debit")),
                 _n(t.get("mouvement_credit")), _n(t.get("solde_debit")), _n(t.get("solde_credit"))])
    return _csv(rows, f"balance_{du}_{au}.csv")


# ════════════════════════════════════════════════════════════════
#  Chart of accounts and posting accounts
# ════════════════════════════════════════════════════════════════

def _audit(db, user, request, action, numero, summary):
    try:
        log_activity(db, action=action, entity_type="COMPTABILITE", entity_id=None, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None, changes_summary=summary)
    except Exception:
        logger.exception("audit")


def _check_numero(numero):
    n = (numero or "").strip()
    if not n.isdigit() or not 2 <= len(n) <= 20 or n[0] not in "1234567":
        raise HTTPException(400, f"Numéro de compte invalide « {numero} » : des chiffres, classe 1 à 7")
    return n


@router.get("/plan", dependencies=[Depends(require_roles_decorator(FIN))])
def get_plan(db=Depends(get_db)):
    return serialize(_all(db, "SELECT numero, libelle, actif FROM plan_comptable ORDER BY numero"))


class CompteIn(BaseModel):
    numero: str
    libelle: str
    actif: bool = True


@router.post("/plan", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
def add_compte(data: CompteIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    n = _check_numero(data.numero)
    if len((data.libelle or "").strip()) < 2:
        raise HTTPException(400, "Intitulé obligatoire")
    if q(db, "SELECT 1 FROM plan_comptable WHERE numero=%s", (n,), fetch_one=True):
        raise HTTPException(409, f"Le compte {n} existe déjà")
    with tx(db) as cur:
        cur.execute("INSERT INTO plan_comptable (numero, libelle, actif) VALUES (%s,%s,%s)", (n, data.libelle.strip(), data.actif))
    _audit(db, user, request, "COMPTE_CREE", n, f"Compte {n} {data.libelle.strip()}")
    return {"numero": n}


@router.put("/plan/{numero}", dependencies=[Depends(require_roles_decorator(CHIEF))])
def update_compte(numero: str, data: CompteIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    if not q(db, "SELECT 1 FROM plan_comptable WHERE numero=%s", (numero,), fetch_one=True):
        raise HTTPException(404, "Compte introuvable")
    if len((data.libelle or "").strip()) < 2:
        raise HTTPException(400, "Intitulé obligatoire")
    with tx(db) as cur:
        cur.execute("UPDATE plan_comptable SET libelle=%s, actif=%s WHERE numero=%s", (data.libelle.strip(), data.actif, numero))
    _audit(db, user, request, "COMPTE_MODIFIE", numero, f"Compte {numero} {data.libelle.strip()}")
    return {"ok": True}


@router.get("/parametres", dependencies=[Depends(require_roles_decorator(FIN))])
def get_parametres(db=Depends(get_db)):
    return {
        "roles": serialize(_all(db, "SELECT role, numero, libelle FROM compta_parametres ORDER BY role")),
        "tresorerie": serialize(_all(db, "SELECT id, code, nom, type, compte_comptable FROM comptes_tresorerie ORDER BY type, id")),
        "journaux": [{"code": k, "libelle": v} for k, v in JOURNAUX.items()],
    }


class ParametresIn(BaseModel):
    roles: Dict[str, str] = {}
    tresorerie: Dict[int, Optional[str]] = {}


@router.put("/parametres", dependencies=[Depends(require_roles_decorator(CHIEF))])
def set_parametres(data: ParametresIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    known = parametres(db)
    for role, n in data.roles.items():
        if role not in known:
            raise HTTPException(400, f"Rôle inconnu : {role}")
        _check_numero(n)
    for _, n in data.tresorerie.items():
        if n:
            _check_numero(n)
    with tx(db) as cur:
        for role, n in data.roles.items():
            cur.execute("UPDATE compta_parametres SET numero=%s WHERE role=%s", (n.strip(), role))
        for tid, n in data.tresorerie.items():
            cur.execute("UPDATE comptes_tresorerie SET compte_comptable=%s WHERE id=%s", ((n or "").strip() or None, tid))
    changes = [f"{r}→{n}" for r, n in data.roles.items() if known.get(r) != n]
    _audit(db, user, request, "COMPTA_PARAMETRES", None, "Comptes d'imputation : " + (", ".join(changes) or "trésorerie"))
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  Manual entries (OD)
# ════════════════════════════════════════════════════════════════

class LigneOD(BaseModel):
    compte: str
    auxiliaire: Optional[str] = None
    libelle: Optional[str] = None
    debit: float = 0
    credit: float = 0


class EcritureOD(BaseModel):
    date_ecriture: date
    libelle: str
    piece: Optional[str] = None
    journal: str = "OD"
    lignes: List[LigneOD]


@router.get("/od", dependencies=[Depends(require_roles_decorator(FIN))])
def list_od(db=Depends(get_db)):
    rows = _all(db, """SELECT e.*, COALESCE((SELECT SUM(debit) FROM ecritures_od_lignes WHERE ecriture_id = e.id),0) AS montant,
                              (SELECT json_agg(json_build_object('compte', l.compte, 'auxiliaire', l.auxiliaire, 'libelle', l.libelle,
                                                                 'debit', l.debit, 'credit', l.credit) ORDER BY l.id)
                               FROM ecritures_od_lignes l WHERE l.ecriture_id = e.id) AS lignes
                       FROM ecritures_od e ORDER BY e.date_ecriture DESC, e.id DESC LIMIT 500""")
    return serialize(rows)


@router.post("/od", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
def create_od(data: EcritureOD, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    from routes.tresorerie_comptes import check_periode
    journal = (data.journal or "OD").upper()
    if journal not in ("OD", "AN"):
        raise HTTPException(400, "Une écriture manuelle va au journal OD (ou AN pour une reprise de soldes)")
    if len((data.libelle or "").strip()) < 3:
        raise HTTPException(400, "Libellé obligatoire")
    if len(data.lignes) < 2:
        raise HTTPException(400, "Une écriture a au moins deux lignes")
    pc = plan(db)
    td = tc = ZERO
    lignes = []
    for l in data.lignes:
        n = _check_numero(l.compte)
        if n not in pc or not pc[n]["actif"]:
            raise HTTPException(400, f"Le compte {n} n'est pas dans le plan comptable (ou il est désactivé)")
        d, c = r3(D(l.debit)), r3(D(l.credit))
        if d < 0 or c < 0 or (d > 0) == (c > 0):
            raise HTTPException(400, f"Compte {n} : un montant au débit OU au crédit, positif")
        td += d
        tc += c
        lignes.append((n, (l.auxiliaire or "").strip() or None, (l.libelle or "").strip() or None, d, c))
    if td != tc:
        raise HTTPException(400, f"Écriture déséquilibrée : débit {td} ≠ crédit {tc}")
    check_periode(db, data.date_ecriture, "L'écriture")
    with tx(db) as cur:
        cur.execute("SELECT pg_advisory_xact_lock(hashtext('ecritures_od'))")
        y = data.date_ecriture.year
        cur.execute("SELECT COUNT(*) AS n FROM ecritures_od WHERE numero LIKE %s", (f"OD-{y}-%",))
        numero = f"OD-{y}-{cur.fetchone()['n'] + 1:04d}"
        cur.execute("""INSERT INTO ecritures_od (numero, journal, date_ecriture, libelle, piece, created_by)
                       VALUES (%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (numero, journal, data.date_ecriture, data.libelle.strip(), (data.piece or "").strip() or None, user.get("id")))
        eid = cur.fetchone()["id"]
        for n, aux, lib, d, c in lignes:
            cur.execute("""INSERT INTO ecritures_od_lignes (ecriture_id, compte, auxiliaire, libelle, debit, credit)
                           VALUES (%s,%s,%s,%s,%s,%s)""", (eid, n, aux, lib, d, c))
    _audit(db, user, request, "ECRITURE_OD", numero, f"{numero} {data.libelle.strip()} — {td} TND")
    return {"id": eid, "numero": numero}


class Annulation(BaseModel):
    motif: str


@router.post("/od/{eid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF))])
def annuler_od(eid: int, data: Annulation, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    from routes.tresorerie_comptes import check_periode
    e = q(db, "SELECT * FROM ecritures_od WHERE id=%s", (eid,), fetch_one=True)
    if not e:
        raise HTTPException(404, "Écriture introuvable")
    if e["statut"] != "VALIDE":
        raise HTTPException(409, "Écriture déjà annulée")
    if len((data.motif or "").strip()) < 3:
        raise HTTPException(400, "Motif obligatoire")
    check_periode(db, e["date_ecriture"], "L'écriture")
    with tx(db) as cur:
        cur.execute("UPDATE ecritures_od SET statut='ANNULEE', annule_motif=%s WHERE id=%s", (data.motif.strip(), eid))
    _audit(db, user, request, "ECRITURE_OD_ANNULEE", e["numero"], f"{e['numero']} annulée : {data.motif.strip()}")
    return {"ok": True}
