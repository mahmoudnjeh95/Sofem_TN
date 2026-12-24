"""
SOFEM — import of a company's existing data from Excel (.xlsx) or CSV (Paramètres › Import).

A new company brings its customers, suppliers, catalogue and stock articles (with their opening
stock) from a spreadsheet instead of typing them again:

  GET  /api/import/entites                 what can be imported, with each column
  GET  /api/import/{entite}/modele         an Excel template (headers, one example, a notice)
  POST /api/import/{entite}/analyser       file → every row checked, nothing saved
  POST /api/import/{entite}/importer       file → the valid new rows created
  POST /api/import/{entite}/rejets         file + reasons → the refused rows, to correct and send again

Each row is created by the same code as the forms (codes, tax id, duplicate rules, audit log).
A row whose record already exists (same name, or same tax id for a customer) is skipped, never
overwritten; a row with an error is skipped and reported with its line number.
"""
import csv
import io
import json
import re
import unicodedata
from datetime import date, datetime
from typing import Callable, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import ValidationError

from auth import get_current_user, require_roles_decorator
from database import get_db, q

router = APIRouter(prefix="/api/import", tags=["import"])
ROLES = ["ADMIN", "MANAGER"]
MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 5000


def _norm(v) -> str:
    """'Matricule  fiscal (MF)' -> 'matricule fiscal mf': accents, case and punctuation ignored."""
    t = "".join(ch for ch in unicodedata.normalize("NFKD", str(v or "")) if not unicodedata.combining(ch))
    return " ".join(re.sub(r"[\W_]+", " ", t.casefold()).split())


# ── column types ────────────────────────────────────────────────────
def _text(v):
    if v is None:
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)                        # 71234567 typed in a numeric cell, not "71234567.0"
    s = str(v).strip()
    return s or None


def _num(v):
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = re.sub(r"[\s\u00a0\u202f]", "", str(v)).replace("TND", "").replace("DT", "")
    # The LAST sign is the decimal one when both are used (1.234,5 and 1,234.5); a sign used several times
    # groups thousands (1.234.567). One sign alone is the decimal one (1234,5; prices have 3 decimals: 4,850).
    seps = [c for c in s if c in ",."]
    whole, dec = s, ""
    if seps and (len(set(seps)) == 2 or len(seps) == 1):
        whole, dec = s.rsplit(seps[-1], 1)
    if re.search(r"[.,]", whole) and not re.fullmatch(r"[+-]?\d{1,3}(?:(?:\.\d{3})+|(?:,\d{3})+)", whole):
        raise ValueError(f"« {v} » n'est pas un nombre")
    try:
        return float(re.sub(r"[.,]", "", whole) + (f".{dec}" if seps and dec else ""))
    except ValueError:
        raise ValueError(f"« {v} » n'est pas un nombre")


def _int(v):
    n = _num(v)
    if n is None:
        return None
    if not float(n).is_integer():
        raise ValueError(f"« {v} » doit être un nombre entier")
    return int(n)


def _date(v):
    """An Excel date cell, 31/12/2026, 31-12-2026, 31.12.2026 or 2026-12-31. The day always comes before the month."""
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    s = str(v).strip()
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"« {v} » n'est pas une date (JJ/MM/AAAA)")


def _bool(v):
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    if isinstance(v, bool):
        return v
    s = _norm(v)
    if s in ("oui", "o", "yes", "y", "x", "1", "vrai", "true", "نعم"):
        return True
    if s in ("non", "n", "no", "0", "faux", "false", "لا"):
        return False
    raise ValueError(f"« {v} » : répondez oui ou non")


def _enum(values):
    def parse(v):
        s = _text(v)
        if s is None:
            return None
        k = _norm(s).replace(" ", "_").upper()
        if k not in values:
            raise ValueError(f"« {s} » : valeurs possibles {', '.join(values)}")
        return k
    return parse


class Col:
    def __init__(self, key, label, parse: Callable = _text, required=False, aliases=(), example="", help=""):
        self.key, self.label, self.parse, self.required = key, label, parse, required
        self.aliases = {_norm(a) for a in (label, key, *aliases)}
        self.example, self.help = example, help


def _regimes():
    from fiscal import REGIMES
    return REGIMES


def _natures():
    from fiscal import NATURES_RETENUE
    return tuple(NATURES_RETENUE)


_ADDR = [
    Col("contact", "Contact", aliases=("interlocuteur", "personne a contacter"), example="Mme Ben Ali"),
    Col("telephone", "Téléphone", aliases=("tel", "tél", "gsm", "mobile", "phone"), example="71 234 567"),
    Col("email", "E-mail", aliases=("email", "mail", "courriel"), example="contact@exemple.tn"),
    Col("adresse", "Adresse", aliases=("address", "rue"), example="Zone industrielle, rue 5"),
    Col("ville", "Ville", aliases=("city", "gouvernorat"), example="Sfax"),
    Col("pays", "Pays", aliases=("country",), example="Tunisie", help="Vide = Tunisie"),
]


class Entity:
    def __init__(self, key, label, cols, check: Callable, create: Callable, roles=ROLES):
        self.key, self.label, self.cols, self.check, self.create, self.roles = key, label, cols, check, create, roles


# ── customers ───────────────────────────────────────────────────────
def _client_model(v):
    from models import ClientCreate
    return ClientCreate(**{k: x for k, x in v.items() if x is not None})


def _client_check(db, v, seen):
    """None, or why the row is skipped (('exists', msg) / ('error', msg))."""
    from fiscal import clean_matricule
    from routes.clients import _check_duplicate, _check_fiscal, _norm_name
    m = _client_model(v)
    m.matricule_fiscal = clean_matricule(m.matricule_fiscal, m.pays)
    fisc = {k: getattr(m, k) for k in ("regime_tva", "attestation_numero", "soumis_retenue", "retenue_tva")}
    fisc["regime_tva"] = fisc["regime_tva"] or "ASSUJETTI"
    _check_fiscal(fisc)
    key = ("mf", (m.matricule_fiscal or "").upper()) if m.matricule_fiscal else ("nom", _norm_name(m.nom))
    for k in (key, ("nom", _norm_name(m.nom))):
        if k in seen:
            return ("error", f"Doublon dans le fichier (ligne {seen[k]})")
    try:
        _check_duplicate(db, m.nom, m.matricule_fiscal)
    except HTTPException as e:
        if e.status_code == 409:
            return ("exists", e.detail)
        raise
    return None


def _client_create(db, v, user, request):
    from routes.clients import create_client
    return create_client(data=_client_model(v), request=request, user=user, db=db)


CLIENTS = Entity("clients", "Clients", [
    Col("nom", "Nom", required=True, aliases=("raison sociale", "client", "nom client", "name", "societe"),
        example="Société Exemple SARL"),
    Col("matricule_fiscal", "Matricule fiscal", aliases=("mf", "matricule", "identifiant fiscal", "tax id"),
        example="1234567A/A/M/000"),
    *_ADDR,
    Col("regime_tva", "Régime TVA", parse=lambda v: _enum(_regimes())(v), aliases=("regime",),
        example="ASSUJETTI", help="ASSUJETTI, NON_ASSUJETTI, EXONERE, SUSPENSION ou EXPORT ; vide = ASSUJETTI"),
    Col("delai_paiement_jours", "Délai de paiement (jours)", parse=_int, aliases=("delai", "delai paiement", "echeance jours"),
        example="30", help="Vide = délai de la société"),
    Col("plafond_credit", "Plafond de crédit", parse=_num, aliases=("plafond", "encours max"), example="20000"),
    Col("soumis_retenue", "Effectue la retenue à la source", parse=_bool, aliases=("retenue", "rs", "soumis retenue"),
        example="non", help="oui / non"),
    Col("notes", "Notes", aliases=("remarques", "commentaire"), example=""),
], _client_check, _client_create, roles=["ADMIN", "MANAGER", "FINANCE"])


# ── suppliers ───────────────────────────────────────────────────────
def _fourn_model(v):
    from models import FournisseurCreate
    return FournisseurCreate(**{k: x for k, x in v.items() if x is not None})


def _fourn_check(db, v, seen):
    from routes.clients import _norm_name
    from routes.fournisseurs import _check_fiscal
    m = _fourn_model(v)
    payload = m.dict(exclude_none=True)
    _check_fiscal(payload, m.pays)
    k = ("nom", _norm_name(m.nom))
    if k in seen:
        return ("error", f"Doublon dans le fichier (ligne {seen[k]})")
    mf = payload.get("matricule_fiscal")
    for f in q(db, "SELECT code, nom, matricule_fiscal FROM fournisseurs") or []:
        if _norm_name(f["nom"]) == k[1] or (mf and (f.get("matricule_fiscal") or "").upper() == mf.upper()):
            return ("exists", f"Fournisseur existant {f['code']} — {f['nom']}")
    return None


def _fourn_create(db, v, user, request):
    from routes.fournisseurs import create_fournisseur
    return create_fournisseur(data=_fourn_model(v), conn=db, user=user, request=request)


FOURNISSEURS = Entity("fournisseurs", "Fournisseurs", [
    Col("nom", "Nom", required=True, aliases=("raison sociale", "fournisseur", "nom fournisseur", "name", "societe"),
        example="Aciers du Sud"),
    Col("matricule_fiscal", "Matricule fiscal", aliases=("mf", "matricule", "identifiant fiscal", "tax id"),
        example="7654321B/A/M/000"),
    *_ADDR,
    Col("delai_paiement_jours", "Délai de paiement (jours)", parse=_int, aliases=("delai", "delai paiement"), example="60"),
    Col("nature_retenue", "Nature de la retenue", parse=lambda v: _enum(_natures())(v), aliases=("retenue", "nature rs"),
        example="ACHATS", help="ACHATS, HONORAIRES, LOYERS, NON_RESIDENT ou AUCUNE"),
    Col("notes", "Notes", aliases=("remarques", "commentaire"), example=""),
], _fourn_check, _fourn_create, roles=["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"])


# ── stock articles (with their opening stock) ───────────────────────
def _mat_model(v):
    from models import MateriauCreate
    return MateriauCreate(**{k: x for k, x in v.items() if x is not None})


def _mat_check(db, v, seen):
    from routes.clients import _norm_name
    m = _mat_model(v)
    k = ("nom", _norm_name(m.nom))
    if k in seen:
        return ("error", f"Doublon dans le fichier (ligne {seen[k]})")
    if m.code:
        if ("code", m.code.upper()) in seen:
            return ("error", f"Code {m.code} en double dans le fichier (ligne {seen[('code', m.code.upper())]})")
        same = q(db, "SELECT code, nom FROM materiaux WHERE UPPER(code)=UPPER(%s)", (m.code,), fetch_one=True)
        if same:
            return ("exists", f"Article existant {same['code']} — {same['nom']}")
    for r in q(db, "SELECT code, nom FROM materiaux") or []:
        if _norm_name(r["nom"]) == k[1]:
            return ("exists", f"Article existant {r['code']} — {r['nom']}")
    return None


def _mat_create(db, v, user, request):
    from routes.materiaux import create_materiau
    return create_materiau(data=_mat_model(v), request=request, user=user, db=db)


MATERIAUX = Entity("materiaux", "Articles de stock", [
    Col("nom", "Désignation", required=True, aliases=("nom", "article", "libelle", "designation article", "name"),
        example="Tôle acier S235 2 mm"),
    Col("unite", "Unité", required=True, aliases=("unit", "u", "um"), example="kg"),
    Col("code", "Code", aliases=("reference", "ref", "code article"), example="", help="Vide = code automatique MAT-…"),
    Col("stock_actuel", "Stock initial", parse=_num, aliases=("stock", "quantite", "qte", "stock actuel", "quantite en stock"),
        example="250", help="Quantité en stock à la date de démarrage"),
    Col("stock_minimum", "Stock minimum", parse=_num, aliases=("stock min", "seuil", "minimum"), example="50"),
    Col("prix_unitaire", "Prix unitaire HT", parse=_num, aliases=("prix", "prix achat", "pu", "cout unitaire", "prix unitaire"),
        example="4,850", help="Coût d'achat, sert à valoriser le stock"),
    Col("fournisseur", "Fournisseur", aliases=("fournisseur principal",), example="Aciers du Sud"),
], _mat_check, _mat_create, roles=["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"])


# ── catalogue products ──────────────────────────────────────────────
def _prod_values(db, v):
    """Row values → ProduitCreate fields (the stock article is given by its code or name)."""
    out = {k: x for k, x in v.items() if x is not None and k not in ("article_stock", "code")}
    art = v.get("article_stock")
    if art:
        from routes.clients import _norm_name
        row = q(db, "SELECT id FROM materiaux WHERE UPPER(code)=UPPER(%s)", (art,), fetch_one=True)
        if not row:
            row = next((r for r in q(db, "SELECT id, nom FROM materiaux") or [] if _norm_name(r["nom"]) == _norm_name(art)), None)
        if not row:
            raise ValueError(f"Article de stock « {art} » introuvable : importez d'abord les articles de stock")
        out["materiau_id"] = row["id"]
    if v.get("code"):
        out["code_manuel"] = v["code"]
    return out


def _prod_model(db, v):
    from models import ProduitCreate
    return ProduitCreate(**_prod_values(db, v))


def _prod_check(db, v, seen):
    from routes.clients import _norm_name
    from routes.produits.produits import _check_sale_fields, _code_mode
    m = _prod_model(db, v)
    _check_sale_fields(db, m.materiau_id, m.taux_tva, bool(m.est_service))
    k = ("nom", _norm_name(m.nom))
    if k in seen:
        return ("error", f"Doublon dans le fichier (ligne {seen[k]})")
    if _code_mode(db) == "MANUAL" and not (m.code_manuel or "").strip():
        return ("error", "Code obligatoire : les codes produit sont saisis à la main (Paramètres)")
    if m.code_manuel and q(db, "SELECT 1 FROM produits WHERE code=%s", (m.code_manuel,), fetch_one=True):
        return ("exists", f"Code {m.code_manuel} déjà utilisé")
    for r in q(db, "SELECT code, nom FROM produits") or []:
        if _norm_name(r["nom"]) == k[1]:
            return ("exists", f"Produit existant {r['code']} — {r['nom']}")
    return None


def _prod_create(db, v, user, request):
    from routes.produits.produits import insert_produit
    return insert_produit(db, _prod_model(db, v))


PRODUITS = Entity("produits", "Produits (catalogue)", [
    Col("nom", "Désignation", required=True, aliases=("nom", "produit", "libelle", "article", "name"),
        example="Armoire électrique 1200x800"),
    Col("prix_vente_ht", "Prix de vente HT", parse=_num, aliases=("prix", "prix vente", "pv", "prix ht", "tarif"),
        example="1450"),
    Col("unite", "Unité", aliases=("unit", "u"), example="pièce", help="Vide = pcs"),
    Col("famille", "Famille", aliases=("categorie", "category", "gamme"), example="Armoires"),
    Col("taux_tva", "TVA %", parse=_num, aliases=("tva", "taux tva", "vat"), example="19", help="Vide = taux de la société"),
    Col("soumis_fodec", "FODEC", parse=_bool, aliases=("soumis fodec",), example="oui",
        help="oui / non ; vide = oui pour un produit, non pour une prestation"),
    Col("est_service", "Prestation (service)", parse=_bool, aliases=("service", "prestation"), example="non",
        help="oui = pas d'ordre de fabrication ni de stock"),
    Col("article_stock", "Article de stock", aliases=("materiau", "article stock", "code article"), example="",
        help="Code ou désignation d'un article de stock vendu tel quel (vente depuis le stock)"),
    Col("code", "Code", aliases=("reference", "ref", "code produit"), example="",
        help="Seulement si les codes produit sont saisis à la main"),
    Col("description", "Description", aliases=("detail",), example=""),
], _prod_check, _prod_create)


# ── what customers already owed before SOFEM ────────────────────────
def _solde_client(db, texte):
    """The customer given by code, tax id or name; a name carried by several customers is refused."""
    from routes.clients import _norm_name
    t = str(texte).strip()
    rows = q(db, "SELECT id, code, nom, matricule_fiscal FROM clients WHERE COALESCE(actif, TRUE)") or []
    found = [r for r in rows if t.upper() in ((r["code"] or "").upper(), (r["matricule_fiscal"] or "").upper())] \
        or [r for r in rows if _norm_name(r["nom"]) == _norm_name(t)]
    if not found:
        raise ValueError(f"Client « {t} » introuvable : importez d'abord les clients")
    if len(found) > 1:
        raise ValueError(f"Plusieurs clients s'appellent « {t} » : donnez le code ({', '.join(r['code'] or '?' for r in found)})")
    return found[0]


def _solde_note(ref):
    return f"Solde d'ouverture{(' — ' + ref) if ref else ''}"   # as create_ouverture writes it


def _solde_check(db, v, seen):
    from routes.tresorerie_comptes import check_not_future, check_periode
    c = _solde_client(db, v["nom"])
    montant = round(v["montant"], 3)
    if montant <= 0:
        return ("error", "Le montant doit être supérieur à 0 (un avoir ou une avance du client se saisit à part)")
    jour = v.get("date_facture") or date.today()
    check_not_future(jour, "Le solde d'ouverture")
    check_periode(db, jour, "Le solde d'ouverture")
    if v.get("date_echeance") and v["date_echeance"] < jour:
        return ("error", "L'échéance est avant la date de la facture")
    ref = v.get("reference")
    k = ("solde", c["id"], ref) if ref else ("solde", c["id"], montant, jour)
    if k in seen:
        return ("error", f"Doublon dans le fichier (ligne {seen[k]})" + ("" if ref else " : ajoutez la référence de chaque facture"))
    seen[k] = "précédente"
    same = q(db, """SELECT numero FROM factures WHERE source='OUVERTURE' AND statut<>'ANNULEE' AND client_id=%s AND notes=%s
                    AND (%s OR (montant_ttc=%s AND date_facture=%s)) LIMIT 1""",
             (c["id"], _solde_note(ref), bool(ref), montant, jour), fetch_one=True)
    return ("exists", f"Déjà repris : {same['numero']}") if same else None


def _solde_create(db, v, user, request):
    from routes.creances_ext import OuvertureIn, create_ouverture
    c = _solde_client(db, v["nom"])
    r = create_ouverture(data=OuvertureIn(client_id=c["id"], montant=v["montant"], date_facture=v.get("date_facture"),
                                          date_echeance=v.get("date_echeance"), reference=v.get("reference")),
                         request=request, user=user, db=db)
    return {"id": r["id"], "code": r["numero"]}


SOLDES = Entity("soldes_clients", "Factures clients non payées", [
    Col("nom", "Client", required=True, aliases=("nom client", "raison sociale", "code client", "nom", "customer"),
        example="Société Exemple SARL", help="Nom, code ou matricule fiscal d'un client déjà présent dans SOFEM"),
    Col("montant", "Reste à payer TTC", parse=_num, required=True,
        aliases=("montant", "solde", "reste", "reste a payer", "reste du", "montant ttc", "balance"), example="1428,500",
        help="Ce que le client doit encore, supérieur à 0"),
    Col("reference", "N° de facture", aliases=("reference", "ref", "numero", "facture", "n facture", "no facture"),
        example="F-2025-118", help="Numéro dans vos anciens livres (conseillé : il évite les doublons)"),
    Col("date_facture", "Date de facture", parse=_date, aliases=("date", "date piece"), example="15/11/2025",
        help="JJ/MM/AAAA ; vide = aujourd'hui"),
    Col("date_echeance", "Échéance", parse=_date, aliases=("date echeance", "due date"), example="15/12/2025",
        help="JJ/MM/AAAA ; vide = date de la facture"),
], _solde_check, _solde_create)


ENTITIES: Dict[str, Entity] = {e.key: e for e in (CLIENTS, FOURNISSEURS, MATERIAUX, PRODUITS, SOLDES)}


def _entity(key: str, user: dict) -> Entity:
    e = ENTITIES.get(key)
    if not e:
        raise HTTPException(404, f"Import inconnu ({', '.join(ENTITIES)})")
    if (user.get("role") or "").upper() not in e.roles:
        raise HTTPException(403, f"Import des {e.label.lower()} réservé à : {', '.join(e.roles)}")
    return e


# ── reading the file ────────────────────────────────────────────────
def _read_rows(content: bytes, filename: str) -> List[list]:
    name = (filename or "").lower()
    if content[:4] == b"PK\x03\x04" or name.endswith((".xlsx", ".xlsm")):
        import openpyxl
        try:
            wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        except Exception:
            raise HTTPException(400, "Fichier Excel illisible : enregistrez-le au format .xlsx")
        ws = wb.worksheets[0]
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
        wb.close()
        return rows
    if name.endswith(".xls") or content[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        raise HTTPException(400, "Ancien format Excel (.xls) : enregistrez le fichier en .xlsx ou en CSV")
    for enc in ("utf-8-sig", "cp1252"):
        try:
            text = content.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise HTTPException(400, "Fichier illisible : envoyez un fichier .xlsx ou .csv")
    sample = text[:4096]
    delim = ";" if sample.count(";") > sample.count(",") else ("\t" if sample.count("\t") > sample.count(",") else ",")
    return [list(r) for r in csv.reader(io.StringIO(text), delimiter=delim)]


def _blank(r) -> bool:
    return all(c is None or str(c).strip() == "" for c in r)


def _parse(e: Entity, content: bytes, filename: str):
    """(rows, unknown headers): rows = [(line number, values, error)] with values keyed by column."""
    if not content:
        raise HTTPException(400, "Fichier vide")
    if len(content) > MAX_BYTES:
        raise HTTPException(413, "Fichier trop volumineux (5 Mo au plus)")
    raw = _read_rows(content, filename)
    start = next((i for i, r in enumerate(raw) if not _blank(r)), None)
    if start is None:
        raise HTTPException(400, "Fichier vide")
    header = raw[start]
    mapping, unknown = {}, []
    for j, h in enumerate(header):
        hn = _norm(h)
        if not hn:
            continue
        col = next((c for c in e.cols if hn in c.aliases), None)
        if col and col.key not in mapping.values():
            mapping[j] = col.key
        else:
            unknown.append(str(h))
    missing = [c.label for c in e.cols if c.required and c.key not in mapping.values()]
    if missing:
        raise HTTPException(400, f"Colonne(s) obligatoire(s) absente(s) : {', '.join(missing)}. "
                                 "Téléchargez le modèle pour voir les en-têtes attendus.")
    cols = {c.key: c for c in e.cols}
    out = []
    for i, r in enumerate(raw[start + 1:], start=start + 2):
        if _blank(r):
            continue
        if len(out) >= MAX_ROWS:
            raise HTTPException(413, f"Trop de lignes ({MAX_ROWS} au plus par fichier) : découpez le fichier")
        values, errs = {}, []
        for j, key in mapping.items():
            cell = r[j] if j < len(r) else None
            try:
                values[key] = cols[key].parse(cell)
            except ValueError as ex:
                errs.append(f"{cols[key].label} : {ex}")
        for c in e.cols:
            if c.required and not values.get(c.key):
                errs.append(f"{c.label} manquant(e)")
        out.append((i, values, "; ".join(errs) or None))
    if not out:
        raise HTTPException(400, "Aucune ligne de données sous les en-têtes")
    return out, unknown


def _validation_message(ex: ValidationError) -> str:
    parts = []
    for er in ex.errors():
        field = ".".join(str(x) for x in er.get("loc", ()))
        parts.append(f"{field} : {er.get('msg')}")
    return "; ".join(parts)


def _analyse(db, e: Entity, rows):
    """Every row with its outcome: CREER, EXISTE (skipped) or ERREUR."""
    from routes.clients import _norm_name
    seen, result = {}, []
    for line, values, err in rows:
        status, msg = "CREER", None
        if err:
            status, msg = "ERREUR", err
        else:
            try:
                why = e.check(db, values, seen)
                if why:
                    status, msg = ("EXISTE" if why[0] == "exists" else "ERREUR"), why[1]
            except HTTPException as ex:
                status, msg = "ERREUR", str(ex.detail)
            except ValidationError as ex:
                status, msg = "ERREUR", _validation_message(ex)
            except ValueError as ex:
                status, msg = "ERREUR", str(ex)
        if status == "CREER":
            seen.setdefault(("nom", _norm_name(values.get("nom"))), line)
            if values.get("matricule_fiscal"):
                seen.setdefault(("mf", str(values["matricule_fiscal"]).upper()), line)
            if values.get("code"):
                seen.setdefault(("code", str(values["code"]).upper()), line)
        result.append({"ligne": line, "statut": status, "message": msg, "valeurs": values})
    counts = {s: sum(1 for r in result if r["statut"] == s) for s in ("CREER", "EXISTE", "ERREUR")}
    return result, counts


# ── endpoints ───────────────────────────────────────────────────────
@router.get("/entites", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
def list_entites(user=Depends(get_current_user)):
    role = (user.get("role") or "").upper()
    return [{"cle": e.key, "libelle": e.label, "autorise": role in e.roles,
             "colonnes": [{"cle": c.key, "libelle": c.label, "obligatoire": c.required, "aide": c.help, "exemple": c.example}
                          for c in e.cols]}
            for e in ENTITIES.values()]


@router.get("/{entite}/modele", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
def modele(entite: str, user=Depends(get_current_user)):
    """An Excel template: the headers, one example row, and a notice sheet."""
    import openpyxl
    from openpyxl.styles import Font, PatternFill
    e = _entity(entite, user)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = e.label[:31]
    ws.append([c.label + (" *" if c.required else "") for c in e.cols])
    ws.append([c.example for c in e.cols])
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F4E79")
    for i, c in enumerate(e.cols, start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(i)].width = max(14, len(c.label) + 4)
    ws.freeze_panes = "A2"
    n = wb.create_sheet("Notice")
    n.append(["Colonne", "Obligatoire", "Aide"])
    for cell in n[1]:
        cell.font = Font(bold=True)
    for c in e.cols:
        n.append([c.label, "oui" if c.required else "", c.help])
    n.append([])
    n.append(["Remplacez la ligne d'exemple par vos données. Une ligne = un enregistrement."])
    n.append(["Les lignes déjà présentes dans SOFEM (même nom) sont ignorées, jamais écrasées."])
    n.column_dimensions["A"].width = 32
    n.column_dimensions["C"].width = 80
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f'attachment; filename="modele-import-{e.key}.xlsx"'})


@router.post("/{entite}/analyser", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
async def analyser(entite: str, fichier: UploadFile = File(...), user=Depends(get_current_user), db=Depends(get_db)):
    e = _entity(entite, user)
    rows, unknown = _parse(e, await fichier.read(), fichier.filename)
    result, counts = _analyse(db, e, rows)
    db.rollback()   # checks only: nothing kept
    return {"lignes": result, "resume": counts, "colonnes_ignorees": unknown}


@router.post("/{entite}/rejets", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
async def rejets(entite: str, fichier: UploadFile = File(...), motifs: str = Form(...), user=Depends(get_current_user)):
    """The refused rows of the file, exactly as sent, with the reason beside: to correct and send again.
    ``motifs``: JSON [{"ligne": 4, "message": "…"}], as the check or the import returned them."""
    import openpyxl
    from openpyxl.styles import Font
    e = _entity(entite, user)
    content = await fichier.read()
    if len(content) > MAX_BYTES:
        raise HTTPException(413, "Fichier trop volumineux (5 Mo au plus)")
    try:
        why = {int(m["ligne"]): str(m.get("message") or "") for m in json.loads(motifs)}
    except (ValueError, TypeError, KeyError):
        raise HTTPException(400, "Liste des lignes refusées illisible")
    raw = _read_rows(content, fichier.filename)
    start = next((i for i, r in enumerate(raw) if not _blank(r)), None)
    if start is None:
        raise HTTPException(400, "Fichier vide")
    width = len(raw[start])
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "A corriger"
    lines = [["À corriger", *raw[start]]] + [[msg, *raw[n - 1][:width]] for n, msg in sorted(why.items()) if start + 1 < n <= len(raw)]
    for i, line in enumerate(lines, start=1):
        for j, v in enumerate(line, start=1):
            cell = ws.cell(row=i, column=j, value=v)
            if isinstance(v, str) and v[:1] == "=":
                cell.data_type = "s"          # text of the user's file, never a formula
    for cell in ws[1]:
        cell.font = Font(bold=True)
    ws.column_dimensions["A"].width = 60
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f'attachment; filename="a-corriger-{e.key}.xlsx"'})


@router.post("/{entite}/importer", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
async def importer(entite: str, request: Request, fichier: UploadFile = File(...),
                   user=Depends(get_current_user), db=Depends(get_db)):
    """Create the valid new rows, one by one (each like a form save); report the others."""
    from database import log_activity
    e = _entity(entite, user)
    rows, _ = _parse(e, await fichier.read(), fichier.filename)
    result, _ = _analyse(db, e, rows)
    db.rollback()
    created, skipped, errors = [], [], []
    for r in result:
        if r["statut"] == "EXISTE":
            skipped.append({"ligne": r["ligne"], "message": r["message"]})
            continue
        if r["statut"] == "ERREUR":
            errors.append({"ligne": r["ligne"], "message": r["message"]})
            continue
        try:
            out = e.create(db, r["valeurs"], user, request) or {}
            db.commit()
            created.append({"ligne": r["ligne"], "id": out.get("id"), "code": out.get("code"),
                            "nom": r["valeurs"].get("nom")})
        except HTTPException as ex:
            db.rollback()
            errors.append({"ligne": r["ligne"], "message": str(ex.detail)})
        except Exception as ex:   # one bad row never stops the others
            db.rollback()
            errors.append({"ligne": r["ligne"], "message": f"Erreur : {ex}"})
    try:
        log_activity(db, action="IMPORT", entity_type=e.key.upper(), entity_id=None, entity_numero=None,
                     user_id=user.get("id"), user_nom=f"{user.get('prenom', '')} {user.get('nom', '')}".strip(),
                     changes_summary=f"Import {e.label} : {len(created)} créé(s), {len(skipped)} existant(s), "
                                     f"{len(errors)} erreur(s) — {fichier.filename}")
    except Exception:
        db.rollback()
    return {"crees": created, "ignores": skipped, "erreurs": errors,
            "resume": {"crees": len(created), "ignores": len(skipped), "erreurs": len(errors)}}
