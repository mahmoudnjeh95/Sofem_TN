"""
SOFEM — look of the printed documents (Paramètres › Personnalisation des documents).

Every PDF header / footer / table reads its colours, logo and company block from here, and the
customer invoice also reads its title, payment terms, bank details and optional blocks. All the
values are ordinary settings rows (key → text), except the logo, which lives in ``pdf_assets``
so its bytes are not loaded with every settings read.
"""
import io
import os
import re
from typing import Optional

from reportlab.lib import colors

import pdf_arabic  # noqa: F401  (Arabic text on every PDF canvas)

_HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")

DEFAULT_ACCENT = "#D42B2B"
DEFAULT_HEAD = "#111111"
_DEFAULT_LOGO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "frontend", "images", "sofem-logo.png")

LOGO_MAX_BYTES = 512 * 1024
LOGO_TYPES = {"image/png": b"\x89PNG\r\n\x1a\n", "image/jpeg": b"\xff\xd8\xff"}

# (key, default, type, description) — seeded by routes.settings._seed_defaults
SETTINGS = [
    ("pdf_couleur_principale", DEFAULT_ACCENT, "text", "Couleur principale des documents (bandeaux, numéro) — #RRGGBB"),
    ("pdf_couleur_tableau", DEFAULT_HEAD, "text", "Couleur de l'en-tête des tableaux — #RRGGBB"),
    ("pdf_afficher_logo", "true", "boolean", "Imprimer le logo sur les documents"),
    ("facture_titre", "FACTURE", "text", "Titre imprimé sur la facture"),
    ("facture_conditions", "", "textarea", "Conditions de paiement imprimées sur la facture"),
    ("facture_rib", "", "text", "Coordonnées bancaires (banque, RIB) imprimées sur la facture"),
    ("facture_mention_bas", "", "textarea", "Texte libre imprimé en bas de la facture"),
    ("facture_afficher_lettres", "true", "boolean", "Imprimer le montant en toutes lettres"),
    ("facture_colonnes", "qte,unite,pu,remise,tva,total_ht", "text",
     "Colonnes du tableau de la facture, dans l'ordre (ref, qte, unite, pu, remise, tva, total_ht, total_ttc)"),
    ("facture_langue", "FR", "text", "Langue des libellés de la facture : FR ou FR_AR (français + arabe)"),
    ("facture_afficher_bl", "true", "boolean", "Rappeler les bons de livraison facturés"),
    ("facture_afficher_signature", "true", "boolean", "Imprimer le cadre de signature"),
    ("facture_signature_libelle", "Signature & Cachet", "text", "Libellé du cadre de signature"),
    ("facture_afficher_qr_ttn", "true", "boolean", "Imprimer le QR code El Fatoora (factures validées par TTN)"),
]


def _bool(v, default=True) -> bool:
    if v is None or v == "":
        return default
    if isinstance(v, bool):
        return v
    return str(v).strip().lower() in ("true", "1", "yes", "oui")


def hex_color(v, default: str) -> str:
    v = str(v or "").strip()
    if v and not v.startswith("#"):
        v = "#" + v
    return v.upper() if _HEX.match(v) else default


# Invoice table columns: key → (French label, Arabic label, width mm, right-aligned)
COLUMNS = {
    "ref": ("RÉF.", "المرجع", 22, False),
    "qte": ("QTÉ", "الكمية", 15, True),
    "unite": ("UNITÉ", "الوحدة", 15, False),
    "pu": ("P.U. HT", "سعر الوحدة", 23, True),
    "remise": ("REM.%", "التخفيض", 14, True),
    "tva": ("TVA%", "الأداء", 13, True),
    "total_ht": ("TOTAL HT", "المجموع دون أداءات", 26, True),
    "total_ttc": ("TOTAL TTC", "المجموع بالأداءات", 26, True),
}
DEFAULT_COLUMNS = ["qte", "unite", "pu", "remise", "tva", "total_ht"]

# Fixed labels of the invoice, French and Arabic (bilingual mode)
LABELS = {
    "designation": ("DÉSIGNATION", "البيان"),
    "client": ("CLIENT", "الحريف"),
    "date": ("Date", "التاريخ"),
    "echeance": ("Échéance", "تاريخ الاستحقاق"),
    "bls": ("Bons de livraison", "وصولات التسليم"),
    "taux_tva": ("TAUX TVA", "نسبة الأداء"),
    "base": ("BASE", "القاعدة"),
    "tva": ("TVA", "الأداء"),
    "total_ht": ("Total HT", "المجموع دون أداءات"),
    "fodec": ("FODEC", "فوداك"),
    "total_tva": ("Total TVA", "الأداء على القيمة المضافة"),
    "timbre": ("Timbre fiscal", "الطابع الجبائي"),
    "total_ttc": ("TOTAL TTC", "المبلغ الجملي"),
    "acomptes": ("Acomptes déduits", "التسبقات المطروحة"),
    "net": ("NET À PAYER", "الصافي للدفع"),
    "conditions": ("CONDITIONS DE PAIEMENT", "شروط الدفع"),
    "rib": ("COORDONNÉES BANCAIRES", "المعطيات البنكية"),
    "notes": ("NOTES", "ملاحظات"),
    "signature": ("Signature & Cachet", "الإمضاء والختم"),
    "FACTURE": ("FACTURE", "فاتورة"),
    "FACTURE PROFORMA": ("FACTURE PROFORMA", "فاتورة أولية"),
    "FACTURE D'ACOMPTE": ("FACTURE D'ACOMPTE", "فاتورة تسبقة"),
}


def columns(v, afficher_remise=None) -> list:
    """Valid column keys, in the chosen order (designation always comes first)."""
    keys = [k.strip().lower() for k in str(v or "").split(",") if k.strip()]
    keys = [k for k in dict.fromkeys(keys) if k in COLUMNS] or list(DEFAULT_COLUMNS)
    if afficher_remise is not None and not _bool(afficher_remise, True) and "remise" in keys:
        keys.remove("remise")      # older setting (switch) still honoured
    return keys


def label(b: dict, key: str, fr: Optional[str] = None) -> str:
    """French label, followed by the Arabic one in bilingual mode ("Total HT / المجموع…")."""
    f, a = LABELS.get(key, (fr or key, ""))
    f = fr or f
    return f"{f} / {a}" if b.get("bilingue") and a else f


def branding(cfg: Optional[dict]) -> dict:
    """Document look resolved from the settings (always complete, never raises)."""
    c = cfg or {}
    txt = lambda k, d="": str(c.get(k) if c.get(k) is not None else d).strip()
    return {
        "accent": hex_color(c.get("pdf_couleur_principale"), DEFAULT_ACCENT),
        "head": hex_color(c.get("pdf_couleur_tableau"), DEFAULT_HEAD),
        "logo": _bool(c.get("pdf_afficher_logo"), True),
        "nom": txt("societe_nom", "SOFEM") or "SOFEM",
        "tag": txt("societe_tagline", "Partenaire des Briqueteries"),
        "addr": " · ".join(p for p in (txt("societe_adresse", "Route Sidi Salem 2.5KM"), txt("societe_ville", "Sfax"),
                                       txt("societe_telephone", "+216 74 469 181")) if p),
        "titre": (txt("facture_titre", "FACTURE") or "FACTURE")[:30],
        "conditions": txt("facture_conditions"),
        "rib": txt("facture_rib"),
        "mention_bas": txt("facture_mention_bas"),
        "lettres": _bool(c.get("facture_afficher_lettres"), True),
        "colonnes": columns(c.get("facture_colonnes"), c.get("facture_afficher_remise")),
        "bilingue": str(c.get("facture_langue") or "FR").upper() == "FR_AR",
        "bl": _bool(c.get("facture_afficher_bl"), True),
        "signature": _bool(c.get("facture_afficher_signature"), True),
        "qr_ttn": _bool(c.get("facture_afficher_qr_ttn"), True),
        "signature_libelle": txt("facture_signature_libelle", "Signature & Cachet") or "Signature & Cachet",
    }


# ── Logo ────────────────────────────────────────────────────────────

# ── Templates (modeles_document) ────────────────────────────────────
TEMPLATE_KEYS = {k for k, *_ in SETTINGS} | {"pdf_pied_custom"}


def clean_parametres(p: Optional[dict]) -> dict:
    """Template overrides: only document-look keys, as text."""
    out = {}
    for k, v in (p or {}).items():
        if k in TEMPLATE_KEYS and v is not None:
            out[k] = (str(v).lower() if isinstance(v, bool) else str(v))[:5000]
    return out


def apply_template(db, cfg: dict, client_id=None, modele_id=None, modele: Optional[dict] = None) -> dict:
    """``cfg`` with the invoice template's values: the one given, else the customer's, else the
    default template (if any). The layout of the designer, if the template has one, is put in
    cfg["_layout"]."""
    from database import q
    m = modele
    try:
        if m is None and modele_id:
            m = q(db, "SELECT * FROM modeles_document WHERE id=%s", (modele_id,), fetch_one=True)
        if m is None and client_id:
            m = q(db, """SELECT m.* FROM clients c JOIN modeles_document m ON m.id = c.modele_facture_id
                         WHERE c.id=%s""", (client_id,), fetch_one=True)
        if m is None:
            m = q(db, "SELECT * FROM modeles_document WHERE par_defaut ORDER BY id LIMIT 1", fetch_one=True)
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass
        m = None
    out = dict(cfg)
    if m:
        import json
        p = m.get("parametres") or {}
        if isinstance(p, str):
            p = json.loads(p or "{}")
        out.update(clean_parametres(p))
        lay = m.get("mise_en_page")
        if isinstance(lay, str):
            lay = json.loads(lay or "null")
        out["_layout"] = lay if isinstance(lay, dict) and lay.get("blocks") else None
        out["_modele"] = m.get("nom")
    return out


def load_logo(db) -> Optional[bytes]:
    """The uploaded logo, or None (the bundled one is used)."""
    try:
        from database import q
        row = q(db, "SELECT data FROM pdf_assets WHERE cle='logo'", fetch_one=True)
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass
        return None
    if not row or row.get("data") is None:
        return None
    return bytes(row["data"])


def sniff_logo(data: bytes) -> Optional[str]:
    for ctype, magic in LOGO_TYPES.items():
        if data.startswith(magic):
            return ctype
    return None


def logo_reader(cfg: Optional[dict]):
    """ImageReader for the header logo: the uploaded one, else the bundled file; None when the
    logo is switched off or unreadable."""
    from reportlab.lib.utils import ImageReader
    c = cfg or {}
    if not _bool(c.get("pdf_afficher_logo"), True):
        return None
    data = c.get("_logo")
    try:
        if data:
            return ImageReader(io.BytesIO(data))
        if os.path.exists(_DEFAULT_LOGO):
            return ImageReader(_DEFAULT_LOGO)
    except Exception:
        return None
    return None


def pdf_color(cfg: Optional[dict], which: str):
    b = branding(cfg)
    return colors.HexColor(b["accent"] if which == "accent" else b["head"])
