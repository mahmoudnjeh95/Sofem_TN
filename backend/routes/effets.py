"""
SOFEM — printing cheques and bills of exchange (lettres de change / traites) on the bank's forms.

A print layout (gabarit) gives, in millimetres from the top-left corner of the form, where each
field goes. Printers never feed a form exactly at the same place: the layout has a global
offset (decalage_x / decalage_y) set with the calibration sheet, which prints the fields'
boxes and a millimetre grid on plain paper to lay over a real form.

The form is printed either on a page of its own size (printer fed with the form) or at the
top-left corner of an A4 sheet (form taped or held in an A4 carrier), see ``support``.
"""
import io
import json
from datetime import date
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from auth import get_current_user, require_admin, require_roles_decorator
from database import atomic, exe, get_db, log_activity, q, serialize
from safe import swallow_audit

router = APIRouter(prefix="/api/effets", tags=["effets"])

EFFETS_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
TYPES = ("CHEQUE", "TRAITE")

# field → (label shown in the editor / calibration)
FIELDS = {
    "CHEQUE": {
        "montant_chiffres": "Montant en chiffres",
        "montant_lettres": "Montant en lettres (1re ligne)",
        "montant_lettres_2": "Montant en lettres (suite)",
        "beneficiaire": "À l'ordre de",
        "lieu": "Lieu",
        "date": "Date",
    },
    "TRAITE": {
        "montant_chiffres": "Montant en chiffres",
        "montant_chiffres_2": "Montant (2e case)",
        "echeance": "Échéance",
        "echeance_2": "Échéance (2e case)",
        "lieu": "Lieu de création",
        "date": "Date de création",
        "beneficiaire": "À l'ordre de",
        "montant_lettres": "Montant en lettres",
        "montant_lettres_2": "Montant en lettres (suite)",
        "tire_nom": "Tiré : nom",
        "tire_adresse": "Tiré : adresse",
        "tire_rib": "RIB du tiré",
        "domiciliation": "Domiciliation (banque)",
        "tireur": "Tireur",
        "numero": "Numéro",
    },
}

# Starting points (Tunisian standard forms: cheque 175 × 80 mm, lettre de change normalisée
# 210 × 102 mm). Positions are approximate: adjust them on the calibration sheet.
DEFAULTS = {
    "CHEQUE": {
        "largeur": 175, "hauteur": 80, "support": "FORMAT", "decalage_x": 0, "decalage_y": 0, "taille": 10,
        "champs": {
            "montant_chiffres": {"x": 132, "y": 9, "w": 38},
            "montant_lettres": {"x": 40, "y": 21, "w": 130},
            "montant_lettres_2": {"x": 8, "y": 28, "w": 162},
            "beneficiaire": {"x": 25, "y": 36, "w": 145},
            "lieu": {"x": 105, "y": 46, "w": 30},
            "date": {"x": 140, "y": 46, "w": 30},
        },
    },
    "TRAITE": {
        "largeur": 210, "hauteur": 102, "support": "FORMAT", "decalage_x": 0, "decalage_y": 0, "taille": 9,
        "champs": {
            "montant_chiffres": {"x": 165, "y": 8, "w": 38},
            "montant_chiffres_2": {"x": 160, "y": 40, "w": 42},
            "echeance": {"x": 120, "y": 8, "w": 35},
            "echeance_2": {"x": 113, "y": 40, "w": 40},
            "lieu": {"x": 60, "y": 40, "w": 25},
            "date": {"x": 87, "y": 40, "w": 24},
            "beneficiaire": {"x": 60, "y": 22, "w": 140},
            "montant_lettres": {"x": 60, "y": 30, "w": 140},
            "montant_lettres_2": {"x": 8, "y": 35, "w": 192, "visible": False},
            "tire_nom": {"x": 60, "y": 62, "w": 80},
            "tire_adresse": {"x": 60, "y": 68, "w": 80},
            "tire_rib": {"x": 8, "y": 52, "w": 100},
            "domiciliation": {"x": 112, "y": 52, "w": 90},
            "tireur": {"x": 150, "y": 75, "w": 55},
            "numero": {"x": 8, "y": 8, "w": 40},
        },
    },
}


def default_gabarit(type_effet: str) -> dict:
    return json.loads(json.dumps(DEFAULTS[type_effet]))


def clean_gabarit(type_effet: str, g: Optional[dict]) -> dict:
    """A layout from the editor, checked and completed with the defaults."""
    if type_effet not in TYPES:
        raise HTTPException(400, "Type d'effet : CHEQUE ou TRAITE")
    base = default_gabarit(type_effet)
    g = g or {}

    def num(v, lo, hi, d):
        try:
            return max(lo, min(hi, float(v)))
        except (TypeError, ValueError):
            return d

    out = {
        "largeur": num(g.get("largeur"), 50, 297, base["largeur"]),
        "hauteur": num(g.get("hauteur"), 30, 210, base["hauteur"]),
        "support": g.get("support") if g.get("support") in ("FORMAT", "A4") else base["support"],
        "decalage_x": num(g.get("decalage_x"), -30, 30, 0),
        "decalage_y": num(g.get("decalage_y"), -30, 30, 0),
        "taille": num(g.get("taille"), 6, 16, base["taille"]),
        "champs": {},
    }
    src = g.get("champs") or {}
    for key in FIELDS[type_effet]:
        d = base["champs"].get(key, {"x": 10, "y": 10, "w": 40, "visible": False})
        f = src.get(key) if isinstance(src.get(key), dict) else {}
        out["champs"][key] = {
            "x": num(f.get("x"), 0, out["largeur"], d["x"]),
            "y": num(f.get("y"), 0, out["hauteur"], d["y"]),
            "w": num(f.get("w"), 5, out["largeur"], d["w"]),
            "visible": (f.get("visible") if isinstance(f.get("visible"), bool) else d.get("visible", True)),
            **({"taille": num(f.get("taille"), 6, 16, out["taille"])} if f.get("taille") is not None else {}),
        }
    return out


def _d(v) -> str:
    v = str(v or "")[:10]
    return f"{v[8:10]}/{v[5:7]}/{v[0:4]}" if len(v) == 10 and v[4] == "-" else v


def _montant(v) -> str:
    """1234.5 → '1 234,500' (how amounts are written on Tunisian forms)."""
    s = f"{float(v or 0):,.3f}"
    return s.replace(",", " ").replace(".", ",")


def _lettres(v) -> str:
    from routes.facture import montant_en_toutes_lettres_fr
    try:
        return montant_en_toutes_lettres_fr(float(v or 0))
    except Exception:
        return ""


def values_for(type_effet: str, data: "EffetPrint") -> Dict[str, str]:
    words = _lettres(data.montant)
    vals = {
        "montant_chiffres": f"#{_montant(data.montant)}#",
        "montant_chiffres_2": f"#{_montant(data.montant)}#",
        "montant_lettres": words,
        "montant_lettres_2": "",
        "beneficiaire": data.beneficiaire or "",
        "lieu": data.lieu or "",
        "date": _d(data.date_creation or date.today().isoformat()),
        "echeance": _d(data.echeance),
        "echeance_2": _d(data.echeance),
        "tire_nom": data.tire_nom or "",
        "tire_adresse": data.tire_adresse or "",
        "tire_rib": data.tire_rib or "",
        "domiciliation": data.domiciliation or "",
        "tireur": data.tireur or "",
        "numero": data.numero or "",
    }
    return vals


def _split(text: str, font: str, size: float, w1: float, w2: float):
    """Amount in words over two lines (first line width w1, the rest w2)."""
    from reportlab.pdfbase.pdfmetrics import stringWidth
    words, l1, rest = text.split(), "", []
    for i, w in enumerate(words):
        t = (l1 + " " + w).strip()
        if stringWidth(t, font, size) <= w1:
            l1 = t
        else:
            rest = words[i:]
            break
    l2 = " ".join(rest)
    while l2 and stringWidth(l2, font, size) > w2:
        l2 = l2[:-1]
    return l1, l2


def render_effets(type_effet: str, g: dict, items: list, calibrage: bool = False) -> io.BytesIO:
    """One form per page. ``items``: list of {field: text}. ``calibrage``: plain paper with a mm
    grid, the form's edge and every field's box (with sample text)."""
    W, H = g["largeur"] * mm, g["hauteur"] * mm
    page = A4 if g["support"] == "A4" else (W, H)
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=page)
    c.setTitle("Chèque" if type_effet == "CHEQUE" else "Lettre de change")
    PW, PH = page
    ox, oy = g["decalage_x"] * mm, g["decalage_y"] * mm
    top = PH                                   # the form sits at the top-left corner
    font = "Helvetica-Bold"

    def pos(x, y):
        return x * mm + ox, top - y * mm - oy

    for vals in items or [{}]:
        if calibrage:
            c.setStrokeColor(colors.HexColor("#DDDDDD")); c.setLineWidth(0.2)
            for xm in range(0, int(g["largeur"]) + 1, 5):
                c.setLineWidth(0.4 if xm % 10 == 0 else 0.15)
                c.line(xm * mm + ox, top - oy, xm * mm + ox, top - g["hauteur"] * mm - oy)
            for ym in range(0, int(g["hauteur"]) + 1, 5):
                c.setLineWidth(0.4 if ym % 10 == 0 else 0.15)
                c.line(ox, top - ym * mm - oy, g["largeur"] * mm + ox, top - ym * mm - oy)
            c.setFillColor(colors.HexColor("#888888")); c.setFont("Helvetica", 5)
            for xm in range(0, int(g["largeur"]) + 1, 10):
                c.drawString(xm * mm + ox + 0.5, top - oy - 6, str(xm))
            for ym in range(10, int(g["hauteur"]) + 1, 10):
                c.drawString(ox + 1, top - ym * mm - oy + 1, str(ym))
            c.setStrokeColor(colors.HexColor("#D42B2B")); c.setLineWidth(0.8)
            c.rect(ox, top - g["hauteur"] * mm - oy, g["largeur"] * mm, g["hauteur"] * mm, fill=0, stroke=1)
        for key, f in g["champs"].items():
            if not f.get("visible", True):
                continue
            size = f.get("taille") or g["taille"]
            x, y = pos(f["x"], f["y"])
            text = vals.get(key, "")
            if calibrage:
                c.setStrokeColor(colors.HexColor("#2563EB")); c.setLineWidth(0.5)
                c.rect(x, y - size * 0.35, f["w"] * mm, size * 1.25, fill=0, stroke=1)
                c.setFillColor(colors.HexColor("#2563EB")); c.setFont("Helvetica", 5)
                c.drawString(x, y + size * 0.95, FIELDS[type_effet].get(key, key))
                text = text or FIELDS[type_effet].get(key, key)
            if key == "montant_lettres" and text:
                second = g["champs"].get("montant_lettres_2") or {}
                w2 = second.get("w", 0) * mm if second.get("visible", True) else 0
                l1, l2 = _split(text, font, size, f["w"] * mm, w2)
                c.setFillColor(colors.black); c.setFont(font, size)
                c.drawString(x, y, l1)
                if l2 and w2:
                    x2, y2 = pos(second["x"], second["y"])
                    c.drawString(x2, y2, l2)
                continue
            if key == "montant_lettres_2":
                continue
            if not text:
                continue
            from reportlab.pdfbase.pdfmetrics import stringWidth
            while text and stringWidth(text, font, size) > f["w"] * mm:
                text = text[:-1]
            c.setFillColor(colors.black); c.setFont(font, size)
            c.drawString(x, y, text)
        c.showPage()
    c.save()
    buf.seek(0)
    return buf


# ════════════════════════════════════════════════════════════════
#  Layouts
# ════════════════════════════════════════════════════════════════

class GabaritIn(BaseModel):
    nom: str = Field(..., min_length=1, max_length=100)
    type_effet: str
    gabarit: Optional[Dict[str, Any]] = None
    par_defaut: Optional[bool] = False


def _out(r):
    r = serialize(dict(r))
    if isinstance(r.get("gabarit"), str):
        r["gabarit"] = json.loads(r["gabarit"])
    r["gabarit"] = clean_gabarit(r["type_effet"], r.get("gabarit"))
    return r


def _user_nom(user):
    return f"{user.get('prenom', '')} {user.get('nom', '')}".strip()


@router.get("/gabarits", dependencies=[Depends(require_roles_decorator(EFFETS_ROLES))])
def list_gabarits(db=Depends(get_db)):
    rows = q(db, "SELECT * FROM effets_gabarits ORDER BY type_effet, par_defaut DESC, nom") or []
    return {"gabarits": [_out(r) for r in rows], "champs": FIELDS,
            "defauts": {t: default_gabarit(t) for t in TYPES}}


@router.post("/gabarits", status_code=201, dependencies=[Depends(require_admin)])
@atomic
def create_gabarit(data: GabaritIn, db=Depends(get_db), user=Depends(require_admin)):
    t = (data.type_effet or "").upper()
    g = clean_gabarit(t, data.gabarit)
    if q(db, "SELECT 1 FROM effets_gabarits WHERE LOWER(nom)=LOWER(%s)", (data.nom.strip(),), fetch_one=True):
        raise HTTPException(409, "Un gabarit porte déjà ce nom")
    if data.par_defaut:
        exe(db, "UPDATE effets_gabarits SET par_defaut=FALSE WHERE type_effet=%s", (t,))
    r = q(db, """INSERT INTO effets_gabarits (nom, type_effet, gabarit, par_defaut) VALUES (%s,%s,%s::jsonb,%s)
                 RETURNING *""", (data.nom.strip(), t, json.dumps(g), bool(data.par_defaut)), fetch_one=True)
    log_activity(db, action="CREATE", entity_type="SETTINGS", entity_id=r["id"], entity_numero=data.nom.strip(),
                 user_id=user.get("id"), user_nom=_user_nom(user), changes_summary=f"Gabarit {t} « {data.nom.strip()} » créé")
    return _out(r)


@router.put("/gabarits/{gid}", dependencies=[Depends(require_admin)])
@atomic
def update_gabarit(gid: int, data: GabaritIn, db=Depends(get_db), user=Depends(require_admin)):
    old = q(db, "SELECT * FROM effets_gabarits WHERE id=%s", (gid,), fetch_one=True)
    if not old:
        raise HTTPException(404, "Gabarit introuvable")
    t = old["type_effet"]
    g = clean_gabarit(t, data.gabarit)
    if q(db, "SELECT 1 FROM effets_gabarits WHERE LOWER(nom)=LOWER(%s) AND id<>%s", (data.nom.strip(), gid), fetch_one=True):
        raise HTTPException(409, "Un gabarit porte déjà ce nom")
    if data.par_defaut:
        exe(db, "UPDATE effets_gabarits SET par_defaut=FALSE WHERE type_effet=%s AND id<>%s", (t, gid))
    r = q(db, """UPDATE effets_gabarits SET nom=%s, gabarit=%s::jsonb, par_defaut=%s, updated_at=CURRENT_TIMESTAMP
                 WHERE id=%s RETURNING *""", (data.nom.strip(), json.dumps(g), bool(data.par_defaut), gid), fetch_one=True)
    log_activity(db, action="UPDATE", entity_type="SETTINGS", entity_id=gid, entity_numero=data.nom.strip(),
                 user_id=user.get("id"), user_nom=_user_nom(user), changes_summary=f"Gabarit {t} « {data.nom.strip()} » modifié")
    return _out(r)


@router.delete("/gabarits/{gid}", dependencies=[Depends(require_admin)])
@atomic
def delete_gabarit(gid: int, db=Depends(get_db), user=Depends(require_admin)):
    old = q(db, "SELECT nom FROM effets_gabarits WHERE id=%s", (gid,), fetch_one=True)
    if not old:
        raise HTTPException(404, "Gabarit introuvable")
    exe(db, "DELETE FROM effets_gabarits WHERE id=%s", (gid,))
    log_activity(db, action="DELETE", entity_type="SETTINGS", entity_id=gid, entity_numero=old["nom"],
                 user_id=user.get("id"), user_nom=_user_nom(user), changes_summary=f"Gabarit « {old['nom']} » supprimé")
    return {"message": "Gabarit supprimé"}


class Calibrage(BaseModel):
    type_effet: str
    gabarit: Optional[Dict[str, Any]] = None


@router.post("/calibrage", dependencies=[Depends(require_roles_decorator(EFFETS_ROLES))])
def calibrage(data: Calibrage):
    """Calibration sheet: print it on plain paper and lay it over a real form."""
    t = (data.type_effet or "").upper()
    g = clean_gabarit(t, data.gabarit)
    buf = render_effets(t, g, [{}], calibrage=True)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": 'inline; filename="calibrage.pdf"'})


# ════════════════════════════════════════════════════════════════
#  Printing
# ════════════════════════════════════════════════════════════════

class EffetPrint(BaseModel):
    type_effet: str
    gabarit_id: Optional[int] = None
    gabarit: Optional[Dict[str, Any]] = None      # unsaved layout (editor preview)
    montant: float = Field(..., gt=0, le=1e12)
    beneficiaire: Optional[str] = Field(None, max_length=255)
    lieu: Optional[str] = Field(None, max_length=60)
    date_creation: Optional[date] = None
    echeance: Optional[date] = None
    tire_nom: Optional[str] = Field(None, max_length=255)
    tire_adresse: Optional[str] = Field(None, max_length=255)
    tire_rib: Optional[str] = Field(None, max_length=40)
    domiciliation: Optional[str] = Field(None, max_length=160)
    tireur: Optional[str] = Field(None, max_length=255)
    numero: Optional[str] = Field(None, max_length=50)
    source_type: Optional[str] = Field(None, max_length=30)
    source_id: Optional[int] = None
    apercu: Optional[bool] = False


def _gabarit_for(db, t, gid=None, g=None):
    if g:
        return clean_gabarit(t, g), None
    row = None
    if gid:
        row = q(db, "SELECT * FROM effets_gabarits WHERE id=%s AND type_effet=%s", (gid, t), fetch_one=True)
        if not row:
            raise HTTPException(404, "Gabarit introuvable")
    else:
        row = q(db, "SELECT * FROM effets_gabarits WHERE type_effet=%s ORDER BY par_defaut DESC, id LIMIT 1",
                (t,), fetch_one=True)
    if not row:
        return default_gabarit(t), None
    g = row["gabarit"]
    if isinstance(g, str):
        g = json.loads(g)
    return clean_gabarit(t, g), row["id"]


@router.post("/imprimer", dependencies=[Depends(require_roles_decorator(EFFETS_ROLES))])
def imprimer(data: EffetPrint, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """The filled form as a PDF, ready for the printer. Recorded in the print history unless it
    is a preview."""
    t = (data.type_effet or "").upper()
    if t not in TYPES:
        raise HTTPException(400, "Type d'effet : CHEQUE ou TRAITE")
    if t == "TRAITE" and not data.echeance:
        raise HTTPException(400, "Échéance requise pour une lettre de change")
    g, gid = _gabarit_for(db, t, data.gabarit_id, data.gabarit)
    if not data.lieu:
        from routes.settings import get_all_settings
        data.lieu = str(get_all_settings(db).get("societe_ville") or "")
    buf = render_effets(t, g, [values_for(t, data)])
    if not data.apercu:
        exe(db, """INSERT INTO effets_impressions (type_effet, gabarit_id, beneficiaire, montant, echeance, numero,
                                                   source_type, source_id, printed_by)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (t, gid, data.beneficiaire, data.montant, data.echeance, data.numero, data.source_type,
             data.source_id, user.get("id")))
        try:
            log_activity(db, action="PRINT", entity_type="EFFET", entity_id=data.source_id, entity_numero=data.numero,
                         user_id=user.get("id"), user_nom=_user_nom(user),
                         ip_address=request.client.host if request.client else None,
                         changes_summary=f"{'Chèque' if t == 'CHEQUE' else 'Lettre de change'} imprimé(e) : "
                                         f"{data.montant:.3f} TND à l'ordre de {data.beneficiaire or '—'}")
        except Exception:
            swallow_audit()
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="{t.lower()}.pdf"'})


@router.get("/a-imprimer", dependencies=[Depends(require_roles_decorator(EFFETS_ROLES))])
def a_imprimer(db=Depends(get_db)):
    """Cheques and bills issued to suppliers (still outstanding), with what is needed to fill the
    form; ``imprime`` tells whether it was printed already."""
    from routes.settings import get_all_settings
    cfg = get_all_settings(db)
    rows = q(db, """
        SELECT l.id, l.methode AS type_effet, l.montant, l.reference AS numero, l.banque, l.date_echeance AS echeance,
               p.numero AS paiement_numero, p.date_paiement, f.nom AS beneficiaire,
               ct.rib AS compte_rib, b.nom AS compte_banque,
               EXISTS (SELECT 1 FROM effets_impressions e WHERE e.source_type='PAIEMENT_FOURNISSEUR'
                        AND e.source_id = l.id) AS imprime
        FROM paiement_fournisseur_lignes l
        JOIN paiements_fournisseurs p ON p.id = l.paiement_id
        LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
        LEFT JOIN comptes_tresorerie ct ON ct.id = l.compte_id
        LEFT JOIN banques b ON b.id = ct.banque_id
        WHERE l.methode IN ('CHEQUE','TRAITE') AND l.statut = 'EMIS' AND p.statut = 'VALIDE'
        ORDER BY p.date_paiement DESC, l.id DESC
        LIMIT 200
    """) or []
    out = []
    for r in serialize(rows):
        out.append({**r, "date_creation": r.get("date_paiement"), "source_type": "PAIEMENT_FOURNISSEUR",
                    "source_id": r["id"], "tire_nom": cfg.get("societe_nom") or "",
                    "tire_adresse": " ".join(str(cfg.get(k) or "") for k in ("societe_adresse", "societe_ville")).strip(),
                    "tire_rib": r.get("compte_rib") or "", "domiciliation": r.get("compte_banque") or r.get("banque") or ""})
    return out


@router.get("/historique", dependencies=[Depends(require_roles_decorator(EFFETS_ROLES))])
def historique(db=Depends(get_db)):
    rows = q(db, """SELECT e.*, TRIM(COALESCE(u.prenom,'') || ' ' || COALESCE(u.nom,'')) AS printed_by_nom
                    FROM effets_impressions e LEFT JOIN users u ON u.id = e.printed_by
                    ORDER BY e.printed_at DESC LIMIT 200""") or []
    return serialize(rows)
