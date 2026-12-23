"""
SOFEM — Clôture mensuelle

For a month (AAAA-MM):
  • the management result: sales HT (invoices − credit notes) − purchases HT (supplier
    invoices + receptions not invoiced − supplier credit notes) − charges HT − payroll
    (gross + employer CNSS) = résultat de gestion estimé (stock variation not included),
    plus the cost/margin of what was delivered from stock;
  • the VAT return of the month; the treasury balance of each account at month end;
    customer and supplier balances at the time of closing;
  • the checks: blocking (draft invoices, expenses waiting for approval or draft,
    pay slips not validated, active employees without a slip) and warnings (delivered
    BLs not invoiced, unreconciled bank movements, no cash count in the month).

Closing stores the figures and moves the period lock to the month's last day, so nothing
dated in the month can be entered any more. An ADMIN can reopen the LAST closed month
(with a reason): the lock goes back to the previous closed month.
"""
import calendar
import csv
import io
import json
import logging
from datetime import date, datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from auth import get_current_user, require_roles_decorator
from database import get_db, log_activity, q, serialize
from routes.ventes_stock import D, r3, tx, _rows, _user_nom
from safe import swallow_audit

logger = logging.getLogger("sofem-cloture")
router = APIRouter(prefix="/api/cloture", tags=["cloture"])
ROLES = ["ADMIN", "MANAGER", "FINANCE"]


def _bornes(periode):
    try:
        y, m = (int(x) for x in periode.split("-"))
        return date(y, m, 1), date(y, m, calendar.monthrange(y, m)[1])
    except Exception:
        raise HTTPException(400, "Période au format AAAA-MM")


def _f(v):
    return round(float(v or 0), 3)


def calcul(db, periode: str) -> dict:
    du, au = _bornes(periode)
    p = {"du": du, "au": au, "per": periode}
    one = lambda sql: q(db, sql, p, fetch_one=True) or {}
    ventes = one("""SELECT COALESCE(SUM(montant_ht),0) AS ht, COUNT(*) AS nb FROM factures WHERE statut NOT IN ('ANNULEE','BROUILLON')
                    AND COALESCE(source,'OF') <> 'OUVERTURE' AND date_facture BETWEEN %(du)s AND %(au)s""")
    av = one("""SELECT COALESCE(SUM(montant_ht),0) AS ht FROM avoirs WHERE statut='VALIDE' AND date_avoir BETWEEN %(du)s AND %(au)s""")
    fa = one("""SELECT COALESCE(SUM(montant_ht),0) AS ht FROM factures_achat WHERE COALESCE(statut,'') NOT IN ('ANNULEE','ANNULE')
                AND date_facture BETWEEN %(du)s AND %(au)s""")
    rec = one("""SELECT COALESCE(SUM(COALESCE(brl.quantite_recue,0) * COALESCE(NULLIF(brl.prix_unitaire,0), brl.prix_unitaire_snapshot, 0)),0) AS ht
                 FROM bons_reception br JOIN br_lignes brl ON brl.br_id = br.id
                 WHERE br.statut IN ('COMPLET','PARTIEL') AND br.date_reception BETWEEN %(du)s AND %(au)s AND br.fa_id IS NULL
                   AND NOT EXISTS (SELECT 1 FROM factures_achat x WHERE x.bc_id = br.bc_id AND COALESCE(x.statut,'') NOT IN ('ANNULEE','ANNULE'))""")
    avf = one("""SELECT COALESCE(SUM(montant_ht),0) AS ht FROM avoirs_fournisseurs WHERE statut='VALIDE' AND date_avoir BETWEEN %(du)s AND %(au)s""")
    charges = serialize(_rows(q(db, """SELECT k.nom AS categorie, COALESCE(SUM(c.montant_ht),0) AS ht
                                       FROM charges c JOIN categories_charges k ON k.id = c.categorie_id
                                       WHERE c.statut IN ('APPROUVEE','PAYEE') AND c.date_charge BETWEEN %(du)s AND %(au)s
                                       GROUP BY k.nom ORDER BY ht DESC""", p)))
    paie = one("""SELECT COALESCE(SUM(brut),0) AS brut, COALESCE(SUM(cnss_patronal),0) AS patronal, COALESCE(SUM(net_a_payer),0) AS net,
                         COALESCE(SUM(accident_travail),0) AS at, COALESCE(SUM(tfp),0) + COALESCE(SUM(foprolos),0) AS taxes,
                         COUNT(*) AS nb FROM salaires WHERE periode=%(per)s AND statut IN ('VALIDE','PAYE')""")
    marge = one("""SELECT COALESCE(SUM(montant_ht),0) AS ht, COALESCE(SUM(cout_total),0) AS cout FROM bons_livraison
                   WHERE type_bl='STOCK' AND statut IN ('LIVRE','LIVRE_PARTIEL') AND date_livraison BETWEEN %(du)s AND %(au)s""")

    ca = _f(D(ventes.get("ht")) - D(av.get("ht")))
    achats = _f(D(fa.get("ht")) + D(rec.get("ht")) - D(avf.get("ht")))
    tot_charges = _f(sum(D(c["ht"]) for c in charges))
    masse = _f(D(paie.get("brut")) + D(paie.get("patronal")) + D(paie.get("at")) + D(paie.get("taxes")))
    from routes.immobilisations import dotations_periode
    dotations = _f(dotations_periode(db, du, au))
    resultat = _f(ca - achats - tot_charges - masse - dotations)

    try:
        from routes.tva import tva_declaration
        t = tva_declaration(year=du.year, month=du.month, db=db)
        tva = {"collectee": t.get("tva_collectee"), "deductible": t.get("tva_deductible"),
               "a_payer": t.get("tva_a_payer", t.get("tva_due")), "credit": t.get("credit_reportable"),
               "total_impots": t.get("total_a_payer")}
    except Exception as e:
        logger.warning(f"TVA in closing {periode}: {e}")
        tva = None

    from routes.tresorerie_comptes import soldes, sync_ledger
    sync_ledger(db)
    tres = [{"compte": r["nom"], "type": r["type"], "solde": _f(r["solde"])} for r in soldes(db, au) if r["actif"]]
    # Outstanding as at the month end: invoices dated up to `au`, less what had been settled by `au`.
    creances = one("""
        SELECT COALESCE(SUM(GREATEST(f.montant_ttc - (
              COALESCE((SELECT SUM(montant) FROM cheques WHERE facture_id=f.id
                        AND statut IN ('RECU','SOUMIS','ENCAISSE') AND date_recu <= %(au)s), 0)
            + COALESCE((SELECT SUM(montant) FROM lettres_change WHERE facture_id=f.id
                        AND statut IN ('RECU','SOUMIS','ENCAISSE') AND date_recu <= %(au)s), 0)
            + COALESCE((SELECT SUM(montant) FROM encaissements_especes WHERE facture_id=f.id AND date_recu <= %(au)s), 0)
            + COALESCE((SELECT SUM(a.montant_affecte) FROM encaissement_affectations a
                        JOIN encaissements e ON e.id = a.encaissement_id
                        WHERE a.facture_id=f.id AND e.statut NOT IN ('REFUSE','ANNULE')
                          AND (e.statut <> 'EN_ATTENTE' OR e.rapproche) AND e.date_paiement <= %(au)s), 0)
            + COALESCE((SELECT SUM(aa.montant) FROM avoir_affectations aa JOIN avoirs av ON av.id = aa.avoir_id
                        WHERE aa.facture_id=f.id AND av.statut='VALIDE' AND av.date_avoir <= %(au)s), 0)
            + COALESCE((SELECT SUM(montant) FROM retenues_clients WHERE facture_id=f.id AND statut <> 'ANNULE'), 0)
            + COALESCE((SELECT SUM(montant) FROM abandons_creances WHERE facture_id=f.id AND statut='VALIDE'
                        AND created_at::date <= %(au)s), 0)
            ), 0)), 0) AS m
        FROM factures f WHERE f.statut NOT IN ('ANNULEE','BROUILLON') AND f.date_facture <= %(au)s""")
    dettes = one("""
        SELECT COALESCE(SUM(GREATEST(fa.montant_ttc - CASE
            WHEN NOT EXISTS (SELECT 1 FROM paiement_fournisseur_affectations WHERE fa_id=fa.id)
             AND NOT EXISTS (SELECT 1 FROM avoir_fournisseur_affectations WHERE fa_id=fa.id)
            THEN (CASE WHEN COALESCE(fa.date_paiement, fa.date_facture) <= %(au)s THEN COALESCE(fa.montant_paye, 0) ELSE 0 END)
            ELSE (
              COALESCE((SELECT SUM(a.montant) FROM paiement_fournisseur_affectations a
                        JOIN paiements_fournisseurs p ON p.id = a.paiement_id
                        WHERE a.fa_id=fa.id AND p.statut='VALIDE' AND p.date_paiement <= %(au)s), 0)
            + COALESCE((SELECT SUM(a.montant) FROM avoir_fournisseur_affectations a
                        JOIN avoirs_fournisseurs av ON av.id = a.avoir_id
                        WHERE a.fa_id=fa.id AND av.statut='VALIDE' AND av.date_avoir <= %(au)s), 0)
            ) END, 0)), 0) AS m
        FROM factures_achat fa WHERE COALESCE(fa.statut,'') NOT IN ('ANNULEE','ANNULE') AND fa.date_facture <= %(au)s""")

    # Checks
    bloquants, alertes = [], []
    n = lambda sql: int((one(sql) or {}).get("n") or 0)
    k = n("SELECT COUNT(*) AS n FROM factures WHERE statut='BROUILLON' AND date_facture BETWEEN %(du)s AND %(au)s")
    if k: bloquants.append(f"{k} facture(s) client en brouillon datée(s) du mois : émettez-les ou supprimez-les")
    k = n("SELECT COUNT(*) AS n FROM charges WHERE statut IN ('BROUILLON','A_APPROUVER') AND date_charge BETWEEN %(du)s AND %(au)s")
    if k: bloquants.append(f"{k} charge(s) en brouillon ou en attente d'approbation")
    k = n("SELECT COUNT(*) AS n FROM salaires WHERE periode=%(per)s AND statut='BROUILLON'")
    if k: bloquants.append(f"{k} fiche(s) de paie non validée(s)")
    k = n("""SELECT COUNT(*) AS n FROM employes e WHERE e.actif AND COALESCE(e.date_embauche, %(du)s) <= %(au)s AND NOT EXISTS
             (SELECT 1 FROM salaires s WHERE s.employe_id=e.id AND s.periode=%(per)s AND s.statut <> 'ANNULE')""")
    if k: bloquants.append(f"{k} employé(s) actif(s) sans fiche de paie ce mois")
    bloquants += _bloquants_mois_precedents(db, du)
    k = n("""SELECT COUNT(*) AS n FROM bons_livraison bl LEFT JOIN factures f ON f.id = bl.facture_id WHERE bl.type_bl='STOCK'
             AND bl.statut IN ('LIVRE','LIVRE_PARTIEL') AND bl.date_livraison BETWEEN %(du)s AND %(au)s
             AND (bl.facture_id IS NULL OR f.statut='ANNULEE')""")
    if k: alertes.append(f"{k} BL livré(s) dans le mois non facturé(s)")
    k = n("""SELECT COUNT(*) AS n FROM mouvements_tresorerie m JOIN comptes_tresorerie c ON c.id = m.compte_id
             WHERE c.type='BANQUE' AND NOT m.rapproche AND m.date_mvt BETWEEN GREATEST(%(du)s, c.date_ouverture) AND %(au)s""")
    if k: alertes.append(f"{k} mouvement(s) bancaire(s) du mois non rapproché(s)")
    k = n("""SELECT COUNT(*) AS n FROM comptes_tresorerie c WHERE c.type='CAISSE' AND c.actif AND NOT EXISTS
             (SELECT 1 FROM arretes_caisse a WHERE a.compte_id=c.id AND a.date_arrete BETWEEN %(du)s AND %(au)s)""")
    if k: alertes.append(f"{k} caisse(s) sans arrêté ce mois")
    k = n("""SELECT COUNT(*) AS n FROM factures_achat WHERE COALESCE(statut,'') NOT IN ('ANNULEE','ANNULE','PAYEE')
             AND COALESCE(date_echeance, date_facture + 30) <= %(au)s""")
    if k: alertes.append(f"{k} facture(s) fournisseur échue(s) à fin de mois non soldée(s)")

    return {
        "periode": periode, "du": str(du), "au": str(au),
        "resultat": {"chiffre_affaires_ht": ca, "ventes_ht": _f(ventes.get("ht")), "avoirs_ht": _f(av.get("ht")),
                     "nb_factures": int(ventes.get("nb") or 0),
                     "achats_ht": achats, "factures_achat_ht": _f(fa.get("ht")), "receptions_non_facturees_ht": _f(rec.get("ht")),
                     "avoirs_fournisseurs_ht": _f(avf.get("ht")),
                     "charges_ht": tot_charges, "charges_par_categorie": [{"categorie": c["categorie"], "ht": _f(c["ht"])} for c in charges],
                     "masse_salariale": masse, "salaires_bruts": _f(paie.get("brut")), "cnss_patronale": _f(paie.get("patronal")),
                     "accident_travail": _f(paie.get("at")), "tfp_foprolos": _f(paie.get("taxes")), "dotations": dotations,
                     "salaires_nets": _f(paie.get("net")), "nb_fiches": int(paie.get("nb") or 0),
                     "resultat_gestion": resultat,
                     "ventes_stock_ht": _f(marge.get("ht")), "cout_ventes_stock": _f(marge.get("cout")),
                     "marge_ventes_stock": _f(D(marge.get("ht")) - D(marge.get("cout")))},
        "tva": tva,
        "tresorerie": {"comptes": tres, "total": _f(sum(r["solde"] for r in tres))},
        "encours": {"creances_clients": _f(creances.get("m")), "dettes_fournisseurs": _f(dettes.get("m"))},
        "bloquants": bloquants, "alertes": alertes,
    }


def _bloquants_mois_precedents(db, du):
    """Closing a month locks everything before it too: what is still open in the earlier months not
    closed yet (after the current lock) must be settled first."""
    from routes.tresorerie_comptes import periode_cloturee
    lock = periode_cloturee(db)
    p = {"debut": lock + timedelta(days=1) if lock else date(1900, 1, 1), "fin": du - timedelta(days=1)}
    if p["debut"] > p["fin"]:
        return []
    p.update(per1=p["debut"].strftime("%Y-%m"), per2=p["fin"].strftime("%Y-%m"))
    n = lambda sql: int((q(db, sql, p, fetch_one=True) or {}).get("n") or 0)
    out = []
    for k, quoi in (
        (n("SELECT COUNT(*) AS n FROM factures WHERE statut='BROUILLON' AND date_facture BETWEEN %(debut)s AND %(fin)s"),
         "facture(s) client en brouillon"),
        (n("SELECT COUNT(*) AS n FROM charges WHERE statut IN ('BROUILLON','A_APPROUVER') AND date_charge BETWEEN %(debut)s AND %(fin)s"),
         "charge(s) en brouillon ou en attente d'approbation"),
        (n("SELECT COUNT(*) AS n FROM salaires WHERE statut='BROUILLON' AND periode BETWEEN %(per1)s AND %(per2)s"),
         "fiche(s) de paie non validée(s)"),
    ):
        if k:
            out.append(f"{k} {quoi} dans les mois précédents non clôturés")
    return out


@router.get("", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_clotures(db=Depends(get_db)):
    rows = serialize(_rows(q(db, "SELECT id, periode, statut, cloture_le, rouvert_le, motif_reouverture, chiffres FROM clotures_mensuelles ORDER BY periode DESC")))
    for r in rows:
        ch = r.pop("chiffres") or {}
        if isinstance(ch, str):
            ch = json.loads(ch)
        r["resultat_gestion"] = (ch.get("resultat") or {}).get("resultat_gestion")
        r["chiffre_affaires_ht"] = (ch.get("resultat") or {}).get("chiffre_affaires_ht")
    from routes.tresorerie_comptes import periode_cloturee
    lock = periode_cloturee(db)
    return {"clotures": rows, "periode_cloturee_au": str(lock) if lock else None}


@router.get("/{periode}", dependencies=[Depends(require_roles_decorator(ROLES))])
def apercu(periode: str, db=Depends(get_db)):
    """Live figures and checks; for a closed month, also the figures stored at closing."""
    c = q(db, "SELECT * FROM clotures_mensuelles WHERE periode=%s", (periode,), fetch_one=True)
    out = calcul(db, periode)
    if c:
        out["cloture"] = serialize({k: v for k, v in c.items() if k != "chiffres"})
        ch = c["chiffres"]
        out["chiffres_cloture"] = json.loads(ch) if isinstance(ch, str) else ch
    return out


class Cloturer(BaseModel):
    forcer: bool = False      # ADMIN: close despite blocking checks


@router.post("/{periode}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER"]))])
def cloturer(periode: str, data: Cloturer, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    du, au = _bornes(periode)
    if au >= date.today():
        raise HTTPException(400, "On ne clôture qu'un mois terminé")
    ch = calcul(db, periode)
    if ch["bloquants"] and not (data.forcer and user.get("role") == "ADMIN"):
        raise HTTPException(409, "Clôture impossible : " + " ; ".join(ch["bloquants"]))
    from routes.tresorerie_comptes import periode_cloturee
    lock = periode_cloturee(db)
    with tx(db) as cur:
        cur.execute("SELECT statut FROM clotures_mensuelles WHERE periode=%s FOR UPDATE", (periode,))
        ex = cur.fetchone()
        if ex and ex["statut"] == "CLOTUREE":
            raise HTTPException(409, "Mois déjà clôturé")
        # The lock in force before (possibly set by hand): reopening the month puts it back
        ch["verrou_avant"] = str(lock) if lock else None
        cur.execute("""INSERT INTO clotures_mensuelles (periode, statut, chiffres, cloture_par, cloture_le)
                       VALUES (%s,'CLOTUREE',%s::jsonb,%s,CURRENT_TIMESTAMP)
                       ON CONFLICT (periode) DO UPDATE SET statut='CLOTUREE', chiffres=EXCLUDED.chiffres,
                           cloture_par=EXCLUDED.cloture_par, cloture_le=EXCLUDED.cloture_le""",
                    (periode, json.dumps(ch, default=str), user.get("id")))
        if not lock or lock < au:
            cur.execute("""INSERT INTO settings (cle, valeur, type, groupe, description)
                           VALUES ('periode_cloturee_au', %s, 'text', 'Finance', 'Période clôturée jusqu''au (AAAA-MM-JJ)')
                           ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur""", (str(au),))
    try:
        log_activity(db, action="CLOTURE_MENSUELLE", entity_type="CLOTURE", entity_numero=periode, user_id=user.get("id"),
                     user_nom=_user_nom(user), user_role=user.get("role"),
                     changes_summary=f"Mois {periode} clôturé — résultat de gestion {ch['resultat']['resultat_gestion']} TND"
                     + (" (FORCÉ malgré: " + "; ".join(ch["bloquants"]) + ")" if ch["bloquants"] else ""))
    except Exception:
        swallow_audit()
    return {"ok": True, "periode": periode, "cloturee_au": str(max(lock, au) if lock else au), **ch}


class Rouvrir(BaseModel):
    motif: str


@router.post("/{periode}/rouvrir", dependencies=[Depends(require_roles_decorator(["ADMIN"]))])
def rouvrir(periode: str, data: Rouvrir, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    if len((data.motif or "").strip()) < 3:
        raise HTTPException(400, "Motif obligatoire")
    du, au = _bornes(periode)
    with tx(db) as cur:
        cur.execute("SELECT statut, chiffres FROM clotures_mensuelles WHERE periode=%s FOR UPDATE", (periode,))
        c = cur.fetchone()
        if not c or c["statut"] != "CLOTUREE":
            raise HTTPException(409, "Ce mois n'est pas clôturé")
        cur.execute("SELECT periode FROM clotures_mensuelles WHERE statut='CLOTUREE' AND periode > %s ORDER BY periode", (periode,))
        later = [r["periode"] for r in cur.fetchall()]
        if later:
            raise HTTPException(409, f"Rouvrez d'abord les mois suivants : {', '.join(later)}")
        cur.execute("""UPDATE clotures_mensuelles SET statut='ROUVERTE', rouvert_par=%s, rouvert_le=CURRENT_TIMESTAMP,
                           motif_reouverture=%s WHERE periode=%s""", (user.get("id"), data.motif.strip(), periode))
        cur.execute("SELECT MAX(periode) AS p FROM clotures_mensuelles WHERE statut='CLOTUREE'")
        prev = cur.fetchone()["p"]
        # Back to the lock in force before the closing, never below the last month still closed. A
        # closing older than this record: only this month reopens, what precedes it stays locked.
        ch = c["chiffres"] or {}
        ch = json.loads(ch) if isinstance(ch, str) else ch
        avant = ch["verrou_avant"] if "verrou_avant" in ch else str(du - timedelta(days=1))
        candidats = [v for v in (avant, str(_bornes(prev)[1]) if prev else None) if v]
        cur.execute("SELECT valeur FROM settings WHERE cle='periode_cloturee_au'")
        actuel = (cur.fetchone() or {}).get("valeur") or ""
        new_lock = min(max(candidats), actuel) if candidats and actuel else ""
        cur.execute("UPDATE settings SET valeur=%s WHERE cle='periode_cloturee_au'", (new_lock,))
    try:
        log_activity(db, action="CLOTURE_ROUVERTE", entity_type="CLOTURE", entity_numero=periode, user_id=user.get("id"),
                     user_nom=_user_nom(user), user_role=user.get("role"), changes_summary=f"Mois {periode} rouvert: {data.motif}")
    except Exception:
        swallow_audit()
    return {"ok": True, "cloturee_au": new_lock or None}


@router.get("/{periode}/export.csv", dependencies=[Depends(require_roles_decorator(ROLES))])
def export_csv(periode: str, db=Depends(get_db)):
    c = q(db, "SELECT chiffres FROM clotures_mensuelles WHERE periode=%s AND statut='CLOTUREE'", (periode,), fetch_one=True)
    ch = (json.loads(c["chiffres"]) if isinstance(c["chiffres"], str) else c["chiffres"]) if c else calcul(db, periode)
    r = ch["resultat"]
    n = lambda v: f"{float(v or 0):.3f}".replace(".", ",")
    out = io.StringIO()
    w = csv.writer(out, delimiter=";")
    w.writerow([f"Clôture {periode}", "clôturé" if c else "aperçu (non clôturé)"])
    for lbl, key in [("Ventes HT", "ventes_ht"), ("Avoirs clients HT", "avoirs_ht"), ("Chiffre d'affaires HT", "chiffre_affaires_ht"),
                     ("Factures fournisseurs HT", "factures_achat_ht"), ("Réceptions non facturées HT", "receptions_non_facturees_ht"),
                     ("Avoirs fournisseurs HT", "avoirs_fournisseurs_ht"), ("Achats HT", "achats_ht")]:
        w.writerow([lbl, n(r[key])])
    for x in r["charges_par_categorie"]:
        w.writerow([f"Charge — {x['categorie']}", n(x["ht"])])
    for lbl, key in [("Charges HT", "charges_ht"), ("Salaires bruts", "salaires_bruts"), ("CNSS patronale", "cnss_patronale"),
                     ("Masse salariale", "masse_salariale"), ("Résultat de gestion estimé", "resultat_gestion"),
                     ("Ventes depuis le stock HT", "ventes_stock_ht"), ("Coût des ventes depuis le stock", "cout_ventes_stock"),
                     ("Marge sur ventes depuis le stock", "marge_ventes_stock")]:
        w.writerow([lbl, n(r[key])])
    if ch.get("tva"):
        for lbl, key in [("TVA collectée", "collectee"), ("TVA déductible", "deductible"), ("TVA à payer", "a_payer"), ("Crédit de TVA", "credit")]:
            w.writerow([lbl, n(ch["tva"][key])])
    for t in ch["tresorerie"]["comptes"]:
        w.writerow([f"Trésorerie fin de mois — {t['compte']}", n(t["solde"])])
    data = ("﻿" + out.getvalue()).encode("utf-8")
    return StreamingResponse(io.BytesIO(data), media_type="text/csv; charset=utf-8",
                             headers={"Content-Disposition": f'attachment; filename="cloture_{periode}.csv"'})
