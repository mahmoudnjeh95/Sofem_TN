"""
SOFEM — invoice templates (Paramètres › Modèles de facture).

A template overrides the document look (colours, title, columns, language, blocks shown…) and may
carry a layout drawn in the designer (blocks placed by hand). Each customer can have its own
template (clients.modele_facture_id); otherwise the default template applies, and without one
the look of Paramètres › Personnalisation des documents.
"""
import json
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from auth import require_admin, require_any_role
from database import atomic, exe, get_db, log_activity, q, serialize

router = APIRouter(prefix="/api/modeles-document", tags=["modeles-document"])


class ModeleIn(BaseModel):
    nom: str = Field(..., min_length=1, max_length=100)
    parametres: Optional[Dict[str, Any]] = None
    mise_en_page: Optional[Dict[str, Any]] = None
    par_defaut: Optional[bool] = False


class ApercuModele(BaseModel):
    parametres: Optional[Dict[str, Any]] = None
    mise_en_page: Optional[Dict[str, Any]] = None
    nb_lignes: Optional[int] = Field(3, ge=1, le=60)


def _clean(data: ModeleIn):
    from pdf_branding import clean_parametres
    from pdf_facture import clean_layout
    lay = None
    if data.mise_en_page:
        try:
            lay = clean_layout(data.mise_en_page)
        except ValueError as e:
            raise HTTPException(400, str(e))
    return data.nom.strip(), clean_parametres(data.parametres), lay


def _user_nom(user):
    return f"{user.get('prenom', '')} {user.get('nom', '')}".strip()


def _out(r):
    r = serialize(dict(r))
    for k in ("parametres", "mise_en_page"):
        if isinstance(r.get(k), str):
            r[k] = json.loads(r[k])
    return r


@router.get("", dependencies=[Depends(require_any_role)])
def list_modeles(db=Depends(get_db)):
    rows = q(db, """SELECT m.*, (SELECT COUNT(*) FROM clients c WHERE c.modele_facture_id = m.id) AS nb_clients
                    FROM modeles_document m ORDER BY m.par_defaut DESC, m.nom""") or []
    return [_out(r) for r in rows]


@router.get("/disposition-standard", dependencies=[Depends(require_any_role)])
def disposition_standard():
    """The standard invoice layout as blocks: the designer starts from it."""
    from pdf_facture import DEFAULT_LAYOUT
    return DEFAULT_LAYOUT


@router.post("/apercu", dependencies=[Depends(require_admin)])
def apercu_modele(data: ApercuModele, db=Depends(get_db)):
    """An example invoice printed with a template being edited (nothing saved)."""
    from pdf_branding import apply_template
    from pdf_facture import clean_layout, render, sample_facture
    from routes.devis import _load_cfg
    if data.mise_en_page:
        try:
            clean_layout(data.mise_en_page)
        except ValueError as e:
            raise HTTPException(400, str(e))
    cfg, s = _load_cfg(db)
    cfg = apply_template(db, cfg, modele={"nom": "Aperçu", "parametres": data.parametres or {},
                                          "mise_en_page": data.mise_en_page})
    buf = render(sample_facture(data.nb_lignes or 3), cfg, s)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": 'inline; filename="apercu-modele.pdf"'})


@router.get("/{mid}", dependencies=[Depends(require_any_role)])
def get_modele(mid: int, db=Depends(get_db)):
    r = q(db, "SELECT * FROM modeles_document WHERE id=%s", (mid,), fetch_one=True)
    if not r:
        raise HTTPException(404, "Modèle introuvable")
    return _out(r)


def _unique(db, nom, mid=None):
    r = q(db, "SELECT id FROM modeles_document WHERE LOWER(nom)=LOWER(%s) AND id <> %s", (nom, mid or 0), fetch_one=True)
    if r:
        raise HTTPException(409, "Un modèle porte déjà ce nom")


@router.post("", status_code=201, dependencies=[Depends(require_admin)])
@atomic
def create_modele(data: ModeleIn, db=Depends(get_db), user=Depends(require_admin)):
    nom, params, lay = _clean(data)
    _unique(db, nom)
    if data.par_defaut:
        exe(db, "UPDATE modeles_document SET par_defaut=FALSE WHERE par_defaut")
    r = q(db, """INSERT INTO modeles_document (nom, parametres, mise_en_page, par_defaut)
                 VALUES (%s, %s::jsonb, %s::jsonb, %s) RETURNING *""",
          (nom, json.dumps(params), json.dumps(lay) if lay else None, bool(data.par_defaut)), fetch_one=True)
    log_activity(db, action="CREATE", entity_type="SETTINGS", entity_id=r["id"], entity_numero=nom,
                 user_id=user.get("id"), user_nom=_user_nom(user), changes_summary=f"Modèle de facture « {nom} » créé")
    return _out(r)


@router.put("/{mid}", dependencies=[Depends(require_admin)])
@atomic
def update_modele(mid: int, data: ModeleIn, db=Depends(get_db), user=Depends(require_admin)):
    if not q(db, "SELECT id FROM modeles_document WHERE id=%s", (mid,), fetch_one=True):
        raise HTTPException(404, "Modèle introuvable")
    nom, params, lay = _clean(data)
    _unique(db, nom, mid)
    if data.par_defaut:
        exe(db, "UPDATE modeles_document SET par_defaut=FALSE WHERE par_defaut AND id<>%s", (mid,))
    r = q(db, """UPDATE modeles_document SET nom=%s, parametres=%s::jsonb, mise_en_page=%s::jsonb, par_defaut=%s,
                 updated_at=CURRENT_TIMESTAMP WHERE id=%s RETURNING *""",
          (nom, json.dumps(params), json.dumps(lay) if lay else None, bool(data.par_defaut), mid), fetch_one=True)
    log_activity(db, action="UPDATE", entity_type="SETTINGS", entity_id=mid, entity_numero=nom,
                 user_id=user.get("id"), user_nom=_user_nom(user), changes_summary=f"Modèle de facture « {nom} » modifié")
    return _out(r)


@router.delete("/{mid}", dependencies=[Depends(require_admin)])
@atomic
def delete_modele(mid: int, db=Depends(get_db), user=Depends(require_admin)):
    r = q(db, "SELECT nom FROM modeles_document WHERE id=%s", (mid,), fetch_one=True)
    if not r:
        raise HTTPException(404, "Modèle introuvable")
    exe(db, "UPDATE clients SET modele_facture_id=NULL WHERE modele_facture_id=%s", (mid,))
    exe(db, "DELETE FROM modeles_document WHERE id=%s", (mid,))
    log_activity(db, action="DELETE", entity_type="SETTINGS", entity_id=mid, entity_numero=r["nom"],
                 user_id=user.get("id"), user_nom=_user_nom(user), changes_summary=f"Modèle de facture « {r['nom']} » supprimé")
    return {"message": "Modèle supprimé"}
