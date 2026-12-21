"""Reading the settings table as one flat dict (and the company identifiers derived from it).

Used by PDF rendering, e-mail, payroll and most routes, so it lives below the routes. ``routes/settings.py`` re-exports the names.
"""
from database import q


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


def company_ids(cfg: dict) -> str:
    """Tax number (MF) for PDF footers, followed by the trade register number (RC) when set."""
    mf = str(cfg.get("societe_mf") or "000000000/A/M/000").strip()
    rc = str(cfg.get("societe_rc") or "").strip()
    return f"{mf} · RC: {rc}" if rc else mf
