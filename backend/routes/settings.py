"""SOFEM MES v10.0 — Settings"""

import re

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from typing import Optional, Dict, Any
from pydantic import BaseModel
from database import get_db, q, exe, serialize, atomic, log_activity
from auth import require_any_role, require_admin

router = APIRouter(prefix="/api/settings", tags=["settings"])


class SettingUpdate(BaseModel):
    valeur: Optional[str] = None


class SettingsBulkUpdate(BaseModel):
    settings: Dict[str, Any]


_KEY_RE = re.compile(r"^[A-Za-z0-9_.\-]{1,100}$")
_MAX_BULK_KEYS = 200
_MAX_VALUE_LEN = 5000
_SECRET_RE = re.compile(r"pass|secret|token|key|pwd", re.I)


_PCT_KEYS_RE = re.compile(r"(^taux_|_taux$|_rate$|_pourcentage$|_pct$)")


def _validate_setting(db, cle: str, valeur) -> str:
    """Normalise and check one value before it is stored: the company tax id must have the
    official shape (it is printed on every document and sent in TEIF), and numeric settings
    must be numbers (a rate is between 0 and 100). Raises 400 with a readable message."""
    v = str(valeur).lower() if isinstance(valeur, bool) else str(valeur if valeur is not None else "")
    if cle == "societe_mf":
        from fiscal import clean_matricule
        return clean_matricule(v, None, what="de la société") or ""
    if moved_key(cle):
        cur = _moved_values(db).get(cle)
        same = str(cur).strip().lower() == v.strip().lower()
        try:
            same = same or float(v.strip().replace(",", ".")) == float(cur)
        except (TypeError, ValueError):
            pass
        if cur is not None and same:
            return v   # unchanged (a full export re-imported): nothing to refuse
        from payroll.catalogue import BY_KEY
        label = BY_KEY[moved_key(cle)].libelle
        raise HTTPException(400, f"« {label} » a été déplacé vers Finance › Paramètres financiers : saisissez-y la "
                                 "nouvelle valeur avec sa date d'effet (l'historique est conservé)")
    row = q(db, "SELECT type, label, description FROM settings WHERE cle=%s", (cle,), fetch_one=True)
    if not row:
        _seed_defaults(db)   # a known setting never saved yet: its type and label come from the defaults
        row = q(db, "SELECT type, label, description FROM settings WHERE cle=%s", (cle,), fetch_one=True)
    numeric = (row or {}).get("type") == "number" or bool(_PCT_KEYS_RE.search(cle))
    name = (row or {}).get("label") or (row or {}).get("description") or cle   # what the user sees, not the raw key
    if numeric and v.strip() != "":
        try:
            n = float(v.strip().replace(",", "."))
        except ValueError:
            raise HTTPException(400, f"« {name} » : un nombre est attendu (reçu « {v[:30]} »)")
        if n != n or n in (float("inf"), float("-inf")) or n < 0:
            raise HTTPException(400, f"« {name} » : un nombre positif est attendu")
        if re.search(r"(^taux_|_taux$|_rate$|_pourcentage$)", cle) and n > 100:
            raise HTTPException(400, f"« {name} » : un pourcentage entre 0 et 100 est attendu")
        return v.strip().replace(",", ".")
    return v


def _mask(key, value):
    """Never write secrets (SMTP password, API keys...) into the audit trail."""
    return "***" if value not in (None, "") and _SECRET_RE.search(key) else value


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
    result.update(_moved_values(db))
    return result


# ── Settings moved to Finance › Paramètres financiers (spec P0.8 rule 7, Appendix C.10) ──
# The old keys stay readable (same name, same type) with the value in force today; they are no
# longer written from the settings page (a new value is entered there with its effective date).
def _moved_values(db) -> dict:
    try:
        from datetime import date as _date
        from payroll.catalogue import ALIASES, BY_KEY, NUMERIC
        from payroll.params import ParamStore
        st = ParamStore.load(db)
    except Exception:
        return {}
    today = _date.today()
    out = {}
    for old, cle in ALIASES.items():
        raw = st.raw(cle, today)
        if raw is None:
            continue
        t = BY_KEY[cle].type
        if t in NUMERIC:
            try:
                f = float(str(raw).replace(",", "."))
                out[old] = int(f) if f == int(f) and "." not in str(raw) else f
            except ValueError:
                out[old] = 0
        elif t == "BOOLEEN":
            out[old] = str(raw).strip().lower() in ("true", "1", "yes", "oui")
        else:
            out[old] = raw
    return out


def moved_key(cle: str):
    from payroll.catalogue import ALIASES
    return ALIASES.get(cle)


def company_ids(cfg: dict) -> str:
    """Tax number (MF) for PDF footers, followed by the trade register number (RC) when set."""
    mf = str(cfg.get("societe_mf") or "000000000/A/M/000").strip()
    rc = str(cfg.get("societe_rc") or "").strip()
    return f"{mf} · RC: {rc}" if rc else mf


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
        # Automatismes de production (lus par routes/of/workflow_rules.py)
        ("bl_auto_creation",       "true",        "boolean", "workflow",      "Créer le BL automatiquement à la création de l'OF"),
        ("stock_deduction_auto",   "true",        "boolean", "workflow",      "Déduire le stock au démarrage de la production"),
        ("stock_negatif_autorise", "true",        "boolean", "workflow",      "Autoriser le stock négatif (la production n'est jamais bloquée par le stock)"),
        ("cq_avant_completed",     "false",       "boolean", "workflow",      "Exiger un contrôle qualité conforme avant de terminer un OF"),
        ("cq_auto_creation",       "false",       "boolean", "workflow",      "Créer un contrôle qualité à la fin de l'OF"),
        ("stock_alerte_auto",      "true",        "boolean", "Alertes",       "Alertes de stock automatiques"),
        ("retard_alerte_jours",    "3",           "number",  "Alertes",       "Alerte d'échéance d'OF: jours avant l'échéance"),
        ("urgent_auto_jours",      "0",           "number",  "Alertes",       "Passer un OF en URGENT après X jours de retard (0 = jamais)"),
        # Finance (clients, fournisseurs, trésorerie) — taux à confirmer avec le comptable
        ("retenue_source_taux",    "1",           "number", "Finance",        "Retenue à la source faite par nos clients (%)"),
        ("retenue_source_seuil",   "1000",        "number", "Finance",        "Seuil de la retenue client: facture TTC hors timbre ≥ (TND)"),
        ("retenue_fournisseur_taux", "1",         "number", "Finance",        "Retenue à la source sur nos paiements fournisseurs (%) — défaut si non défini sur le fournisseur"),
        ("plafond_especes_fournisseur", "5000",   "number", "Finance",        "Paiement fournisseur en espèces: confirmation à partir de (TND)"),
        ("delai_paiement_fournisseur_jours", "30", "number", "Finance",       "Délai de paiement fournisseur par défaut (jours)"),
        ("seuil_approbation_charge", "500",       "number", "Finance",        "Charges: approbation d'un responsable au-dessus de (TND TTC)"),
        # Paie — taux à confirmer avec le comptable (l'IRPP est saisi sur chaque fiche)
        ("cnss_numero_employeur",  "",            "text",   "Paie",           "Numéro d'affiliation employeur à la CNSS (déclaration trimestrielle)"),
        ("taux_cnss_salarie",      "9.18",        "number", "Paie",           "Cotisation CNSS salarié (% du brut)"),
        ("taux_cnss_patronal",     "16.57",       "number", "Paie",           "Cotisation CNSS patronale (% du brut)"),
        ("taux_accident_travail",  "0.5",         "number", "Paie",           "Accident du travail (% du brut, selon l'activité) — à la charge de l'employeur"),
        ("tfp_taux",               "1",           "number", "Paie",           "TFP: taxe de formation professionnelle (% du brut; 1 % industries manufacturières, 2 % autres)"),
        ("foprolos_taux",          "1",           "number", "Paie",           "FOPROLOS (% du brut)"),
        ("irpp_calcul_auto",       "true",        "boolean", "Paie",          "Calculer l'IRPP et la CSS automatiquement (barème annuel)"),
        ("irpp_frais_pro_taux",    "10",          "number", "Paie",           "IRPP: abattement frais professionnels (%)"),
        ("irpp_frais_pro_plafond", "2000",        "number", "Paie",           "IRPP: plafond annuel de l'abattement frais professionnels (TND)"),
        ("irpp_deduction_chef_famille", "300",    "number", "Paie",           "IRPP: déduction chef de famille (TND/an)"),
        ("irpp_deduction_enfant",  "100",         "number", "Paie",           "IRPP: déduction par enfant à charge, 4 au plus (TND/an)"),
        ("css_taux",               "0.5",         "number", "Paie",           "Contribution sociale de solidarité (% du revenu imposable)"),
        # Fiscalité — déclaration mensuelle
        ("retenue_tva_taux",       "25",          "number", "Finance",        "Retenue à la source TVA faite par les organismes publics (% de la TVA)"),
        ("retenue_fournisseur_seuil", "1000",     "number", "Finance",        "Retenue fournisseur (achats): seulement si la facture TTC ≥ (TND)"),
        ("retenue_honoraires_taux", "10",         "number", "Finance",        "Retenue à la source sur honoraires, commissions, courtages (%)"),
        ("retenue_loyers_taux",    "10",          "number", "Finance",        "Retenue à la source sur loyers (%)"),
        ("retenue_non_resident_taux", "15",       "number", "Finance",        "Retenue à la source sur prestations de non-résidents (%)"),
        ("tcl_taux",               "0.2",         "number", "Finance",        "TCL: taxe sur les établissements (% du chiffre d'affaires local TTC)"),
        # Déclaration TEJ des retenues à la source (fichier XML importé sur la plateforme TEJ)
        ("tej_code_achats",        "",            "text",   "TEJ",            "Code d'opération TEJ (IdTypeOperation) — retenue sur achats"),
        ("tej_code_honoraires",    "",            "text",   "TEJ",            "Code d'opération TEJ — honoraires, commissions, courtages"),
        ("tej_code_loyers",        "",            "text",   "TEJ",            "Code d'opération TEJ — loyers"),
        ("tej_code_non_resident",  "",            "text",   "TEJ",            "Code d'opération TEJ — prestations de non-résidents"),
        ("tej_categorie_declarant", "PM",         "text",   "TEJ",            "Catégorie du déclarant : PM (personne morale) ou PP"),
        ("tej_acte_depot",         "0",           "text",   "TEJ",            "Type de dépôt (ActeDepot) : 0 = déclaration initiale"),
        ("tej_cnpc",               "0",           "text",   "TEJ",            "CNPC (généralement 0)"),
        ("tej_p_charge",           "0",           "text",   "TEJ",            "P_Charge (généralement 0)"),
    ]
    from pdf_branding import SETTINGS as _DOC_SETTINGS
    defaults += [(cle, valeur, "text" if typ == "textarea" else typ, "Documents", description)
                 for cle, valeur, typ, description in _DOC_SETTINGS]
    for cle, valeur, typ, groupe, description in defaults:
        exe(db, """
            INSERT INTO settings (cle, valeur, type, groupe, description)
            VALUES (%s,%s,%s,%s,%s)
            ON CONFLICT (cle) DO NOTHING
        """, (cle, valeur, typ, groupe, description))
    # Rows first written by the settings page have no type ('string'): give the switches
    # their boolean type so get_all_settings() parses them (the text 'false' is truthy).
    exe(db, "UPDATE settings SET type='boolean' WHERE cle = ANY(%s) AND COALESCE(type,'') <> 'boolean'",
        ([cle for cle, _v, typ, _g, _d in defaults if typ == "boolean"],))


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
    
    moved = _moved_values(db)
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
        if moved.get(r.get("cle")) is not None:
            r["readonly"] = True
            r["deplace"] = "parametres_financiers"
            r["valeur"] = str(moved[r["cle"]]).lower() if isinstance(moved[r["cle"]], bool) else str(moved[r["cle"]])
            r["valeur_parsed"] = moved[r["cle"]]
        grouped[g].append(r)
    return grouped


@router.get("/flat", dependencies=[Depends(require_any_role)])
def get_flat_settings(db=Depends(get_db)):
    """Flat key→value dict — used by PDFs and frontend."""
    return get_all_settings(db)


@router.put("/bulk", dependencies=[Depends(require_admin)])
@atomic
def update_settings_bulk(data: SettingsBulkUpdate, db=Depends(get_db), user=Depends(require_admin)):
    """Update multiple settings at once (validated, and audited)."""
    if not data.settings:
        raise HTTPException(400, "Aucun paramètre")
    if len(data.settings) > _MAX_BULK_KEYS:
        raise HTTPException(400, f"Trop de paramètres (max {_MAX_BULK_KEYS})")
    bad = [k for k in data.settings if not isinstance(k, str) or not _KEY_RE.match(k)]
    if bad:
        raise HTTPException(400, f"Clé(s) de paramètre invalide(s): {', '.join(map(str, bad[:5]))}")
    too_long = [k for k, v in data.settings.items() if len(str(v)) > _MAX_VALUE_LEN]
    if too_long:
        raise HTTPException(400, f"Valeur trop longue pour: {', '.join(too_long[:5])}")

    old = {r["cle"]: r["valeur"] for r in (q(db, "SELECT cle, valeur FROM settings WHERE cle = ANY(%s)",
                                               (list(data.settings.keys()),)) or [])}
    new = {}
    for cle, valeur in data.settings.items():
        str_val = _validate_setting(db, cle, valeur)
        new[cle] = str_val
        exe(db, """
            INSERT INTO settings (cle, valeur)
            VALUES (%s, %s)
            ON CONFLICT (cle) DO UPDATE SET valeur = %s, updated_at = CURRENT_TIMESTAMP
        """, (cle, str_val, str_val))

    changed = [k for k in new if old.get(k) != new[k]]
    log_activity(db, action="UPDATE", entity_type="SETTINGS", entity_numero="settings",
                 user_id=user.get("id"), user_nom=f"{user.get('prenom', '')} {user.get('nom', '')}".strip(),
                 old_value={k: _mask(k, old.get(k)) for k in changed},
                 new_value={k: _mask(k, new[k]) for k in changed},
                 changes_summary=f"{len(changed)} paramètre(s) modifié(s): {', '.join(changed[:8])}"[:500])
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


# ── Document look: logo and invoice preview ─────────────────────────

@router.get("/logo", dependencies=[Depends(require_any_role)])
def get_logo(db=Depends(get_db)):
    """The uploaded document logo (404 when the bundled logo is used)."""
    from fastapi.responses import Response
    from pdf_branding import load_logo, sniff_logo
    data = load_logo(db)
    if not data:
        raise HTTPException(404, "Aucun logo personnalisé")
    return Response(data, media_type=sniff_logo(data) or "application/octet-stream",
                    headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@router.put("/logo", dependencies=[Depends(require_admin)])
async def upload_logo(fichier: UploadFile = File(...), db=Depends(get_db), user=Depends(require_admin)):
    """Replace the logo printed on documents: PNG or JPEG, 512 KB at most."""
    from pdf_branding import LOGO_MAX_BYTES, sniff_logo
    data = await fichier.read(LOGO_MAX_BYTES + 1)
    if len(data) > LOGO_MAX_BYTES:
        raise HTTPException(400, "Logo trop lourd (512 Ko au maximum)")
    ctype = sniff_logo(data)
    if not ctype:
        raise HTTPException(400, "Logo: format PNG ou JPEG attendu")
    try:
        from reportlab.lib.utils import ImageReader
        import io as _io
        ImageReader(_io.BytesIO(data)).getSize()
    except Exception:
        raise HTTPException(400, "Image illisible")
    exe(db, """INSERT INTO pdf_assets (cle, content_type, data) VALUES ('logo', %s, %s)
               ON CONFLICT (cle) DO UPDATE SET content_type=EXCLUDED.content_type, data=EXCLUDED.data,
               updated_at=CURRENT_TIMESTAMP""", (ctype, data))
    log_activity(db, action="UPDATE", entity_type="SETTINGS", entity_numero="logo",
                 user_id=user.get("id"), user_nom=f"{user.get('prenom', '')} {user.get('nom', '')}".strip(),
                 changes_summary=f"Logo des documents remplacé ({len(data) // 1024} Ko)")
    return {"message": "Logo enregistré"}


@router.delete("/logo", dependencies=[Depends(require_admin)])
def delete_logo(db=Depends(get_db), user=Depends(require_admin)):
    exe(db, "DELETE FROM pdf_assets WHERE cle='logo'")
    log_activity(db, action="UPDATE", entity_type="SETTINGS", entity_numero="logo",
                 user_id=user.get("id"), user_nom=f"{user.get('prenom', '')} {user.get('nom', '')}".strip(),
                 changes_summary="Logo des documents: retour au logo d'origine")
    return {"message": "Logo d'origine rétabli"}


class ApercuFacture(BaseModel):
    settings: Optional[Dict[str, Any]] = None   # unsaved values from the settings page


@router.post("/apercu-facture", dependencies=[Depends(require_admin)])
def apercu_facture(data: ApercuFacture, db=Depends(get_db)):
    """An example invoice printed with the current look, plus the values being edited."""
    from fastapi.responses import StreamingResponse
    from routes.devis import _load_cfg
    from routes.factures_bl import render_facture_pdf, sample_facture
    cfg, _s = _load_cfg(db)
    for k, v in (data.settings or {}).items():
        if isinstance(k, str) and _KEY_RE.match(k) and len(str(v)) <= _MAX_VALUE_LEN:
            cfg[k] = v
    s = {
        "nom": cfg.get("societe_nom", "SOFEM"), "tag": cfg.get("societe_tagline", ""),
        "addr": cfg.get("societe_adresse", ""), "ville": cfg.get("societe_ville", ""),
        "web": cfg.get("societe_website", ""), "mf": company_ids(cfg), "pied": cfg.get("pdf_pied_custom", ""),
    }
    buf = render_facture_pdf(sample_facture(), cfg, s)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": 'inline; filename="apercu-facture.pdf"'})


@router.put("/{cle}", dependencies=[Depends(require_admin)])
def update_setting(cle: str, data: SettingUpdate, db=Depends(get_db)):
    if not _KEY_RE.match(cle):
        raise HTTPException(400, "Clé de paramètre invalide")
    valeur = _validate_setting(db, cle, data.valeur)
    exe(db, """
        INSERT INTO settings (cle, valeur)
        VALUES (%s, %s)
        ON CONFLICT (cle) DO UPDATE SET valeur = %s, updated_at = CURRENT_TIMESTAMP
    """, (cle, valeur, valeur))
    return {"message": "Paramètre mis à jour"}
