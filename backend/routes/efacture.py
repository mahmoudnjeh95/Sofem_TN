"""
SOFEM — E-Facture (El Fatoora, Tunisie TradeNet)

Issued sales invoices are exported as TEIF 1.8.8 XML files, one per invoice (or a ZIP for a
selection), to be signed and uploaded on the El Fatoora platform. SOFEM keeps track of which
invoices were submitted, so what is still to submit is always visible.

  GET  /api/efacture                  issued invoices with their submission state and blockers
  GET  /api/efacture/{id}/xml         the TEIF file of one invoice
  POST /api/efacture/export           {ids}: a ZIP of TEIF files
  PUT  /api/efacture/statut           {ids, soumise, reference?}: mark submitted / not submitted

Only issued invoices are listed (drafts have no final number, cancelled ones are not sent).
An invoice is "blocked" while a mandatory identifier is missing or invalid (company or
customer matricule fiscal): its file would be refused by TTN.
"""
import io
import zipfile
from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel

from auth import get_current_user, require_roles_decorator
from database import exe, get_db, log_activity, q, serialize
from efacture.teif import build_teif, identifier_type, normalize_identifier, validate
from routes.settings import get_all_settings

router = APIRouter(prefix="/api/efacture", tags=["efacture"])
FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
ISSUED = ("ENVOYEE", "EN_REGLEMENT", "PARTIELLE", "PAYEE")

_LIST_SQL = """
    SELECT f.id, f.numero, f.date_facture, f.date_echeance, f.client_id,
           COALESCE(c.nom, f.client_nom) AS client_nom, c.matricule_fiscal AS client_mf,
           c.adresse AS client_adresse, c.ville AS client_ville,
           f.montant_ht, f.montant_fodec, f.montant_tva, f.timbre, f.montant_ttc, f.statut,
           f.efacture_soumise, f.efacture_soumise_at, f.efacture_reference, f.efacture_genere_at,
           NULLIF(TRIM(COALESCE(u.prenom,'') || ' ' || COALESCE(u.nom,'')), '') AS efacture_soumise_par_nom
    FROM factures f
    LEFT JOIN clients c ON c.id = f.client_id
    LEFT JOIN users u ON u.id = f.efacture_soumise_par
    WHERE f.statut IN ('ENVOYEE','EN_REGLEMENT','PARTIELLE','PAYEE')
"""


def _seller(cfg: dict) -> dict:
    return {
        "identifier": normalize_identifier(cfg.get("societe_mf")),
        "nom": cfg.get("societe_nom") or "SOFEM",
        "adresse": cfg.get("societe_adresse") or "",
        "ville": cfg.get("societe_ville") or "",
        "rc": (str(cfg.get("societe_rc") or "").strip() or None),
    }


def _seller_problem(seller: dict) -> Optional[str]:
    if identifier_type(seller["identifier"]) != "I-01":
        return ("Matricule fiscal de la société invalide : renseignez-le dans Paramètres "
                "(13 caractères, ex. 1234567AAM000 — catégorie C, M, N ou P, établissement 000)")
    return None


def _problems(row: dict, seller_problem: Optional[str]) -> List[str]:
    out = [seller_problem] if seller_problem else []
    mf = normalize_identifier(row.get("client_mf"))
    if not row.get("client_id"):
        out.append("Facture sans client")
    elif not mf:
        out.append("Matricule fiscal du client manquant")
    elif identifier_type(mf) is None:
        out.append(f"Matricule fiscal du client invalide ({row.get('client_mf')}) : "
                   "13 caractères attendus, ex. 1234567AAM000 — catégorie C, M, N ou P, établissement 000 "
                   "(ou CIN à 8 chiffres)")
    return out


def _amount_words(amount) -> str:
    try:
        from routes.facture import montant_en_toutes_lettres_fr
        return montant_en_toutes_lettres_fr(float(amount or 0))
    except Exception:
        return ""


def _xml_for(db, row: dict, cfg: dict) -> bytes:
    lignes = q(db, """
        SELECT l.designation, l.unite, l.quantite, l.prix_unitaire_ht, l.remise_pct, l.montant_ht,
               l.taux_tva, l.montant_fodec, l.montant_tva, p.code
        FROM facture_lignes l LEFT JOIN produits p ON p.id = l.produit_id
        WHERE l.facture_id = %s ORDER BY l.id""", (row["id"],)) or []
    if not lignes:  # very old invoices without lines: one line carrying the totals
        lignes = [{"designation": f"Facture {row['numero']}", "unite": "UNIT", "quantite": 1,
                   "prix_unitaire_ht": row["montant_ht"], "remise_pct": 0, "montant_ht": row["montant_ht"],
                   "taux_tva": (float(row["montant_tva"] or 0) * 100 / (float(row["montant_ht"] or 0) + float(row["montant_fodec"] or 0)))
                   if float(row["montant_ht"] or 0) else 0,
                   "montant_fodec": row["montant_fodec"], "montant_tva": row["montant_tva"], "code": None}]
    buyer = {"identifier": normalize_identifier(row.get("client_mf")), "nom": row.get("client_nom"),
             "adresse": row.get("client_adresse") or "", "ville": row.get("client_ville") or ""}
    xml = build_teif(row, lignes, _seller(cfg), buyer, _amount_words(row.get("montant_ttc")))
    errors = validate(xml)
    if errors:
        raise HTTPException(422, f"Fichier TEIF de {row['numero']} refusé par le schéma TTN : " + " ; ".join(errors[:3]))
    return xml


def _filename(numero: str) -> str:
    return "TEIF_" + "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in numero) + ".xml"


def _load(db, ids: List[int]) -> List[dict]:
    if not ids:
        raise HTTPException(400, "Aucune facture sélectionnée")
    rows = q(db, _LIST_SQL + " AND f.id = ANY(%s) ORDER BY f.date_facture, f.numero", (list(ids),)) or []
    if len(rows) != len(set(ids)):
        raise HTTPException(400, "Seules les factures émises (ni brouillon, ni annulée) peuvent être exportées")
    return rows


def _mark_generated(db, ids: List[int]):
    exe(db, "UPDATE factures SET efacture_genere_at = CURRENT_TIMESTAMP WHERE id = ANY(%s)", (list(ids),))


@router.get("", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_efactures(statut: str = "a_soumettre", du: Optional[str] = None, au: Optional[str] = None,
                   db=Depends(get_db)):
    """statut: a_soumettre | soumises | toutes. Counters cover every issued invoice of the period."""
    sql, params = _LIST_SQL, []
    if du:
        sql += " AND f.date_facture >= %s"
        params.append(du)
    if au:
        sql += " AND f.date_facture <= %s"
        params.append(au)
    rows = serialize(q(db, sql + " ORDER BY f.date_facture DESC, f.numero DESC", tuple(params)) or [])
    seller_problem = _seller_problem(_seller(get_all_settings(db)))
    counts = {"a_soumettre": 0, "soumises": 0, "bloquees": 0, "toutes": len(rows)}
    out = []
    for r in rows:
        r["problemes"] = _problems(r, seller_problem)
        if r.get("efacture_soumise"):
            counts["soumises"] += 1
        else:
            counts["a_soumettre"] += 1
            if r["problemes"]:
                counts["bloquees"] += 1
        if statut == "toutes" or (statut == "soumises") == bool(r.get("efacture_soumise")):
            out.append(r)
    return {"factures": out, "counts": counts, "societe_probleme": seller_problem}


@router.get("/{facture_id}/xml", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def facture_xml(facture_id: int, db=Depends(get_db)):
    row = _load(db, [facture_id])[0]
    cfg = get_all_settings(db)
    probs = _problems(row, _seller_problem(_seller(cfg)))
    if probs:
        raise HTTPException(400, f"{row['numero']} : " + " ; ".join(probs))
    xml = _xml_for(db, row, cfg)
    _mark_generated(db, [facture_id])
    return Response(content=xml, media_type="application/xml",
                    headers={"Content-Disposition": f'attachment; filename="{_filename(row["numero"])}"'})


class ExportBody(BaseModel):
    ids: List[int]


@router.post("/export", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def export_zip(body: ExportBody, db=Depends(get_db)):
    rows = _load(db, body.ids)
    cfg = get_all_settings(db)
    seller_problem = _seller_problem(_seller(cfg))
    blocked = [f"{r['numero']} : {' ; '.join(p)}" for r in rows if (p := _problems(r, seller_problem))]
    if blocked:
        raise HTTPException(400, "Factures à corriger avant export — " + " | ".join(blocked[:10])
                            + (f" (+{len(blocked) - 10})" if len(blocked) > 10 else ""))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for r in rows:
            z.writestr(_filename(r["numero"]), _xml_for(db, r, cfg))
    _mark_generated(db, [r["id"] for r in rows])
    buf.seek(0)
    name = f"TEIF_{datetime.now().strftime('%Y%m%d_%H%M')}_{len(rows)}_factures.zip"
    return StreamingResponse(buf, media_type="application/zip",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


class StatutBody(BaseModel):
    ids: List[int]
    soumise: bool
    reference: Optional[str] = None


@router.put("/statut", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def set_statut(body: StatutBody, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    rows = _load(db, body.ids)
    ref = (body.reference or "").strip()[:100] or None
    ids = [r["id"] for r in rows]
    if body.soumise:
        exe(db, """UPDATE factures SET efacture_soumise = TRUE, efacture_soumise_at = CURRENT_TIMESTAMP,
                       efacture_soumise_par = %s, efacture_reference = COALESCE(%s, efacture_reference)
                   WHERE id = ANY(%s)""", (user.get("id"), ref, ids))
    else:
        exe(db, """UPDATE factures SET efacture_soumise = FALSE, efacture_soumise_at = NULL,
                       efacture_soumise_par = NULL, efacture_reference = NULL
                   WHERE id = ANY(%s)""", (ids,))
    numeros = ", ".join(r["numero"] for r in rows)
    log_activity(
        db, action="EFACTURE_SOUMISE" if body.soumise else "EFACTURE_NON_SOUMISE", entity_type="FACTURE",
        entity_id=ids[0] if len(ids) == 1 else None, entity_numero=numeros[:100],
        user_id=user.get("id"), user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        user_role=user.get("role"), ip_address=request.client.host if request.client else None,
        changes_summary=(f"E-Facture marquée soumise{f' (réf. {ref})' if ref else ''}" if body.soumise
                         else "E-Facture remise à soumettre") + f" : {numeros}"[:400],
        application_module="EFACTURE",
    )
    return {"ok": True, "count": len(ids), "soumise": body.soumise}
