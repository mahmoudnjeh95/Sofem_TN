"""SOFEM MES v10.0 — Settings"""

from fastapi import APIRouter, Depends
from typing import Optional, Dict, Any
from pydantic import BaseModel
from database import get_db, q, exe, serialize, atomic
from auth import require_any_role, require_admin

router = APIRouter(prefix="/api/settings", tags=["settings"])


class SettingUpdate(BaseModel):
    valeur: Optional[str] = None


class SettingsBulkUpdate(BaseModel):
    settings: Dict[str, Any]


def get_all_settings(db) -> dict:
    """Returns all settings as a flat key→value dict."""
    rows = q(db, "SELECT cle, valeur, type FROM settings")
    result = {}
    for r in rows:
        v = r["valeur"]
        if r["type"] == "boolean":
            v = v in ("true", "1", "yes")
        elif r["type"] == "number":
            try: v = float(v) if "." in str(v) else int(v)
            except: v = 0
        result[r["cle"]] = v
    return result


def _seed_defaults(db):
    """Ensure new settings exist (idempotent)."""
    defaults = [
        # Produits
        ("produit_code_mode",      "AUTO",        "select", "Produits",       "Codification produit: AUTO (SOFEM-XXX) ou MANUAL"),
        # Accès
        ("da_approval_threshold",  "0",           "number", "Acces",          "Seuil approbation DA — legacy key"),
        ("da_auto_approve_seuil",  "0",           "number", "Acces",          "Auto-approuver DA sous X TND (0=désactivé)"),
        # Numérotation
        ("bc_numero_format",       "BC-{YYYY}-{NNN}", "text", "Numerotation", "Format numéro BC"),
        ("fa_numero_format",       "FA-{YYYY}-{NNN}", "text", "Numerotation", "Format numéro Facture"),
        ("bl_numero_format",       "BL-{YYYY}-{NNN}", "text", "Numerotation", "Format numéro BL"),
        ("of_numero_format",       "OF-{YYYY}-{NNN}", "text", "Numerotation", "Format numéro OF"),
        ("da_numero_format",       "DA-{YYYY}-{NNN}", "text", "Numerotation", "Format numéro DA"),
        # Planification usine
        ("usine_heure_debut",      "08:00",       "text",   "Planification",  "Heure début usine"),
        ("usine_heure_fin",        "17:00",       "text",   "Planification",  "Heure fin usine"),
        ("usine_nb_shifts",        "1",           "number", "Planification",  "Nombre de shifts par jour"),
        ("usine_duree_pause_min",  "60",          "number", "Planification",  "Durée pauses totales (minutes/jour)"),
        ("capacite_journaliere_h", "8",           "number", "Planification",  "Capacité journalière (heures)"),
        ("usine_jours_travail",    "1,2,3,4,5",   "text",   "Planification",  "Jours ouvrés (1=Lun … 7=Dim)"),
        # Finance (clients, fournisseurs, trésorerie) — taux à confirmer avec le comptable
        ("retenue_source_taux",    "1",           "number", "Finance",        "Retenue à la source faite par nos clients (%)"),
        ("retenue_source_seuil",   "1000",        "number", "Finance",        "Seuil de la retenue client: facture TTC hors timbre ≥ (TND)"),
        ("retenue_fournisseur_taux", "1",         "number", "Finance",        "Retenue à la source sur nos paiements fournisseurs (%) — défaut si non défini sur le fournisseur"),
        ("plafond_especes_fournisseur", "5000",   "number", "Finance",        "Paiement fournisseur en espèces: confirmation à partir de (TND)"),
        ("delai_paiement_fournisseur_jours", "30", "number", "Finance",       "Délai de paiement fournisseur par défaut (jours)"),
        ("seuil_approbation_charge", "500",       "number", "Finance",        "Charges: approbation d'un responsable au-dessus de (TND TTC)"),
        # Paie — taux à confirmer avec le comptable (l'IRPP est saisi sur chaque fiche)
        ("taux_cnss_salarie",      "9.18",        "number", "Paie",           "Cotisation CNSS salarié (% du brut)"),
        ("taux_cnss_patronal",     "16.57",       "number", "Paie",           "Cotisation CNSS patronale (% du brut)"),
    ]
    for cle, valeur, typ, groupe, description in defaults:
        exe(db, """
            INSERT INTO settings (cle, valeur, type, groupe, description)
            VALUES (%s,%s,%s,%s,%s)
            ON CONFLICT (cle) DO NOTHING
        """, (cle, valeur, typ, groupe, description))


@router.get("", dependencies=[Depends(require_any_role)])
def list_settings(db=Depends(get_db)):
    """Get all settings grouped."""
    _seed_defaults(db)
    rows = q(db, "SELECT * FROM settings ORDER BY groupe, id")
    rows = serialize(rows)
    
    # Normalize rows to always be a list of dicts
    if rows is None:
        rows = []
    elif isinstance(rows, dict):
        rows = [rows]
    elif isinstance(rows, list):
        rows = [r for r in rows if isinstance(r, dict)]
    else:
        rows = []
    
    grouped = {}
    for r in rows:
        if not isinstance(r, dict):
            continue
        g = r.get("groupe", "Général")
        if g not in grouped: grouped[g] = []
        # Parse value
        v = r.get("valeur", "")
        if r.get("type") == "boolean": v = v in ("true","1","yes")
        elif r.get("type") == "number":
            try: v = float(v) if "." in str(v) else int(v)
            except: v = 0
        r["valeur_parsed"] = v
        grouped[g].append(r)
    return grouped


@router.get("/flat", dependencies=[Depends(require_any_role)])
def get_flat_settings(db=Depends(get_db)):
    """Flat key→value dict — used by PDFs and frontend."""
    return get_all_settings(db)


@router.put("/bulk", dependencies=[Depends(require_admin)])
@atomic
def update_settings_bulk(data: SettingsBulkUpdate, db=Depends(get_db)):
    """Update multiple settings at once."""
    for cle, valeur in data.settings.items():
        str_val = str(valeur).lower() if isinstance(valeur, bool) else str(valeur)
        exe(db, """
            INSERT INTO settings (cle, valeur)
            VALUES (%s, %s)
            ON CONFLICT (cle) DO UPDATE SET valeur = %s, updated_at = CURRENT_TIMESTAMP
        """, (cle, str_val, str_val))
    return {"message": f"{len(data.settings)} paramètre(s) mis à jour"}


@router.get("/info", dependencies=[Depends(require_admin)])
def system_info(db=Depends(get_db)):
    """System information: DB size, table counts, last activity."""
    import logging as _log
    _lg = _log.getLogger("sofem-settings")

    size = "N/A"
    try:
        row = q(db, "SELECT pg_size_pretty(pg_database_size(current_database())) AS s", fetch_one=True)
        if row: size = row["s"]
    except Exception as e:
        _lg.warning(f"DB size query: {e}")

    counts: Dict[str, Any] = {}
    for tbl, key in [("users","users"), ("ordres_fabrication","ofs"), ("bons_commande","bcs"),
                     ("materiaux","materiaux"), ("audit_log","logs")]:
        try:
            row = q(db, f"SELECT COUNT(*) AS c FROM {tbl}", fetch_one=True)
            counts[key] = int(row["c"]) if row else 0
        except Exception:
            _lg.error(f"system_info: count on {tbl} failed", exc_info=True)
            counts[key] = 0

    last_activity = None
    try:
        row = q(db, "SELECT timestamp_utc AS created_at FROM audit_log ORDER BY timestamp_utc DESC LIMIT 1", fetch_one=True)
        if row: last_activity = str(row["created_at"])
    except Exception:
        _lg.error("system_info: last activity query failed", exc_info=True)

    return {"version": "6.0.0", "db_size": size, "counts": counts, "last_activity": last_activity}


@router.put("/{cle}", dependencies=[Depends(require_admin)])
def update_setting(cle: str, data: SettingUpdate, db=Depends(get_db)):
    exe(db, """
        INSERT INTO settings (cle, valeur)
        VALUES (%s, %s)
        ON CONFLICT (cle) DO UPDATE SET valeur = %s, updated_at = CURRENT_TIMESTAMP
    """, (cle, data.valeur, data.valeur))
    return {"message": "Paramètre mis à jour"}
