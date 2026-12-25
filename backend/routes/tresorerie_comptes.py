"""
SOFEM — Trésorerie : comptes (caisse, banques), journal des mouvements, virements
internes, arrêtés de caisse, rapprochement bancaire, échéancier, période clôturée.

The ledger (mouvements_tresorerie) is append-only.
  • Movements of payments are DERIVED from the documents that already exist
    (encaissements, chèques, traites, espèces, remboursements clients, règlements
    fournisseurs, old supplier invoices marked paid) by sync_ledger(): idempotent,
    one ORIG movement when the money moved, one ANNUL reversal when the document is
    later cancelled / rejected / deleted. Nothing in the existing payment screens had
    to change, and running the sync twice changes nothing.
  • Transfers between accounts, cash-count gaps and manual movements (bank charges…)
    are written here directly; cancelling them writes reversals too.

When the money moves
  virement / espèces ............ the payment day
  customer cheque / traite ...... when cashed (ENCAISSE) — a later "impayé" is reversed
  our cheque / traite ........... when debited by the bank (DEBITE)
  withholding (retenue) ......... not a bank/cash movement (paid with the tax return)

Account balance = opening balance + movements dated on/after the account's opening date.
"""
import csv
import io
import logging
import re
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from auth import get_current_user, require_roles_decorator
from database import get_db, log_activity, q, serialize, atomic
from routes.creances_ext import next_numero
from routes.ventes_stock import D, EPS, r3, tx, _rows, _user_nom
from safe import swallow_audit

logger = logging.getLogger("sofem-tresorerie-comptes")
router = APIRouter(prefix="/api/tresorerie", tags=["tresorerie-comptes"])
FIN = ["ADMIN", "MANAGER", "FINANCE"]
CHIEF = ["ADMIN", "MANAGER"]
CATEGORIES = {"FRAIS_BANCAIRES", "AGIOS", "INTERETS", "APPORT", "PRELEVEMENT", "IMPOTS", "CNSS", "SALAIRES",
              "CHARGES", "AUTRE"}


def _audit(db, user, request, action, eid, numero, summary):
    try:
        log_activity(db, action=action, entity_type="TRESORERIE", entity_id=eid, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None, changes_summary=summary)
    except Exception:
        swallow_audit()


# ════════════════════════════════════════════════════════════════
#  Period lock (période clôturée)
# ════════════════════════════════════════════════════════════════

def periode_cloturee(db) -> Optional[date]:
    r = q(db, "SELECT valeur FROM settings WHERE cle='periode_cloturee_au'", fetch_one=True)
    v = (r or {}).get("valeur")
    try:
        return date.fromisoformat(str(v)[:10]) if v else None
    except Exception:
        return None


def check_periode(db, d, quoi: str = "Cette opération"):
    """Refuse any write dated on or before the closed period."""
    lock = periode_cloturee(db)
    if not lock or d is None:
        return
    if isinstance(d, str):
        d = date.fromisoformat(d[:10])
    if isinstance(d, datetime):
        d = d.date()
    if d <= lock:
        # Neutral wording (« L'avoir », « La facture »…) and French dates
        raise HTTPException(409, f"{quoi} : date du {d.strftime('%d/%m/%Y')}, dans la période clôturée "
                                 f"jusqu'au {lock.strftime('%d/%m/%Y')}")


def check_not_future(d, quoi: str = "Cette opération"):
    """Refuse a document dated after today: an invoice dated ahead would block every
    earlier-dated invoice of its series, a payment dated ahead would sit in the bank today."""
    if d is None:
        return
    if isinstance(d, str):
        d = date.fromisoformat(d[:10])
    if isinstance(d, datetime):
        d = d.date()
    if d > date.today():
        raise HTTPException(400, f"{quoi} : date du {d.strftime('%d/%m/%Y')} dans le futur — "
                                 "saisissez-la le jour venu")


class PeriodeIn(BaseModel):
    jusqu_au: Optional[date] = None   # None = reopen everything


@router.get("/periode", dependencies=[Depends(require_roles_decorator(FIN))])
def get_periode(db=Depends(get_db)):
    lock = periode_cloturee(db)
    return {"cloturee_au": str(lock) if lock else None}


@router.put("/periode", dependencies=[Depends(require_roles_decorator(["ADMIN"]))])
def set_periode(data: PeriodeIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    if data.jusqu_au and data.jusqu_au >= date.today():
        raise HTTPException(400, "On ne clôture qu'une date passée")
    with tx(db) as cur:
        cur.execute("""INSERT INTO settings (cle, valeur, type, groupe, description)
                       VALUES ('periode_cloturee_au', %s, 'text', 'Finance', 'Période clôturée jusqu''au (AAAA-MM-JJ)')
                       ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur""",
                    (str(data.jusqu_au) if data.jusqu_au else "",))
    _audit(db, user, request, "PERIODE_CLOTURE", None, None,
           f"Période clôturée jusqu'au {data.jusqu_au}" if data.jusqu_au else "Période rouverte")
    return {"cloturee_au": str(data.jusqu_au) if data.jusqu_au else None}


# ════════════════════════════════════════════════════════════════
#  Ledger sync from the payment documents
# ════════════════════════════════════════════════════════════════

# Each source: SQL returning source_id, moved, cancelled, date_mvt, sens, montant, compte_id,
# kind (CAISSE|BANQUE, for the default account), libelle, tiers, reference, categorie.
_SOURCES = {
    # Unified customer payments. Cheques/traites with a mirror instrument are handled by CHQ / LC.
    "ENC": """
        SELECT e.id AS source_id,
               -- a planned transfer / cash instalment (EN_ATTENTE) has not reached the account yet
               CASE WHEN e.methode IN ('VIREMENT','ESPECES') THEN (e.statut <> 'EN_ATTENTE' OR COALESCE(e.rapproche, FALSE))
                    ELSE (e.statut = 'ENCAISSE' OR e.rapproche) END AS moved,
               e.statut IN ('REFUSE','ANNULE') AS cancelled,
               CASE WHEN e.methode IN ('VIREMENT','ESPECES') THEN e.date_paiement
                    ELSE COALESCE(e.date_rapprochement, DATE(e.updated_at), e.date_paiement) END AS date_mvt,
               'ENTREE' AS sens, e.montant, e.compte_id,
               CASE WHEN e.methode = 'ESPECES' THEN 'CAISSE' ELSE 'BANQUE' END AS kind,
               'Règlement client ' || e.methode AS libelle, c.nom AS tiers,
               COALESCE(e.reference, e.numero) AS reference, 'REGLEMENT_CLIENT' AS categorie
        FROM encaissements e LEFT JOIN clients c ON c.id = e.client_id
        WHERE NOT (e.methode IN ('CHEQUE','TRAITE') AND (
              EXISTS (SELECT 1 FROM cheques x WHERE x.encaissement_id = e.id)
              OR EXISTS (SELECT 1 FROM lettres_change x WHERE x.encaissement_id = e.id)))""",
    "ESP": """
        SELECT s.id AS source_id, TRUE AS moved, FALSE AS cancelled, s.date_recu AS date_mvt, 'ENTREE' AS sens,
               s.montant, s.compte_id, 'CAISSE' AS kind, 'Espèces client' AS libelle, c.nom AS tiers,
               s.numero AS reference, 'REGLEMENT_CLIENT' AS categorie
        FROM encaissements_especes s LEFT JOIN clients c ON c.id = s.client_id""",
    "CHQ": """
        SELECT x.id AS source_id,
               (x.statut = 'ENCAISSE' OR (x.statut = 'REFUSE' AND x.date_encaisse IS NOT NULL)) AS moved,
               x.statut IN ('REFUSE','ANNULE') AS cancelled,
               COALESCE(x.date_encaisse, x.date_soumis, DATE(x.updated_at), x.date_recu) AS date_mvt,
               'ENTREE' AS sens, x.montant,
               COALESCE(x.compte_id, (SELECT b.compte_id FROM batch_items bi JOIN batch_soumissions b ON b.id = bi.batch_id
                                      WHERE bi.cheque_id = x.id AND b.compte_id IS NOT NULL ORDER BY bi.id DESC LIMIT 1)) AS compte_id,
               'BANQUE' AS kind, 'Chèque client encaissé' AS libelle, c.nom AS tiers,
               x.numero AS reference, 'REGLEMENT_CLIENT' AS categorie
        FROM cheques x LEFT JOIN clients c ON c.id = x.client_id""",
    "LC": """
        SELECT x.id AS source_id,
               CASE WHEN sup THEN x.statut IN ('ENCAISSE','PAYEE')
                    ELSE (x.statut = 'ENCAISSE' OR (x.statut = 'REFUSE' AND x.date_encaisse IS NOT NULL)) END AS moved,
               x.statut IN ('REFUSE','ANNULE') AS cancelled,
               COALESCE(x.date_encaisse, x.date_soumis, DATE(x.updated_at), x.date_recu) AS date_mvt,
               CASE WHEN sup THEN 'SORTIE' ELSE 'ENTREE' END AS sens, x.montant,
               COALESCE(x.compte_id, (SELECT b.compte_id FROM batch_items bi JOIN batch_soumissions b ON b.id = bi.batch_id
                                      WHERE bi.lettre_id = x.id AND b.compte_id IS NOT NULL ORDER BY bi.id DESC LIMIT 1)) AS compte_id,
               'BANQUE' AS kind,
               CASE WHEN sup THEN 'Traite fournisseur payée' ELSE 'Traite client encaissée' END AS libelle,
               COALESCE(c.nom, f.nom, x.destination_name) AS tiers, x.numero AS reference,
               CASE WHEN sup THEN 'REGLEMENT_FOURNISSEUR' ELSE 'REGLEMENT_CLIENT' END AS categorie
        FROM (SELECT l.*, (l.destination_type = 'SUPPLIER' OR l.fa_id IS NOT NULL
                           OR (l.fournisseur_id IS NOT NULL AND l.client_id IS NULL)) AS sup
              FROM lettres_change l) x
        LEFT JOIN clients c ON c.id = x.client_id LEFT JOIN fournisseurs f ON f.id = x.fournisseur_id""",
    "RMB": """
        SELECT r.id AS source_id, TRUE AS moved, r.statut = 'ANNULE' AS cancelled, r.date_remboursement AS date_mvt,
               'SORTIE' AS sens, r.montant, r.compte_id,
               CASE WHEN r.methode = 'ESPECES' THEN 'CAISSE' ELSE 'BANQUE' END AS kind,
               'Remboursement client ' || r.methode AS libelle, c.nom AS tiers, r.numero AS reference,
               'REMBOURSEMENT_CLIENT' AS categorie
        FROM remboursements_clients r LEFT JOIN clients c ON c.id = r.client_id""",
    "PFL": """
        SELECT l.id AS source_id,
               CASE WHEN l.methode IN ('ESPECES','VIREMENT') THEN TRUE ELSE l.statut = 'DEBITE' END AS moved,
               (p.statut = 'ANNULE' OR l.statut = 'REJETE') AS cancelled,
               CASE WHEN l.methode IN ('ESPECES','VIREMENT') THEN p.date_paiement
                    ELSE COALESCE(l.date_debit, p.date_paiement) END AS date_mvt,
               'SORTIE' AS sens, l.montant, l.compte_id,
               CASE WHEN l.methode = 'ESPECES' THEN 'CAISSE' ELSE 'BANQUE' END AS kind,
               'Règlement fournisseur ' || l.methode AS libelle, f.nom AS tiers,
               COALESCE(l.reference, p.numero) AS reference, 'REGLEMENT_FOURNISSEUR' AS categorie
        FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
        LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
        WHERE l.methode <> 'RETENUE'""",
    # General expenses paid (Charges)
    "DEP": """
        SELECT c.id AS source_id, (c.statut = 'PAYEE' OR (c.statut = 'ANNULEE' AND c.date_paiement IS NOT NULL)) AS moved,
               c.statut = 'ANNULEE' AS cancelled, c.date_paiement AS date_mvt, 'SORTIE' AS sens,
               c.montant_ttc - COALESCE(c.retenue_montant, 0) AS montant,
               c.compte_id, CASE WHEN c.mode_paiement = 'ESPECES' THEN 'CAISSE' ELSE 'BANQUE' END AS kind,
               'Charge: ' || c.libelle AS libelle, c.fournisseur_nom AS tiers, c.numero AS reference, 'CHARGES' AS categorie
        FROM charges c""",
    # Salary advances (paid when given) and salaries paid
    "AVS": """
        SELECT a.id AS source_id, TRUE AS moved, a.statut = 'ANNULE' AS cancelled, a.date_avance AS date_mvt, 'SORTIE' AS sens,
               a.montant, a.compte_id, CASE WHEN a.mode_paiement = 'ESPECES' THEN 'CAISSE' ELSE 'BANQUE' END AS kind,
               'Avance sur salaire' AS libelle, e.nom || ' ' || COALESCE(e.prenom,'') AS tiers, a.numero AS reference,
               'SALAIRES' AS categorie
        FROM avances_salaire a JOIN employes e ON e.id = a.employe_id""",
    "SAL": """
        SELECT s.id AS source_id, (s.statut = 'PAYE' OR (s.statut = 'ANNULE' AND s.date_paiement IS NOT NULL)) AS moved,
               s.statut = 'ANNULE' AS cancelled, s.date_paiement AS date_mvt, 'SORTIE' AS sens, s.net_a_payer AS montant,
               s.compte_id, CASE WHEN s.mode_paiement = 'ESPECES' THEN 'CAISSE' ELSE 'BANQUE' END AS kind,
               'Salaire ' || s.periode AS libelle, e.nom || ' ' || COALESCE(e.prenom,'') AS tiers, s.numero AS reference,
               'SALAIRES' AS categorie
        FROM salaires s JOIN employes e ON e.id = s.employe_id
        -- a slip paid by a transfer order executed as ONE bank movement is in that movement (source OV)
        WHERE NOT EXISTS (SELECT 1 FROM ordres_virement o WHERE o.id = s.ordre_virement_id AND o.mouvement_groupe
                          AND o.statut = 'EXECUTE')""",
    # Salary transfer order executed as one bank movement (setting virement_mouvement_groupe, P1.6)
    "OV": """
        SELECT o.id AS source_id, o.statut = 'EXECUTE' AS moved, FALSE AS cancelled, o.date_execution AS date_mvt,
               'SORTIE' AS sens, o.total AS montant, o.compte_id, 'BANQUE' AS kind,
               'Virement des salaires ' || o.periode AS libelle, NULL::text AS tiers, o.numero AS reference,
               'SALAIRES' AS categorie
        FROM ordres_virement o WHERE o.mouvement_groupe""",
    # Supplier invoices marked paid the old way (no payment record, no traite)
    "FAL": """
        SELECT fa.id AS source_id, TRUE AS moved, FALSE AS cancelled,
               COALESCE(fa.date_paiement, fa.date_facture) AS date_mvt, 'SORTIE' AS sens, fa.montant_ttc AS montant,
               NULL::int AS compte_id, 'BANQUE' AS kind, 'Facture fournisseur payée' AS libelle,
               COALESCE(f.nom, fa.fournisseur) AS tiers, fa.numero AS reference, 'REGLEMENT_FOURNISSEUR' AS categorie
        FROM factures_achat fa LEFT JOIN fournisseurs f ON f.id = fa.fournisseur_id
        WHERE fa.statut = 'PAYEE'
          AND NOT EXISTS (SELECT 1 FROM paiement_fournisseur_affectations a WHERE a.fa_id = fa.id)
          AND NOT EXISTS (SELECT 1 FROM avoir_fournisseur_affectations a WHERE a.fa_id = fa.id)
          AND NOT EXISTS (SELECT 1 FROM lettres_change l WHERE l.fa_id = fa.id)""",
}


def sync_ledger(db) -> dict:
    """Bring the ledger in line with the payment documents. Idempotent."""
    stats = {"crees": 0, "contrepasses": 0}
    with tx(db) as cur:
        cur.execute("SELECT pg_advisory_xact_lock(hashtext('sync_ledger'))")
        cur.execute("SELECT type, id FROM comptes_tresorerie WHERE actif ORDER BY par_defaut DESC, id")
        defaults = {}
        for r in cur.fetchall():
            defaults.setdefault(r["type"], r["id"])
        for stype, sql in _SOURCES.items():
            cur.execute(f"SELECT * FROM ({sql}) s")
            src = {r["source_id"]: r for r in cur.fetchall()}
            cur.execute("""SELECT m.*, EXISTS (SELECT 1 FROM mouvements_tresorerie a WHERE a.source_type = m.source_type
                                                AND a.source_id = m.source_id AND a.nature = 'ANNUL') AS has_annul
                           FROM mouvements_tresorerie m WHERE m.source_type=%s AND m.nature='ORIG'""", (stype,))
            led = {r["source_id"]: r for r in cur.fetchall()}
            for sid, s in src.items():
                if sid in led or not s["moved"] or s["cancelled"] or D(s["montant"]) <= 0 or not s["date_mvt"]:
                    continue
                compte = s["compte_id"] or defaults.get(s["kind"]) or defaults.get("BANQUE")
                if not compte:
                    continue
                cur.execute("""INSERT INTO mouvements_tresorerie (compte_id, date_mvt, sens, montant, libelle, tiers, reference,
                                   categorie, source_type, source_id, nature)
                               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'ORIG')""",
                            (compte, s["date_mvt"], s["sens"], r3(D(s["montant"])), s["libelle"], s["tiers"],
                             s["reference"], s["categorie"], stype, sid))
                stats["crees"] += 1
            for sid, m in led.items():
                s = src.get(sid)
                if m["has_annul"] or (s is not None and not s["cancelled"]):
                    continue
                # Cancelled, rejected after cashing, or deleted: reverse on the same account
                cur.execute("""INSERT INTO mouvements_tresorerie (compte_id, date_mvt, sens, montant, libelle, tiers, reference,
                                   categorie, source_type, source_id, nature, contrepasse_de)
                               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'ANNUL',%s)""",
                            (m["compte_id"], max(date.today(), m["date_mvt"]), "SORTIE" if m["sens"] == "ENTREE" else "ENTREE",
                             m["montant"], "Contrepassation: " + (m["libelle"] or "")
                             + (" (annulé, impayé ou rejeté)" if s is not None else " (document supprimé)"),
                             m["tiers"], m["reference"], m["categorie"], stype, sid, m["id"]))
                stats["contrepasses"] += 1
    return stats


@router.post("/sync", dependencies=[Depends(require_roles_decorator(FIN))])
def run_sync(db=Depends(get_db)):
    return sync_ledger(db)


# ════════════════════════════════════════════════════════════════
#  Banks and accounts
# ════════════════════════════════════════════════════════════════

class BanqueIn(BaseModel):
    code: str
    nom: str
    actif: bool = True


@router.get("/banques", dependencies=[Depends(require_roles_decorator(FIN))])
def list_banques(db=Depends(get_db)):
    return serialize(_rows(q(db, "SELECT * FROM banques ORDER BY actif DESC, nom")))


@router.post("/banques", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
def add_banque(data: BanqueIn, db=Depends(get_db)):
    with tx(db) as cur:
        cur.execute("""INSERT INTO banques (code, nom, actif) VALUES (%s,%s,%s)
                       ON CONFLICT (code) DO UPDATE SET nom=EXCLUDED.nom, actif=EXCLUDED.actif RETURNING id""",
                    (data.code.strip().upper(), data.nom.strip(), data.actif))
        return {"id": cur.fetchone()["id"]}


class CompteIn(BaseModel):
    code: str
    nom: str
    type: str                       # CAISSE | BANQUE
    banque_id: Optional[int] = None
    rib: Optional[str] = None
    solde_initial: float = 0
    date_ouverture: Optional[date] = None
    par_defaut: bool = False
    actif: bool = True


# A movement counts from the account's opening on; a reversal follows the movement it
# reverses (a reversal of a movement older than the opening balance is in that balance too).
_EFF_DATE = "COALESCE((SELECT o.date_mvt FROM mouvements_tresorerie o WHERE o.id = m.contrepasse_de), m.date_mvt)"


def soldes(cur_or_db, au: Optional[date] = None):
    au = au or date.today()
    sql = """
        SELECT c.*, b.nom AS banque_nom,
               c.solde_initial
               + COALESCE((SELECT SUM(CASE WHEN m.sens='ENTREE' THEN m.montant ELSE -m.montant END)
                           FROM mouvements_tresorerie m WHERE m.compte_id = c.id
                             AND COALESCE((SELECT o.date_mvt FROM mouvements_tresorerie o WHERE o.id = m.contrepasse_de), m.date_mvt) >= c.date_ouverture AND m.date_mvt <= %(au)s), 0) AS solde,
               (SELECT COUNT(*) FROM mouvements_tresorerie m WHERE m.compte_id = c.id AND NOT m.rapproche
                  AND COALESCE((SELECT o.date_mvt FROM mouvements_tresorerie o WHERE o.id = m.contrepasse_de), m.date_mvt) >= c.date_ouverture) AS non_rapproches,
               (SELECT MAX(date_arrete) FROM arretes_caisse a WHERE a.compte_id = c.id) AS dernier_arrete
        FROM comptes_tresorerie c LEFT JOIN banques b ON b.id = c.banque_id
        ORDER BY c.actif DESC, c.type, c.par_defaut DESC, c.nom"""
    if hasattr(cur_or_db, "execute"):
        cur_or_db.execute(sql, {"au": au})
        return cur_or_db.fetchall()
    return _rows(q(cur_or_db, sql, {"au": au}))


@router.get("/comptes", dependencies=[Depends(require_roles_decorator(FIN))])
def list_comptes(db=Depends(get_db)):
    sync_ledger(db)
    rows = serialize(soldes(db))
    tot = lambda t: round(sum(float(r["solde"]) for r in rows if r["type"] == t and r["actif"]), 3)
    return {"comptes": rows, "total_caisse": tot("CAISSE"), "total_banque": tot("BANQUE"),
            "total": round(tot("CAISSE") + tot("BANQUE"), 3), "periode_cloturee_au": str(periode_cloturee(db) or "") or None}


def _save_compte(cur, data: CompteIn, cid=None):
    t = (data.type or "").upper()
    if t not in ("CAISSE", "BANQUE"):
        raise HTTPException(400, "Type: CAISSE ou BANQUE")
    if data.par_defaut:
        cur.execute("UPDATE comptes_tresorerie SET par_defaut=FALSE WHERE type=%s AND id <> COALESCE(%s, -1)", (t, cid))
    vals = (data.code.strip().upper(), data.nom.strip(), t, data.banque_id, (data.rib or "").strip() or None,
            r3(D(data.solde_initial)), data.date_ouverture or date.today(), data.par_defaut, data.actif)
    if cid:
        cur.execute("""UPDATE comptes_tresorerie SET code=%s, nom=%s, type=%s, banque_id=%s, rib=%s, solde_initial=%s,
                           date_ouverture=%s, par_defaut=%s, actif=%s WHERE id=%s RETURNING id""", vals + (cid,))
    else:
        cur.execute("""INSERT INTO comptes_tresorerie (code, nom, type, banque_id, rib, solde_initial, date_ouverture,
                           par_defaut, actif) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""", vals)
    r = cur.fetchone()
    if not r:
        raise HTTPException(404, "Compte introuvable")
    return r["id"]


@router.post("/comptes", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
def create_compte(data: CompteIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    check_periode(db, data.date_ouverture or date.today(), "L'ouverture du compte")
    with tx(db) as cur:
        cid = _save_compte(cur, data)
    _audit(db, user, request, "COMPTE_CREATE", cid, data.code, f"Compte {data.code} {data.nom}, solde d'ouverture {data.solde_initial}")
    return {"id": cid}


@router.put("/comptes/{cid}", dependencies=[Depends(require_roles_decorator(CHIEF))])
def update_compte(cid: int, data: CompteIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    old = q(db, "SELECT * FROM comptes_tresorerie WHERE id=%s", (cid,), fetch_one=True)
    if not old:
        raise HTTPException(404, "Compte introuvable")
    if (D(old["solde_initial"]) != r3(D(data.solde_initial)) or old["date_ouverture"] != (data.date_ouverture or old["date_ouverture"])):
        check_periode(db, min(old["date_ouverture"], data.date_ouverture or old["date_ouverture"]), "Le solde d'ouverture")
    if not data.date_ouverture:
        data.date_ouverture = old["date_ouverture"]
    with tx(db) as cur:
        _save_compte(cur, data, cid)
    _audit(db, user, request, "COMPTE_UPDATE", cid, data.code, f"Compte {data.code} modifié")
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  Journal / statement of an account
# ════════════════════════════════════════════════════════════════

def _releve(db, cid, du: Optional[date], au: Optional[date]):
    c = q(db, "SELECT c.*, b.nom AS banque_nom FROM comptes_tresorerie c LEFT JOIN banques b ON b.id=c.banque_id WHERE c.id=%s",
          (cid,), fetch_one=True)
    if not c:
        raise HTTPException(404, "Compte introuvable")
    au = au or date.today()
    du = max(du or c["date_ouverture"], c["date_ouverture"])
    prev = q(db, f"""SELECT COALESCE(SUM(CASE WHEN sens='ENTREE' THEN montant ELSE -montant END),0) AS s
                    FROM mouvements_tresorerie m WHERE compte_id=%s AND {_EFF_DATE} >= %s AND date_mvt < %s""",
             (cid, c["date_ouverture"], du), fetch_one=True)
    ouverture = D(c["solde_initial"]) + D(prev["s"])
    mv = serialize(_rows(q(db, f"""SELECT m.*, (SELECT COUNT(*) FROM releve_bancaire_lignes r WHERE r.mouvement_id = m.id) AS lien_releve
                                  FROM mouvements_tresorerie m WHERE compte_id=%s AND date_mvt BETWEEN %s AND %s
                                    AND {_EFF_DATE} >= %s
                                  ORDER BY date_mvt, id""", (cid, du, au, c["date_ouverture"]))))
    s = ouverture
    entrees = sorties = Decimal(0)
    for m in mv:
        amt = D(m["montant"])
        if m["sens"] == "ENTREE":
            s += amt; entrees += amt
        else:
            s -= amt; sorties += amt
        m["solde"] = float(r3(s))
    return {"compte": serialize(c), "du": str(du), "au": str(au), "solde_ouverture": float(r3(ouverture)),
            "total_entrees": float(r3(entrees)), "total_sorties": float(r3(sorties)), "solde_cloture": float(r3(s)),
            "mouvements": mv}


@router.get("/comptes/{cid}/releve", dependencies=[Depends(require_roles_decorator(FIN))])
def releve_compte(cid: int, du: Optional[date] = None, au: Optional[date] = None, db=Depends(get_db)):
    sync_ledger(db)
    return _releve(db, cid, du, au)


@router.get("/comptes/{cid}/releve.csv", dependencies=[Depends(require_roles_decorator(FIN))])
def releve_csv(cid: int, du: Optional[date] = None, au: Optional[date] = None, db=Depends(get_db)):
    """Journal de banque / de caisse for Excel (';' and decimal commas)."""
    sync_ledger(db)
    r = _releve(db, cid, du, au)
    out = io.StringIO()
    w = csv.writer(out, delimiter=";")
    n = lambda v: f"{float(v):.3f}".replace(".", ",")
    w.writerow([f"Journal {r['compte']['nom']}", f"du {r['du']} au {r['au']}"])
    w.writerow(["Date", "Libellé", "Tiers", "Référence", "Catégorie", "Entrée", "Sortie", "Solde", "Rapproché"])
    w.writerow([r["du"], "Solde d'ouverture", "", "", "", "", "", n(r["solde_ouverture"]), ""])
    for m in r["mouvements"]:
        w.writerow([m["date_mvt"], m["libelle"] or "", m["tiers"] or "", m["reference"] or "", m["categorie"] or "",
                    n(m["montant"]) if m["sens"] == "ENTREE" else "", n(m["montant"]) if m["sens"] == "SORTIE" else "",
                    n(m["solde"]), "oui" if m["rapproche"] else ""])
    w.writerow([r["au"], "Solde de clôture", "", "", "", n(r["total_entrees"]), n(r["total_sorties"]), n(r["solde_cloture"]), ""])
    data = ("﻿" + out.getvalue()).encode("utf-8")
    return StreamingResponse(io.BytesIO(data), media_type="text/csv; charset=utf-8",
                             headers={"Content-Disposition": f'attachment; filename="journal_{r["compte"]["code"]}_{r["du"]}_{r["au"]}.csv"'})


# ════════════════════════════════════════════════════════════════
#  Manual movements, account change, reconciliation flag
# ════════════════════════════════════════════════════════════════

class MouvementIn(BaseModel):
    compte_id: int
    date_mvt: Optional[date] = None
    sens: str
    montant: float
    categorie: str = "AUTRE"
    libelle: str
    tiers: Optional[str] = None
    reference: Optional[str] = None


def _insert_mvt(cur, compte_id, d, sens, montant, libelle, categorie, stype, sid, user, tiers=None, reference=None,
                nature="ORIG", contre=None):
    cur.execute("""INSERT INTO mouvements_tresorerie (compte_id, date_mvt, sens, montant, libelle, tiers, reference, categorie,
                       source_type, source_id, nature, contrepasse_de, created_by)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                (compte_id, d, sens, r3(D(montant)), libelle, tiers, reference, categorie, stype, sid, nature, contre,
                 (user or {}).get("id")))
    return cur.fetchone()["id"]


@router.post("/mouvements", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
def create_mouvement(data: MouvementIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Bank charges, agios, interest, owner's contribution… (not a customer/supplier payment)."""
    sens = (data.sens or "").upper()
    cat = (data.categorie or "AUTRE").upper()
    if sens not in ("ENTREE", "SORTIE") or cat not in CATEGORIES:
        raise HTTPException(400, f"Sens ENTREE/SORTIE ; catégorie parmi {', '.join(sorted(CATEGORIES))}")
    if D(data.montant) <= 0 or len((data.libelle or "").strip()) < 3:
        raise HTTPException(400, "Montant et libellé obligatoires")
    d = data.date_mvt or date.today()
    check_periode(db, d, "Le mouvement")
    with tx(db) as cur:
        cur.execute("SELECT id FROM comptes_tresorerie WHERE id=%s AND actif", (data.compte_id,))
        if not cur.fetchone():
            raise HTTPException(404, "Compte introuvable ou inactif")
        mid = _insert_mvt(cur, data.compte_id, d, sens, data.montant, data.libelle.strip(), cat, "MAN", None, user,
                          data.tiers, data.reference)
        cur.execute("UPDATE mouvements_tresorerie SET source_id=id WHERE id=%s", (mid,))
    _audit(db, user, request, "MOUVEMENT_MANUEL", mid, None, f"{sens} {data.montant} {cat}: {data.libelle}")
    return {"id": mid}


class Motif(BaseModel):
    motif: str


@router.post("/mouvements/{mid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF))])
def annuler_mouvement(mid: int, data: Motif, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Only manual movements are cancelled here (payments are cancelled on their own screens)."""
    m = q(db, "SELECT * FROM mouvements_tresorerie WHERE id=%s", (mid,), fetch_one=True)
    if not m or m["source_type"] != "MAN" or m["nature"] != "ORIG":
        raise HTTPException(409, "Seul un mouvement manuel s'annule ici (un règlement s'annule depuis son écran)")
    if len((data.motif or "").strip()) < 3:
        raise HTTPException(400, "Motif obligatoire")
    check_periode(db, date.today(), "La contrepassation")
    with tx(db) as cur:
        cur.execute("SELECT 1 FROM mouvements_tresorerie WHERE source_type='MAN' AND source_id=%s AND nature='ANNUL'", (m["source_id"],))
        if cur.fetchone():
            raise HTTPException(409, "Déjà contrepassé")
        _insert_mvt(cur, m["compte_id"], date.today(), "SORTIE" if m["sens"] == "ENTREE" else "ENTREE", m["montant"],
                    f"Contrepassation: {m['libelle']} — {data.motif.strip()}", m["categorie"], "MAN", m["source_id"], user,
                    m["tiers"], m["reference"], "ANNUL", mid)
    _audit(db, user, request, "MOUVEMENT_ANNULE", mid, None, data.motif)
    return {"ok": True}


class CompteChange(BaseModel):
    compte_id: int


@router.put("/mouvements/{mid}/compte", dependencies=[Depends(require_roles_decorator(FIN))])
def change_compte(mid: int, data: CompteChange, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """A payment went to another bank account than the default: move it (and its reversal)."""
    m = q(db, "SELECT * FROM mouvements_tresorerie WHERE id=%s", (mid,), fetch_one=True)
    if not m:
        raise HTTPException(404, "Mouvement introuvable")
    if m["rapproche"]:
        raise HTTPException(409, "Mouvement rapproché: annulez d'abord le rapprochement")
    check_periode(db, m["date_mvt"], "Le mouvement")
    with tx(db) as cur:
        cur.execute("SELECT type FROM comptes_tresorerie WHERE id=%s AND actif", (data.compte_id,))
        if not cur.fetchone():
            raise HTTPException(404, "Compte introuvable ou inactif")
        cur.execute("""UPDATE mouvements_tresorerie SET compte_id=%s
                       WHERE id=%s OR contrepasse_de=%s OR (source_type IS NOT NULL AND source_type=%s AND source_id=%s
                             AND source_type NOT IN ('VIR','ARR'))""",
                    (data.compte_id, mid, mid, m["source_type"], m["source_id"]))
    _audit(db, user, request, "MOUVEMENT_COMPTE", mid, None, f"Mouvement {mid} → compte {data.compte_id}")
    return {"ok": True}


class Rapprocher(BaseModel):
    rapproche: bool = True
    date: Optional[date] = None


@router.put("/mouvements/{mid}/rapprocher", dependencies=[Depends(require_roles_decorator(FIN))])
def rapprocher_mouvement(mid: int, data: Rapprocher, db=Depends(get_db)):
    with tx(db) as cur:
        cur.execute("UPDATE mouvements_tresorerie SET rapproche=%s, date_rapprochement=%s WHERE id=%s RETURNING id",
                    (data.rapproche, (data.date or date.today()) if data.rapproche else None, mid))
        if not cur.fetchone():
            raise HTTPException(404, "Mouvement introuvable")
        if not data.rapproche:
            cur.execute("UPDATE releve_bancaire_lignes SET mouvement_id=NULL WHERE mouvement_id=%s", (mid,))
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  Transfers between accounts (versement, retrait, virement)
# ════════════════════════════════════════════════════════════════

class VirementIn(BaseModel):
    compte_source_id: int
    compte_dest_id: int
    montant: float
    date_virement: Optional[date] = None
    reference: Optional[str] = None
    libelle: Optional[str] = None


@router.get("/virements", dependencies=[Depends(require_roles_decorator(FIN))])
def list_virements(db=Depends(get_db)):
    return serialize(_rows(q(db, """SELECT v.*, s.nom AS source_nom, d.nom AS dest_nom FROM virements_internes v
                                    JOIN comptes_tresorerie s ON s.id = v.compte_source_id
                                    JOIN comptes_tresorerie d ON d.id = v.compte_dest_id ORDER BY v.date_virement DESC, v.id DESC""")))


@router.post("/virements", status_code=201, dependencies=[Depends(require_roles_decorator(FIN))])
def create_virement(data: VirementIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    if data.compte_source_id == data.compte_dest_id:
        raise HTTPException(400, "Comptes source et destination identiques")
    m = r3(D(data.montant))
    if m <= 0:
        raise HTTPException(400, "Montant invalide")
    d = data.date_virement or date.today()
    check_periode(db, d, "Le virement")
    with tx(db) as cur:
        cur.execute("SELECT id, type, nom FROM comptes_tresorerie WHERE id IN (%s,%s) AND actif", (data.compte_source_id, data.compte_dest_id))
        cs = {r["id"]: r for r in cur.fetchall()}
        if len(cs) != 2:
            raise HTTPException(404, "Compte introuvable ou inactif")
        src, dst = cs[data.compte_source_id], cs[data.compte_dest_id]
        typ = {("CAISSE", "BANQUE"): "VERSEMENT", ("BANQUE", "CAISSE"): "RETRAIT"}.get((src["type"], dst["type"]), "VIREMENT")
        if src["type"] == "CAISSE":
            bal = next(r for r in soldes(cur, d) if r["id"] == src["id"])["solde"]
            if D(bal) + EPS < m:
                raise HTTPException(409, f"La caisse n'a que {r3(D(bal))} TND au {d}")
        numero = next_numero(cur, "virements_internes", "VI", d)
        cur.execute("""INSERT INTO virements_internes (numero, type, compte_source_id, compte_dest_id, montant, date_virement,
                           reference, libelle, created_by) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (numero, typ, src["id"], dst["id"], m, d, data.reference, data.libelle, user.get("id")))
        vid = cur.fetchone()["id"]
        lib = data.libelle or {"VERSEMENT": "Versement espèces en banque", "RETRAIT": "Retrait d'espèces"}.get(typ, "Virement interne")
        _insert_mvt(cur, src["id"], d, "SORTIE", m, f"{lib} → {dst['nom']}", "VIREMENT", "VIR", vid * 2, user, reference=numero)
        _insert_mvt(cur, dst["id"], d, "ENTREE", m, f"{lib} ← {src['nom']}", "VIREMENT", "VIR", vid * 2 + 1, user, reference=numero)
    _audit(db, user, request, "VIREMENT_INTERNE", vid, numero, f"{numero} {typ} {m} {src['nom']} → {dst['nom']}")
    return {"id": vid, "numero": numero, "type": typ}


@router.post("/virements/{vid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF))])
def annuler_virement(vid: int, data: Motif, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    v = q(db, "SELECT * FROM virements_internes WHERE id=%s", (vid,), fetch_one=True)
    if not v or v["statut"] != "VALIDE":
        raise HTTPException(409, "Virement introuvable ou déjà annulé")
    check_periode(db, date.today(), "La contrepassation")
    with tx(db) as cur:
        cur.execute("SELECT * FROM mouvements_tresorerie WHERE source_type='VIR' AND source_id IN (%s,%s) AND nature='ORIG'",
                    (vid * 2, vid * 2 + 1))
        for m in cur.fetchall():
            _insert_mvt(cur, m["compte_id"], date.today(), "SORTIE" if m["sens"] == "ENTREE" else "ENTREE", m["montant"],
                        f"Annulation {v['numero']}: {data.motif}", "VIREMENT", "VIR", m["source_id"], user,
                        reference=v["numero"], nature="ANNUL", contre=m["id"])
        cur.execute("UPDATE virements_internes SET statut='ANNULE' WHERE id=%s", (vid,))
    _audit(db, user, request, "VIREMENT_ANNULE", vid, v["numero"], data.motif)
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  Cash count (arrêté de caisse)
# ════════════════════════════════════════════════════════════════

class ArreteIn(BaseModel):
    compte_id: int
    date_arrete: Optional[date] = None
    montant_compte: Optional[float] = None
    billetage: Optional[dict] = None    # {"50": 3, "20": 10, "0.5": 4, …} (TND per piece/note)
    justification: Optional[str] = None


@router.get("/arretes", dependencies=[Depends(require_roles_decorator(FIN))])
def list_arretes(compte_id: Optional[int] = None, db=Depends(get_db)):
    sql = "SELECT a.*, c.nom AS compte_nom FROM arretes_caisse a JOIN comptes_tresorerie c ON c.id = a.compte_id"
    params = []
    if compte_id:
        sql += " WHERE a.compte_id=%s"; params.append(compte_id)
    return serialize(_rows(q(db, sql + " ORDER BY a.date_arrete DESC, a.id DESC", params)))


@router.post("/arretes", status_code=201, dependencies=[Depends(require_roles_decorator(FIN))])
def create_arrete(data: ArreteIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Count the cash: book balance vs counted. A gap is posted as an ECART_CAISSE
    movement, with a justification (required when there is a gap)."""
    d = data.date_arrete or date.today()
    check_periode(db, d, "L'arrêté de caisse")
    sync_ledger(db)
    total_billets = None
    if data.billetage:
        try:
            total_billets = sum((D(k) * D(v) for k, v in data.billetage.items()), Decimal(0))
        except Exception:
            raise HTTPException(400, "Billetage invalide")
    compte = r3(D(data.montant_compte)) if data.montant_compte is not None else (r3(total_billets) if total_billets is not None else None)
    if compte is None or compte < 0:
        raise HTTPException(400, "Montant compté obligatoire")
    with tx(db) as cur:
        cur.execute("SELECT * FROM comptes_tresorerie WHERE id=%s AND actif", (data.compte_id,))
        c = cur.fetchone()
        if not c or c["type"] != "CAISSE":
            raise HTTPException(400, "Un arrêté se fait sur un compte de caisse")
        theo = r3(D(next(r for r in soldes(cur, d) if r["id"] == c["id"])["solde"]))
        ecart = compte - theo
        if abs(ecart) > EPS and len((data.justification or "").strip()) < 3:
            raise HTTPException(409, f"Écart de {r3(ecart)} TND (compté {compte}, théorique {theo}) : justification obligatoire")
        numero = next_numero(cur, "arretes_caisse", "AC", d)
        cur.execute("""INSERT INTO arretes_caisse (numero, compte_id, date_arrete, solde_theorique, montant_compte, ecart,
                           billetage, justification, created_by) VALUES (%s,%s,%s,%s,%s,%s,%s::jsonb,%s,%s) RETURNING id""",
                    (numero, c["id"], d, theo, compte, r3(ecart), __import__("json").dumps(data.billetage) if data.billetage else None,
                     data.justification, user.get("id")))
        aid = cur.fetchone()["id"]
        if abs(ecart) > EPS:
            mid = _insert_mvt(cur, c["id"], d, "ENTREE" if ecart > 0 else "SORTIE", abs(ecart),
                              f"Écart de caisse {numero}: {data.justification}", "ECART_CAISSE", "ARR", aid, user, reference=numero)
            cur.execute("UPDATE arretes_caisse SET mouvement_id=%s WHERE id=%s", (mid, aid))
    _audit(db, user, request, "ARRETE_CAISSE", aid, numero, f"{numero}: théorique {theo}, compté {compte}, écart {r3(ecart)}")
    return {"id": aid, "numero": numero, "solde_theorique": float(theo), "montant_compte": float(compte), "ecart": float(r3(ecart))}


# ════════════════════════════════════════════════════════════════
#  Bank statement import and matching (rapprochement bancaire)
# ════════════════════════════════════════════════════════════════

def _parse_amount(s):
    s = (s or "").strip().replace(" ", "").replace(" ", "")
    if not s:
        return None
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    else:
        s = s.replace(",", ".")
    return D(s)


def _parse_date(s):
    s = (s or "").strip()
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            pass
    return None


class LigneReleve(BaseModel):
    date: date
    libelle: Optional[str] = None
    montant: float      # + crédit, − débit


class ImportReleve(BaseModel):
    csv: Optional[str] = None            # date;libellé;montant  or  date;libellé;débit;crédit
    lignes: Optional[List[LigneReleve]] = None


def _auto_match(cur, cid):
    """Match each statement line to one movement: same account, same direction and
    amount, date within 7 days, the closest date first."""
    cur.execute("SELECT * FROM releve_bancaire_lignes WHERE compte_id=%s AND mouvement_id IS NULL ORDER BY date_operation, id", (cid,))
    n = 0
    for l in cur.fetchall():
        sens = "ENTREE" if D(l["montant"]) > 0 else "SORTIE"
        cur.execute("""SELECT id FROM mouvements_tresorerie m WHERE compte_id=%s AND NOT rapproche AND sens=%s
                         AND ABS(montant - %s) < 0.0005 AND ABS(date_mvt - %s) <= 7
                         AND NOT EXISTS (SELECT 1 FROM releve_bancaire_lignes r WHERE r.mouvement_id = m.id)
                       ORDER BY ABS(date_mvt - %s), id LIMIT 1""",
                    (cid, sens, abs(D(l["montant"])), l["date_operation"], l["date_operation"]))
        m = cur.fetchone()
        if m:
            cur.execute("UPDATE releve_bancaire_lignes SET mouvement_id=%s WHERE id=%s", (m["id"], l["id"]))
            cur.execute("UPDATE mouvements_tresorerie SET rapproche=TRUE, date_rapprochement=%s WHERE id=%s",
                        (l["date_operation"], m["id"]))
            n += 1
    return n


@router.post("/comptes/{cid}/releve-import", dependencies=[Depends(require_roles_decorator(FIN))])
def import_releve(cid: int, data: ImportReleve, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    lignes = []
    if data.csv:
        text = data.csv.lstrip("﻿")
        delim = ";" if text.count(";") >= text.count(",") else ","
        for row in csv.reader(io.StringIO(text), delimiter=delim):
            if len(row) < 3:
                continue
            d = _parse_date(row[0])
            if not d:
                continue   # header or junk
            if len(row) >= 4 and (row[2].strip() or row[3].strip()) and not re.search(r"[A-Za-z]", row[2] + row[3]):
                debit, credit = _parse_amount(row[2]) or Decimal(0), _parse_amount(row[3]) or Decimal(0)
                amt = credit - debit
            else:
                amt = _parse_amount(row[2])
            if amt is None or abs(amt) < EPS:
                continue
            lignes.append((d, (row[1] or "").strip()[:300], r3(amt)))
    for l in data.lignes or []:
        lignes.append((l.date, (l.libelle or "")[:300], r3(D(l.montant))))
    if not lignes:
        raise HTTPException(400, "Aucune ligne lisible (attendu: date;libellé;montant ou date;libellé;débit;crédit)")
    sync_ledger(db)
    lot = datetime.now().strftime("%Y%m%d%H%M%S")
    with tx(db) as cur:
        cur.execute("SELECT type FROM comptes_tresorerie WHERE id=%s", (cid,))
        c = cur.fetchone()
        if not c or c["type"] != "BANQUE":
            raise HTTPException(400, "Import d'un relevé sur un compte bancaire")
        dup = 0
        for d, lib, amt in lignes:
            cur.execute("""SELECT 1 FROM releve_bancaire_lignes WHERE compte_id=%s AND date_operation=%s
                           AND montant=%s AND COALESCE(libelle,'')=%s""", (cid, d, amt, lib))
            if cur.fetchone():
                dup += 1
                continue
            cur.execute("""INSERT INTO releve_bancaire_lignes (compte_id, date_operation, libelle, montant, import_lot)
                           VALUES (%s,%s,%s,%s,%s)""", (cid, d, lib, amt, lot))
        matched = _auto_match(cur, cid)
    _audit(db, user, request, "RELEVE_IMPORT", cid, lot, f"{len(lignes) - dup} ligne(s) importée(s), {matched} rapprochée(s)")
    return {"importees": len(lignes) - dup, "doublons": dup, "rapprochees": matched, **rapprochement_etat(cid, db)}


@router.get("/comptes/{cid}/rapprochement", dependencies=[Depends(require_roles_decorator(FIN))])
def rapprochement_etat(cid: int, db=Depends(get_db)):
    """Statement lines without a movement, and movements not found on the statement."""
    c = q(db, "SELECT date_ouverture FROM comptes_tresorerie WHERE id=%s", (cid,), fetch_one=True)
    if not c:
        raise HTTPException(404, "Compte introuvable")
    lignes = serialize(_rows(q(db, "SELECT * FROM releve_bancaire_lignes WHERE compte_id=%s AND mouvement_id IS NULL ORDER BY date_operation", (cid,))))
    mvts = serialize(_rows(q(db, f"""SELECT * FROM mouvements_tresorerie m WHERE compte_id=%s AND NOT rapproche
                                    AND {_EFF_DATE} >= %s ORDER BY date_mvt, id""", (cid, c["date_ouverture"]))))
    last = q(db, "SELECT MAX(date_operation) AS d FROM releve_bancaire_lignes WHERE compte_id=%s", (cid,), fetch_one=True)
    return {"lignes_non_rapprochees": lignes, "mouvements_non_rapproches": mvts,
            "dernier_releve": str(last["d"]) if last and last["d"] else None}


class Match(BaseModel):
    ligne_id: int
    mouvement_id: int


@router.post("/rapprochement/match", dependencies=[Depends(require_roles_decorator(FIN))])
def match_manuel(data: Match, db=Depends(get_db)):
    with tx(db) as cur:
        cur.execute("SELECT * FROM releve_bancaire_lignes WHERE id=%s FOR UPDATE", (data.ligne_id,))
        l = cur.fetchone()
        cur.execute("SELECT * FROM mouvements_tresorerie WHERE id=%s FOR UPDATE", (data.mouvement_id,))
        m = cur.fetchone()
        if not l or not m or l["compte_id"] != m["compte_id"]:
            raise HTTPException(400, "Ligne et mouvement de comptes différents")
        if l["mouvement_id"] or m["rapproche"]:
            raise HTTPException(409, "Déjà rapproché")
        if (D(l["montant"]) > 0) != (m["sens"] == "ENTREE") or abs(abs(D(l["montant"])) - D(m["montant"])) > EPS:
            raise HTTPException(409, "Montant ou sens différent: créez un mouvement pour l'écart (frais, agios…)")
        cur.execute("UPDATE releve_bancaire_lignes SET mouvement_id=%s WHERE id=%s", (m["id"], l["id"]))
        cur.execute("UPDATE mouvements_tresorerie SET rapproche=TRUE, date_rapprochement=%s WHERE id=%s", (l["date_operation"], m["id"]))
    return {"ok": True}


class CreerDepuisLigne(BaseModel):
    categorie: str = "FRAIS_BANCAIRES"
    libelle: Optional[str] = None


@router.post("/releve-lignes/{lid}/creer-mouvement", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF))])
@atomic
def creer_depuis_ligne(lid: int, data: CreerDepuisLigne, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """A statement line with no document behind it (bank charges, agios…): post it and match it."""
    l = q(db, "SELECT * FROM releve_bancaire_lignes WHERE id=%s", (lid,), fetch_one=True)
    if not l or l["mouvement_id"]:
        raise HTTPException(409, "Ligne introuvable ou déjà rapprochée")
    r = create_mouvement(MouvementIn(compte_id=l["compte_id"], date_mvt=l["date_operation"],
                                     sens="ENTREE" if D(l["montant"]) > 0 else "SORTIE", montant=float(abs(D(l["montant"]))),
                                     categorie=data.categorie, libelle=data.libelle or l["libelle"] or data.categorie),
                         request, user, db)
    match_manuel(Match(ligne_id=lid, mouvement_id=r["id"]), db)
    return r


# Words of a company name that say nothing about who paid.
_MOTS_VIDES = {"ste", "societe", "sarl", "suarl", "sa", "ets", "groupe", "tunisie", "company", "international", "the", "les", "des", "generale"}


@router.get("/releve-lignes/{lid}/pistes", dependencies=[Depends(require_roles_decorator(FIN))])
def pistes_ligne(lid: int, db=Depends(get_db)):
    """Who may have sent this credit: the customers whose invoice number or name is in the bank's label, or who owe
    exactly this amount. Only a proposal, best first. ``en_attente``: a cheque or bill of the same amount already
    recorded and waiting; the credit is then probably that one, to confirm and not to record again."""
    from routes.clients import _norm_name
    l = q(db, "SELECT * FROM releve_bancaire_lignes WHERE id=%s", (lid,), fetch_one=True)
    if not l:
        raise HTTPException(404, "Ligne introuvable")
    montant = D(l["montant"])
    if montant <= 0:
        return {"clients": [], "en_attente": []}
    words = set(_norm_name(l["libelle"]).split())
    # letters and digits only, with a border kept at the end so that FAC-2026-12 is not found in FAC-2026-123
    label = " " + re.sub(r"[^A-Z0-9]+", " ", (l["libelle"] or "").upper()) + " "
    par_client = {}
    for f in _rows(q(db, """SELECT f.id, f.numero, f.client_id, c.nom, f.montant_ttc - f.montant_paye AS reste
                            FROM factures f JOIN clients c ON c.id = f.client_id
                            WHERE f.statut NOT IN ('ANNULEE','BROUILLON') AND f.montant_ttc - f.montant_paye > 0.0005""")):
        c = par_client.setdefault(f["client_id"], {"client_id": f["client_id"], "nom": f["nom"], "du": Decimal(0), "factures": [], "exactes": []})
        c["du"] += D(f["reste"])
        parts = [x for x in re.split(r"[^A-Z0-9]+", (f["numero"] or "").upper()) if x]
        if len(parts) > 1 and re.search(r"(?<![A-Z0-9])" + r" ?".join(map(re.escape, parts)) + r"(?![A-Z0-9])", label):
            c["factures"].append(f["id"])
        if abs(D(f["reste"]) - montant) <= EPS:
            c["exactes"].append(f["id"])
    out = []
    for c in par_client.values():
        name = [w for w in _norm_name(c["nom"]).split() if len(w) > 2 and w not in _MOTS_VIDES]
        hit = sum(1 for w in name if w in words)
        nom = bool(name) and hit == len(name)
        partiel = not nom and any(w in words and len(w) > 4 for w in name)
        total = abs(c["du"] - montant) <= EPS
        score = (8 if c["factures"] else 0) + (5 if nom else 2 if partiel else 0) + (3 if c["exactes"] else 2 if total else 0)
        if score:
            out.append({"client_id": c["client_id"], "nom": c["nom"], "score": score, "factures": c["factures"] or c["exactes"][:1],
                        "motif": "NUMERO" if c["factures"] else "NOM" if nom or partiel else "MONTANT"})
    out.sort(key=lambda x: (-x["score"], x["nom"] or ""))
    attente = _rows(q(db, """SELECT e.numero, e.methode, e.reference, c.nom AS client FROM encaissements e LEFT JOIN clients c ON c.id = e.client_id
                             WHERE e.statut='EN_ATTENTE' AND NOT COALESCE(e.rapproche, FALSE) AND ABS(e.montant - %s) < 0.0005
                             ORDER BY e.id LIMIT 5""", (montant,)))
    return {"clients": out[:5], "en_attente": serialize(attente)}


class EncaisserLigne(BaseModel):
    client_id: int
    affectations: List[dict] = []        # as POST /api/encaissements; what is left is an advance
    reference: Optional[str] = None


@router.post("/releve-lignes/{lid}/encaisser", status_code=201, dependencies=[Depends(require_roles_decorator(FIN))])
@atomic
def encaisser_ligne(lid: int, data: EncaisserLigne, user=Depends(get_current_user), db=Depends(get_db)):
    """A credit on the statement that is a customer's transfer: record the payment (same rules as Encaissements),
    on this account and at the bank's date, and match it with the line."""
    from routes.encaissements import create_encaissement
    l = q(db, "SELECT * FROM releve_bancaire_lignes WHERE id=%s FOR UPDATE", (lid,), fetch_one=True)
    if not l or l["mouvement_id"]:
        raise HTTPException(409, "Ligne introuvable ou déjà rapprochée")
    if D(l["montant"]) <= 0:
        raise HTTPException(400, "Un paiement client est une entrée d'argent : cette ligne est un débit")
    if not q(db, "SELECT 1 FROM clients WHERE id=%s", (data.client_id,), fetch_one=True):
        raise HTTPException(404, "Client introuvable")
    r = create_encaissement({"methode": "VIREMENT", "montant": float(l["montant"]), "client_id": data.client_id,
                             "date_paiement": str(l["date_operation"])[:10], "compte_id": l["compte_id"],
                             "reference": (data.reference or "").strip() or None, "affectations": data.affectations,
                             "notes": f"Relevé bancaire : {l['libelle'] or ''}".strip()}, user, db)
    sync_ledger(db)
    m = q(db, "SELECT id FROM mouvements_tresorerie WHERE source_type='ENC' AND source_id=%s AND nature='ORIG'", (r["id"],), fetch_one=True)
    if not m:
        raise HTTPException(500, "Mouvement du paiement introuvable")
    match_manuel(Match(ligne_id=lid, mouvement_id=m["id"]), db)
    return {"id": r["id"], "numero": r["numero"], "montant_affecte": r["montant_affecte"], "montant_avance": r["montant_avance"]}


# ════════════════════════════════════════════════════════════════
#  Échéancier: what comes in and goes out, projected balance
# ════════════════════════════════════════════════════════════════

@router.get("/echeancier", dependencies=[Depends(require_roles_decorator(FIN))])
def echeancier(jours: int = 60, db=Depends(get_db)):
    """Expected inflows (customer invoices left to pay, customer cheques/traites not cashed)
    and outflows (supplier invoices left to pay, our cheques/traites not debited, supplier
    traites), per week, with the projected balance of all accounts."""
    sync_ledger(db)
    limite = date.today() + timedelta(days=max(0, jours))
    today = date.today()
    entrees = _rows(q(db, """
        SELECT 'FACTURE_CLIENT' AS type, f.numero AS ref, COALESCE(c.nom, f.client_nom) AS tiers,
               COALESCE(f.date_echeance, f.date_facture) AS echeance,
               GREATEST(f.montant_ttc - f.montant_paye
                 - COALESCE((SELECT SUM(a.montant_affecte) FROM encaissement_affectations a JOIN encaissements e ON e.id = a.encaissement_id
                             WHERE a.facture_id = f.id AND e.statut = 'EN_ATTENTE' AND NOT e.rapproche), 0), 0) AS montant
        FROM factures f LEFT JOIN clients c ON c.id = f.client_id
        WHERE f.statut NOT IN ('ANNULEE','BROUILLON','PAYEE') AND f.montant_ttc - f.montant_paye > 0.0005
          AND COALESCE(f.date_echeance, f.date_facture) <= %(lim)s
        UNION ALL
        SELECT 'CHEQUE_CLIENT', x.numero, c.nom, COALESCE(x.date_echeance, x.date_recu), x.montant
        FROM cheques x LEFT JOIN clients c ON c.id = x.client_id
        WHERE x.statut IN ('RECU','A_SOUMETTRE','SOUMIS') AND COALESCE(x.date_echeance, x.date_recu) <= %(lim)s
        UNION ALL
        SELECT 'TRAITE_CLIENT', x.numero, c.nom, COALESCE(x.date_echeance, x.date_recu), x.montant
        FROM lettres_change x LEFT JOIN clients c ON c.id = x.client_id
        WHERE x.statut IN ('RECU','A_SOUMETTRE','SOUMIS') AND COALESCE(x.destination_type,'BANK') <> 'SUPPLIER'
          AND x.fa_id IS NULL AND x.client_id IS NOT NULL AND COALESCE(x.date_echeance, x.date_recu) <= %(lim)s
        UNION ALL
        -- transfers / cash planned in a payment plan and not received yet (their share of the invoice is taken off
        -- above). One an older version already posted to the ledger is in the balance: not counted twice.
        SELECT 'ECHEANCE_CLIENT', e.numero, c.nom, COALESCE(e.date_echeance, e.date_paiement), e.montant
        FROM encaissements e LEFT JOIN clients c ON c.id = e.client_id
        WHERE e.methode IN ('VIREMENT','ESPECES') AND e.statut = 'EN_ATTENTE' AND NOT COALESCE(e.rapproche, FALSE)
          AND COALESCE(e.date_echeance, e.date_paiement) <= %(lim)s
          AND NOT EXISTS (SELECT 1 FROM mouvements_tresorerie m WHERE m.source_type='ENC' AND m.source_id=e.id AND m.nature='ORIG')
    """, {"lim": limite}))
    sorties = _rows(q(db, """
        SELECT 'FACTURE_FOURNISSEUR' AS type, fa.numero AS ref, COALESCE(f.nom, fa.fournisseur) AS tiers,
               COALESCE(fa.date_echeance, fa.date_facture + COALESCE(f.delai_paiement_jours, 30)) AS echeance,
               fa.montant_ttc - fa.montant_paye AS montant
        FROM factures_achat fa LEFT JOIN fournisseurs f ON f.id = fa.fournisseur_id
        WHERE COALESCE(fa.statut,'') NOT IN ('ANNULEE','ANNULE','PAYEE') AND fa.montant_ttc - fa.montant_paye > 0.0005
          AND NOT EXISTS (SELECT 1 FROM lettres_change l WHERE l.fa_id = fa.id AND l.statut NOT IN ('REFUSE','ANNULE'))
          AND COALESCE(fa.date_echeance, fa.date_facture + COALESCE(f.delai_paiement_jours, 30)) <= %(lim)s
        UNION ALL
        SELECT 'EFFET_EMIS', l.reference, f.nom, COALESCE(l.date_echeance, p.date_paiement), l.montant
        FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
        LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
        WHERE l.methode IN ('CHEQUE','TRAITE') AND l.statut = 'EMIS' AND p.statut = 'VALIDE'
          AND COALESCE(l.date_echeance, p.date_paiement) <= %(lim)s
        UNION ALL
        SELECT 'TRAITE_FOURNISSEUR', x.numero, COALESCE(f.nom, x.destination_name), COALESCE(x.date_echeance, x.date_recu), x.montant
        FROM lettres_change x LEFT JOIN fournisseurs f ON f.id = x.fournisseur_id
        WHERE (x.destination_type = 'SUPPLIER' OR x.fa_id IS NOT NULL) AND x.statut NOT IN ('ENCAISSE','PAYEE','REFUSE','ANNULE')
          AND COALESCE(x.date_echeance, x.date_recu) <= %(lim)s
        UNION ALL
        SELECT 'CHARGE', c.numero, COALESCE(c.fournisseur_nom, c.libelle), COALESCE(c.date_echeance, c.date_charge), c.montant_ttc
        FROM charges c WHERE c.statut IN ('APPROUVEE','A_APPROUVER') AND COALESCE(c.date_echeance, c.date_charge) <= %(lim)s
        UNION ALL
        SELECT 'SALAIRES', 'Paie ' || s.periode, COUNT(*)::text || ' salarié(s)',
               (TO_DATE(s.periode || '-01', 'YYYY-MM-DD') + INTERVAL '1 month - 1 day')::date, SUM(s.net_a_payer)
        FROM salaires s WHERE s.statut IN ('BROUILLON','VALIDE')
          AND (TO_DATE(s.periode || '-01', 'YYYY-MM-DD') + INTERVAL '1 month - 1 day')::date <= %(lim)s
        GROUP BY s.periode
    """, {"lim": limite}))
    solde = sum((D(r["solde"]) for r in soldes(db) if r["actif"]), Decimal(0))

    def bucket(d):
        return "EN_RETARD" if d < today else (d - timedelta(days=d.weekday())).isoformat()
    weeks = {}
    for kind, rows in (("entrees", entrees), ("sorties", sorties)):
        for r in rows:
            if D(r["montant"]) <= EPS:
                continue
            w = weeks.setdefault(bucket(r["echeance"]), {"entrees": Decimal(0), "sorties": Decimal(0)})
            w[kind] += D(r["montant"])
    out, cumul = [], solde
    for k in sorted(weeks, key=lambda x: (x != "EN_RETARD", x)):
        w = weeks[k]
        cumul += w["entrees"] - w["sorties"]
        out.append({"semaine": k, "entrees": float(r3(w["entrees"])), "sorties": float(r3(w["sorties"])),
                    "solde_projete": float(r3(cumul))})
    clean = lambda rows: [dict(serialize(r), montant=float(r["montant"])) for r in rows if D(r["montant"]) > EPS]
    return {"solde_actuel": float(r3(solde)), "semaines": out,
            "entrees": sorted(clean(entrees), key=lambda r: r["echeance"]),
            "sorties": sorted(clean(sorties), key=lambda r: r["echeance"]),
            "total_entrees": float(r3(sum((D(r["montant"]) for r in entrees if D(r["montant"]) > EPS), Decimal(0)))),
            "total_sorties": float(r3(sum((D(r["montant"]) for r in sorties if D(r["montant"]) > EPS), Decimal(0))))}
