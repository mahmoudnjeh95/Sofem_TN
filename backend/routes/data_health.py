"""
SOFEM — Data health (read-only).

GET /api/admin/data-health lists data-quality problems an administrator should look at:
  • duplicate customers / suppliers (same tax id, or same name once accents, case and
    punctuation are ignored);
  • customers / suppliers without a matricule fiscal (needed on e-invoices and the TEJ);
  • incomplete records (issued invoices without a customer or without lines);
  • issued invoices that never got their definitive number (still PROV-…);
  • payments whose status disagrees with the cheque / bill recorded in Trésorerie.

Nothing is changed. Each check is independent: a check that cannot run (older schema) is
reported in `erreurs` and does not hide the others. Every list is capped (LIMIT) with the true
total in `total`.
"""
import logging
import re
import unicodedata
from collections import defaultdict

from fastapi import APIRouter, Depends

from auth import require_roles_decorator
from database import get_db, q

logger = logging.getLogger("sofem-data-health")
router = APIRouter(prefix="/api/admin", tags=["admin"])
LIMIT = 50


def norm_name(v) -> str:
    """'  Société  S.A.R.L. Étoile ' -> 'societe s a r l etoile' (accents, case, punctuation ignored)."""
    t = "".join(ch for ch in unicodedata.normalize("NFKD", str(v or "")) if not unicodedata.combining(ch))
    return " ".join(re.sub(r"[\W_]+", " ", t.casefold()).split())


def norm_mf(v) -> str:
    """Tax id compared without spaces, slashes or case: '1234567/A/M/000' == '1234567 a m 000'."""
    return re.sub(r"[\W_]+", "", str(v or "")).upper()


def find_duplicates(rows):
    """Group rows ({id, nom, matricule_fiscal}) sharing a tax id or a normalised name.

    Returns [{motif, cle, ids, noms}] — one group per shared key, only groups of 2+.
    """
    by_mf, by_name = defaultdict(list), defaultdict(list)
    for r in rows:
        mf, nm = norm_mf(r.get("matricule_fiscal")), norm_name(r.get("nom"))
        if mf:
            by_mf[mf].append(r)
        if nm:
            by_name[nm].append(r)
    out = []
    for motif, groups in (("MATRICULE", by_mf), ("NOM", by_name)):
        for key, g in sorted(groups.items()):
            if len(g) > 1:
                out.append({"motif": motif, "cle": key, "ids": [x["id"] for x in g], "noms": [x.get("nom") for x in g]})
    return out


def _safe(db, erreurs, nom, fn, default):
    try:
        return fn()
    except Exception as e:  # a check on an older schema must not break the page
        logger.warning("data-health check %s failed: %s", nom, e)
        try:
            db.rollback()
        except Exception:
            pass
        erreurs.append(nom)
        return default


def _count_rows(db, count_sql, list_sql):
    total = int((q(db, count_sql, fetch_one=True) or {}).get("n") or 0)
    rows = [dict(r) for r in q(db, f"{list_sql} LIMIT {LIMIT}")] if total else []
    return {"total": total, "lignes": rows}


# A payment and its cheque / bill, when they say different things. Same correspondence as
# tresorerie._sync_encaissement_status, except that a payment confirmed from the payments page
# (RECU, or reconciled) may have a cheque not deposited yet: that is not an anomaly.
PAIEMENTS_INCOHERENTS = """
    FROM encaissements e
    JOIN (SELECT encaissement_id, numero, statut FROM cheques WHERE encaissement_id IS NOT NULL
          UNION ALL SELECT encaissement_id, numero, statut FROM lettres_change WHERE encaissement_id IS NOT NULL) x
      ON x.encaissement_id = e.id
    LEFT JOIN clients c ON c.id = e.client_id
    WHERE NOT (CASE
        WHEN x.statut IN ('REFUSE','ANNULE','ENCAISSE') THEN e.statut = x.statut
        WHEN x.statut IN ('RECU','SOUMIS') THEN e.statut = 'RECU'
        ELSE e.statut IN ('EN_ATTENTE','RECU') END)"""


@router.get("/data-health", dependencies=[Depends(require_roles_decorator(["ADMIN"]))])
def data_health(db=Depends(get_db)):
    erreurs: list = []
    report = {}
    for kind, table in (("clients", "clients"), ("fournisseurs", "fournisseurs")):
        rows = _safe(db, erreurs, f"{kind}_doublons",
                     lambda t=table: [dict(r) for r in q(db, f"SELECT id, nom, matricule_fiscal FROM {t} WHERE COALESCE(actif, TRUE)")], [])
        dups = find_duplicates(rows)
        report[f"{kind}_doublons"] = {"total": len(dups), "groupes": dups[:LIMIT]}
        report[f"{kind}_sans_mf"] = _safe(
            db, erreurs, f"{kind}_sans_mf",
            lambda t=table: _count_rows(
                db,
                f"SELECT COUNT(*) AS n FROM {t} WHERE COALESCE(actif, TRUE) AND COALESCE(TRIM(matricule_fiscal), '') = ''",
                f"SELECT id, nom FROM {t} WHERE COALESCE(actif, TRUE) AND COALESCE(TRIM(matricule_fiscal), '') = '' ORDER BY nom"),
            {"total": 0, "lignes": []})
    issued = "statut NOT IN ('BROUILLON','ANNULEE')"
    report["factures_sans_client"] = _safe(
        db, erreurs, "factures_sans_client",
        lambda: _count_rows(
            db, f"SELECT COUNT(*) AS n FROM factures WHERE {issued} AND client_id IS NULL",
            f"SELECT id, numero, client_nom, date_facture FROM factures WHERE {issued} AND client_id IS NULL ORDER BY date_facture DESC"),
        {"total": 0, "lignes": []})
    no_lines = f"{issued} AND COALESCE(source,'OF') <> 'OUVERTURE' AND NOT EXISTS (SELECT 1 FROM facture_lignes fl WHERE fl.facture_id = factures.id)"
    report["factures_sans_lignes"] = _safe(
        db, erreurs, "factures_sans_lignes",
        lambda: _count_rows(
            db, f"SELECT COUNT(*) AS n FROM factures WHERE {no_lines}",
            f"SELECT id, numero, client_nom, date_facture FROM factures WHERE {no_lines} ORDER BY date_facture DESC"),
        {"total": 0, "lignes": []})
    prov = f"{issued} AND numero LIKE 'PROV-%'"
    report["factures_numero_provisoire"] = _safe(
        db, erreurs, "factures_numero_provisoire",
        lambda: _count_rows(
            db, f"SELECT COUNT(*) AS n FROM factures WHERE {prov}",
            f"SELECT id, numero, client_nom, date_facture, statut FROM factures WHERE {prov} ORDER BY date_facture DESC, id DESC"),
        {"total": 0, "lignes": []})
    report["paiements_statut_incoherent"] = _safe(
        db, erreurs, "paiements_statut_incoherent",
        lambda: _count_rows(db, f"SELECT COUNT(*) AS n {PAIEMENTS_INCOHERENTS}",
                            "SELECT e.id, e.numero, c.nom AS client_nom, e.methode, e.montant, e.date_paiement, e.statut, "
                            f"x.numero AS effet_numero, x.statut AS effet_statut {PAIEMENTS_INCOHERENTS} ORDER BY e.date_paiement DESC, e.id DESC"),
        {"total": 0, "lignes": []})
    report["resume"] = {
        "problemes": sum(v["total"] for k, v in report.items() if isinstance(v, dict) and "total" in v),
        "erreurs": erreurs,
    }
    report["erreurs"] = erreurs
    return report
