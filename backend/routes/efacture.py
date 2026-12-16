"""
SOFEM — E-Facture (El Fatoora, Tunisie TradeNet)

Issued sales invoices AND their credit notes (avoirs) are exported as TEIF 1.8.8 XML files,
one per document (or a ZIP for a selection), to be signed and uploaded on the El Fatoora
platform. SOFEM keeps track of which documents were submitted, so what is still to submit is
always visible.

  GET  /api/efacture                       documents with their submission state and blockers
  GET  /api/efacture/{facture_id}/xml      the TEIF file of one invoice (I-11)
  GET  /api/efacture/avoirs/{avoir_id}/xml the TEIF file of one credit note (I-12, refers to its invoice)
  POST /api/efacture/export                {ids, avoir_ids}: a ZIP of TEIF files
  PUT  /api/efacture/statut                {ids, avoir_ids, soumise, reference?}: mark submitted / not
  GET  /api/efacture/certificat            the signing certificate (holder, validity), never the key
  POST /api/efacture/certificat            ADMIN: import a .p12/.pfx (fichier, mot_de_passe, role)
  DELETE /api/efacture/certificat          ADMIN: remove it (files are then exported unsigned)
  GET  /api/efacture/ttn                   the TTN web-service connection (never the password)
  PUT  /api/efacture/ttn                   ADMIN: {environnement, url, login, mot_de_passe?, matricule?}
  DELETE /api/efacture/ttn                 ADMIN: remove it
  POST /api/efacture/ttn/tester            ADMIN: check the address and the credentials
  POST /api/efacture/ttn/envoyer           {ids, avoir_ids}: sign and send to TTN, then ask TTN's answer
  POST /api/efacture/ttn/actualiser        {ids, avoir_ids}: ask TTN again for documents being processed

Sending to TTN needs both the certificate (TTN only takes signed files) and the connection. A
document TTN validated gets TTN's reference and is marked submitted; a rejected one shows TTN's
reasons and can be fixed and sent again.

When a certificate is imported, every file is signed (XAdES-B, TTN's signature specification)
before it is handed out; without one, files are unsigned and are signed outside the app.

Listed: issued invoices (drafts have no final number, cancelled ones are not sent) and valid
credit notes (cancelled ones are not sent). A document is "blocked" while a mandatory identifier
is missing or invalid (company or customer matricule fiscal): its file would be refused by TTN.
A credit note whose invoice is not submitted yet gets a warning: TTN expects the invoice first.
"""
import io
import zipfile
from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel

from auth import get_current_user, require_admin, require_roles_decorator
from database import exe, get_db, log_activity, q, serialize
from efacture import certificat, ttn_store
from efacture.ttn import TtnError, check_connection, consult_efact, save_efact
from efacture.signing import CertificateError, sign_teif, verify
from efacture.teif import build_teif, identifier_type, normalize_identifier, validate, validate_signed
from routes.settings import get_all_settings

router = APIRouter(prefix="/api/efacture", tags=["efacture"])
FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]

_USER_NOM = "NULLIF(TRIM(COALESCE(u.prenom,'') || ' ' || COALESCE(u.nom,'')), '')"
TTN_STALE_MIN = 10   # an ENVOI older than this was interrupted (crash, restart): it may be sent again
_FACTURES_SQL = f"""
    SELECT 'FACTURE' AS type, f.id, f.numero, f.date_facture AS date_doc, f.date_echeance, f.client_id,
           COALESCE(c.nom, f.client_nom) AS client_nom, c.matricule_fiscal AS client_mf,
           c.adresse AS client_adresse, c.ville AS client_ville,
           f.montant_ht, f.montant_fodec, f.montant_tva, f.timbre, f.montant_ttc, f.statut,
           NULL::int AS facture_id, NULL::varchar AS facture_numero, NULL::date AS facture_date,
           NULL::boolean AS facture_soumise,
           f.efacture_soumise, f.efacture_soumise_at, f.efacture_reference, f.efacture_genere_at,
           f.efacture_ttn_statut, f.efacture_ttn_message, f.efacture_ttn_envoye_at, f.efacture_ttn_id, f.efacture_ttn_maj_at,
           (f.efacture_ttn_statut = 'ENVOI' AND (f.efacture_ttn_maj_at IS NULL
            OR f.efacture_ttn_maj_at < CURRENT_TIMESTAMP - make_interval(mins => {TTN_STALE_MIN}))) AS efacture_ttn_interrompu,
           {_USER_NOM} AS efacture_soumise_par_nom
    FROM factures f
    LEFT JOIN clients c ON c.id = f.client_id
    LEFT JOIN users u ON u.id = f.efacture_soumise_par
    WHERE f.statut IN ('ENVOYEE','EN_REGLEMENT','PARTIELLE','PAYEE')
"""
_AVOIRS_SQL = f"""
    SELECT 'AVOIR' AS type, a.id, a.numero, a.date_avoir AS date_doc, NULL::date AS date_echeance,
           COALESCE(a.client_id, f.client_id) AS client_id,
           COALESCE(c.nom, f.client_nom) AS client_nom, c.matricule_fiscal AS client_mf,
           c.adresse AS client_adresse, c.ville AS client_ville,
           a.montant_ht, a.montant_fodec, a.montant_tva, 0::numeric AS timbre, a.montant_ttc, a.statut,
           f.id AS facture_id, f.numero AS facture_numero, f.date_facture AS facture_date,
           f.efacture_soumise AS facture_soumise,
           a.efacture_soumise, a.efacture_soumise_at, a.efacture_reference, a.efacture_genere_at,
           a.efacture_ttn_statut, a.efacture_ttn_message, a.efacture_ttn_envoye_at, a.efacture_ttn_id, a.efacture_ttn_maj_at,
           (a.efacture_ttn_statut = 'ENVOI' AND (a.efacture_ttn_maj_at IS NULL
            OR a.efacture_ttn_maj_at < CURRENT_TIMESTAMP - make_interval(mins => {TTN_STALE_MIN}))) AS efacture_ttn_interrompu,
           {_USER_NOM} AS efacture_soumise_par_nom
    FROM avoirs a
    JOIN factures f ON f.id = a.facture_id
    LEFT JOIN clients c ON c.id = COALESCE(a.client_id, f.client_id)
    LEFT JOIN users u ON u.id = a.efacture_soumise_par
    WHERE a.statut = 'VALIDE'
"""
_TABLE = {"FACTURE": "factures", "AVOIR": "avoirs"}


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
    """Blockers: the file would be refused by TTN."""
    out = [seller_problem] if seller_problem else []
    mf = normalize_identifier(row.get("client_mf"))
    if not row.get("client_id"):
        out.append("Document sans client")
    elif not mf:
        out.append("Matricule fiscal du client manquant")
    elif identifier_type(mf) is None:
        out.append(f"Matricule fiscal du client invalide ({row.get('client_mf')}) : "
                   "13 caractères attendus, ex. 1234567AAM000 — catégorie C, M, N ou P, établissement 000 "
                   "(ou CIN à 8 chiffres)")
    return out


def _warnings(row: dict) -> List[str]:
    """Not blocking, but worth knowing before uploading."""
    if row["type"] == "AVOIR" and not row.get("facture_soumise"):
        return [f"La facture d'origine {row.get('facture_numero')} n'est pas encore marquée soumise : "
                "déposez-la avant cet avoir"]
    return []


def _amount_words(amount) -> str:
    try:
        from routes.facture import montant_en_toutes_lettres_fr
        return montant_en_toutes_lettres_fr(float(amount or 0))
    except Exception:
        return ""


def _lines(db, row: dict) -> List[dict]:
    if row["type"] == "AVOIR":
        return q(db, """
            SELECT l.designation, l.unite, l.quantite, l.prix_unitaire_ht, l.remise_pct, l.montant_ht,
                   l.taux_tva, l.montant_fodec, l.montant_tva, p.code
            FROM avoir_lignes l LEFT JOIN produits p ON p.id = l.produit_id
            WHERE l.avoir_id = %s ORDER BY l.id""", (row["id"],)) or []
    return q(db, """
        SELECT l.designation, l.unite, l.quantite, l.prix_unitaire_ht, l.remise_pct, l.montant_ht,
               l.taux_tva, l.montant_fodec, l.montant_tva, p.code
        FROM facture_lignes l LEFT JOIN produits p ON p.id = l.produit_id
        WHERE l.facture_id = %s ORDER BY l.id""", (row["id"],)) or []


def _xml_for(db, row: dict, cfg: dict) -> bytes:
    lignes = _lines(db, row)
    if not lignes:  # very old documents without lines: one line carrying the totals
        ht, fo = float(row["montant_ht"] or 0), float(row["montant_fodec"] or 0)
        lignes = [{"designation": f"{'Avoir' if row['type'] == 'AVOIR' else 'Facture'} {row['numero']}",
                   "unite": "UNIT", "quantite": 1, "prix_unitaire_ht": row["montant_ht"], "remise_pct": 0,
                   "montant_ht": row["montant_ht"],
                   "taux_tva": float(row["montant_tva"] or 0) * 100 / (ht + fo) if ht else 0,
                   "montant_fodec": row["montant_fodec"], "montant_tva": row["montant_tva"], "code": None}]
    doc = {"numero": row["numero"], "date_facture": row["date_doc"], "date_echeance": row.get("date_echeance"),
           "montant_ht": row["montant_ht"], "montant_fodec": row["montant_fodec"], "montant_tva": row["montant_tva"],
           "timbre": row["timbre"], "montant_ttc": row["montant_ttc"]}
    if row["type"] == "AVOIR":
        doc["avoir_de"] = {"numero": row["facture_numero"], "date": row["facture_date"]}
    else:
        # Down-payment invoices deducted on this invoice
        doc["references"] = [{"numero": r["numero"], "date": r["date_facture"]} for r in (q(db, """
            SELECT DISTINCT a.id, a.numero, a.date_facture FROM facture_lignes l JOIN factures a ON a.id = l.acompte_facture_id
            WHERE l.facture_id = %s ORDER BY a.id""", (row["id"],)) or [])]
    buyer = {"identifier": normalize_identifier(row.get("client_mf")), "nom": row.get("client_nom"),
             "adresse": row.get("client_adresse") or "", "ville": row.get("client_ville") or ""}
    xml = build_teif(doc, lignes, _seller(cfg), buyer, _amount_words(row.get("montant_ttc")))
    errors = validate(xml)
    if errors:
        raise HTTPException(422, f"Fichier TEIF de {row['numero']} refusé par le schéma TTN : " + " ; ".join(errors[:3]))
    return xml


def _signer(db):
    """The stored certificate ready to sign, None when there is none. A certificate that is
    there but cannot sign (expired, unreadable) stops the export: a file signed by nobody
    when the user expects it signed would only be refused later by TTN."""
    try:
        return certificat.signer(db)
    except CertificateError as e:
        raise HTTPException(409, f"Signature impossible : {e}. Remplacez ou retirez le certificat dans Paramètres.")


def _signed(xml: bytes, signer, numero: str) -> bytes:
    if not signer:
        return xml
    key, cert, chain, role = signer
    out = sign_teif(xml, key, cert, chain, role)
    errors = validate_signed(out)
    ok, sig_errors = verify(out)
    if errors or not ok:
        raise HTTPException(422, f"Signature de {numero} invalide : " + " ; ".join((errors + sig_errors)[:3]))
    return out


def _filename(numero: str) -> str:
    return "TEIF_" + "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in numero) + ".xml"


def _load(db, ids: Optional[List[int]], avoir_ids: Optional[List[int]] = None) -> List[dict]:
    ids, avoir_ids = list(set(ids or [])), list(set(avoir_ids or []))
    if not ids and not avoir_ids:
        raise HTTPException(400, "Aucun document sélectionné")
    rows = []
    if ids:
        found = q(db, _FACTURES_SQL + " AND f.id = ANY(%s)", (ids,)) or []
        if len(found) != len(ids):
            raise HTTPException(400, "Seules les factures émises (ni brouillon, ni annulée) peuvent être exportées")
        rows += found
    if avoir_ids:
        found = q(db, _AVOIRS_SQL + " AND a.id = ANY(%s)", (avoir_ids,)) or []
        if len(found) != len(avoir_ids):
            raise HTTPException(400, "Seuls les avoirs valides (non annulés) peuvent être exportés")
        rows += found
    return sorted(rows, key=lambda r: (str(r["date_doc"]), r["type"] != "FACTURE", r["numero"]))


def _mark_generated(db, rows: List[dict]):
    for typ, table in _TABLE.items():
        ids = [r["id"] for r in rows if r["type"] == typ]
        if ids:
            exe(db, f"UPDATE {table} SET efacture_genere_at = CURRENT_TIMESTAMP WHERE id = ANY(%s)", (ids,))


def _single(db, row: dict):
    cfg = get_all_settings(db)
    probs = _problems(row, _seller_problem(_seller(cfg)))
    if probs:
        raise HTTPException(400, f"{row['numero']} : " + " ; ".join(probs))
    xml = _signed(_xml_for(db, row, cfg), _signer(db), row["numero"])
    _mark_generated(db, [row])
    return Response(content=xml, media_type="application/xml",
                    headers={"Content-Disposition": f'attachment; filename="{_filename(row["numero"])}"'})


@router.get("", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_efactures(statut: str = "a_soumettre", type: str = "toutes", du: Optional[str] = None,
                   au: Optional[str] = None, db=Depends(get_db)):
    """statut: a_soumettre | soumises | toutes. type: toutes | FACTURE | AVOIR.
    Counters cover every document of the period (both types)."""
    rows = []
    for sql, col in ((_FACTURES_SQL, "f.date_facture"), (_AVOIRS_SQL, "a.date_avoir")):
        params = []
        if du:
            sql += f" AND {col} >= %s"
            params.append(du)
        if au:
            sql += f" AND {col} <= %s"
            params.append(au)
        rows += serialize(q(db, sql, tuple(params)) or [])
    rows.sort(key=lambda r: (str(r["date_doc"]), r["numero"]), reverse=True)
    seller_problem = _seller_problem(_seller(get_all_settings(db)))
    counts = {"a_soumettre": 0, "soumises": 0, "bloquees": 0, "toutes": len(rows),
              "factures": sum(r["type"] == "FACTURE" for r in rows), "avoirs": sum(r["type"] == "AVOIR" for r in rows)}
    out = []
    for r in rows:
        r["problemes"] = _problems(r, seller_problem)
        r["avertissements"] = [] if r.get("efacture_soumise") else _warnings(r)
        if r.get("efacture_soumise"):
            counts["soumises"] += 1
        else:
            counts["a_soumettre"] += 1
            if r["problemes"]:
                counts["bloquees"] += 1
        if type in ("FACTURE", "AVOIR") and r["type"] != type:
            continue
        if statut == "toutes" or (statut == "soumises") == bool(r.get("efacture_soumise")):
            out.append(r)
    ttn = ttn_store.status(db)
    return {"documents": out, "counts": counts, "societe_probleme": seller_problem,
            "signature": serialize(_signature_summary(db)),
            "ttn": {"configure": ttn.get("configure", False), "environnement": ttn.get("environnement")}}


def _signature_summary(db) -> dict:
    st = certificat.status(db)
    keep = ("configure", "titulaire", "valide_au", "probleme")
    return {k: st.get(k) for k in keep}


@router.get("/certificat", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def get_certificat(db=Depends(get_db)):
    return serialize(certificat.status(db))


@router.post("/certificat")
async def import_certificat(request: Request, fichier: UploadFile = File(...), mot_de_passe: str = Form(""),
                           role: str = Form("CEO"), user=Depends(require_admin), db=Depends(get_db)):
    data = await fichier.read(certificat.MAX_P12_BYTES + 1)
    try:
        st = certificat.save(db, data, mot_de_passe, role, user.get("id"))
    except CertificateError as e:
        raise HTTPException(400, str(e))
    _log_certificat(db, request, user, "EFACTURE_CERTIFICAT_IMPORTE",
                    f"Certificat de signature importé : {st.get('titulaire')} (n° {st.get('numero_serie')}, "
                    f"valide jusqu'au {str(st.get('valide_au'))[:10]})")
    return serialize(st)


@router.delete("/certificat")
def delete_certificat(request: Request, user=Depends(require_admin), db=Depends(get_db)):
    st = certificat.status(db)
    if not st.get("configure"):
        raise HTTPException(404, "Aucun certificat enregistré")
    certificat.delete(db)
    _log_certificat(db, request, user, "EFACTURE_CERTIFICAT_RETIRE",
                    f"Certificat de signature retiré : {st.get('titulaire')} (n° {st.get('numero_serie')})")
    return {"ok": True}


def _log_certificat(db, request: Request, user: dict, action: str, summary: str):
    log_activity(db, action=action, entity_type="EFACTURE", entity_id=None, entity_numero="CERTIFICAT",
                 user_id=user.get("id"), user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 user_role=user.get("role"), ip_address=request.client.host if request.client else None,
                 changes_summary=summary[:400], application_module="EFACTURE")


@router.get("/{facture_id}/xml", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def facture_xml(facture_id: int, db=Depends(get_db)):
    return _single(db, _load(db, [facture_id])[0])


@router.get("/avoirs/{avoir_id}/xml", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def avoir_xml(avoir_id: int, db=Depends(get_db)):
    return _single(db, _load(db, [], [avoir_id])[0])


class ExportBody(BaseModel):
    ids: List[int] = []
    avoir_ids: List[int] = []


@router.post("/export", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def export_zip(body: ExportBody, db=Depends(get_db)):
    rows = _load(db, body.ids, body.avoir_ids)
    cfg = get_all_settings(db)
    seller_problem = _seller_problem(_seller(cfg))
    blocked = [f"{r['numero']} : {' ; '.join(p)}" for r in rows if (p := _problems(r, seller_problem))]
    if blocked:
        raise HTTPException(400, "Documents à corriger avant export — " + " | ".join(blocked[:10])
                            + (f" (+{len(blocked) - 10})" if len(blocked) > 10 else ""))
    signer = _signer(db)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for r in rows:
            z.writestr(_filename(r["numero"]), _signed(_xml_for(db, r, cfg), signer, r["numero"]))
    _mark_generated(db, rows)
    buf.seek(0)
    name = f"TEIF_{datetime.now().strftime('%Y%m%d_%H%M')}_{len(rows)}_documents.zip"
    return StreamingResponse(buf, media_type="application/zip",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


class StatutBody(BaseModel):
    ids: List[int] = []
    avoir_ids: List[int] = []
    soumise: bool
    reference: Optional[str] = None


@router.put("/statut", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def set_statut(body: StatutBody, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    rows = _load(db, body.ids, body.avoir_ids)
    if not body.soumise:
        locked = [r["numero"] for r in rows if r.get("efacture_ttn_statut") in TTN_IN_PROGRESS]
        if locked:
            raise HTTPException(409, "Déjà envoyé à TTN (validé ou en cours de traitement), ne peut pas être remis "
                                     "à soumettre : " + ", ".join(locked))
    ref = (body.reference or "").strip()[:100] or None
    for typ, table in _TABLE.items():
        ids = [r["id"] for r in rows if r["type"] == typ]
        if not ids:
            continue
        if body.soumise:
            exe(db, f"""UPDATE {table} SET efacture_soumise = TRUE, efacture_soumise_at = CURRENT_TIMESTAMP,
                           efacture_soumise_par = %s, efacture_reference = COALESCE(%s, efacture_reference)
                       WHERE id = ANY(%s)""", (user.get("id"), ref, ids))
        else:
            exe(db, f"""UPDATE {table} SET efacture_soumise = FALSE, efacture_soumise_at = NULL,
                           efacture_soumise_par = NULL, efacture_reference = NULL
                       WHERE id = ANY(%s)""", (ids,))
    numeros = ", ".join(r["numero"] for r in rows)
    one = rows[0] if len(rows) == 1 else None
    log_activity(
        db, action="EFACTURE_SOUMISE" if body.soumise else "EFACTURE_NON_SOUMISE",
        entity_type=one["type"] if one else "EFACTURE", entity_id=one["id"] if one else None,
        entity_numero=numeros[:100],
        user_id=user.get("id"), user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        user_role=user.get("role"), ip_address=request.client.host if request.client else None,
        changes_summary=((f"E-Facture marquée soumise{f' (réf. {ref})' if ref else ''}" if body.soumise
                          else "E-Facture remise à soumettre") + f" : {numeros}")[:400],
        application_module="EFACTURE",
    )
    return {"ok": True, "count": len(rows), "soumise": body.soumise}


# ── Direct sending to TTN (El Fatoora web service) ──────────────────────
TTN_BATCH_MAX = 20
TTN_IN_PROGRESS = ("ENVOI", "DEPOSEE", "ACCEPTEE")
TTN_RESENDABLE = ("REJETEE", "ERREUR")


def _ttn_config(db, cfg: dict):
    try:
        conf = ttn_store.config(db, cfg.get("societe_mf"))
    except ttn_store.TtnConfigError as e:
        raise HTTPException(409, str(e))
    if conf is None:
        raise HTTPException(409, "Connexion TTN non configurée : un administrateur la renseigne dans Paramètres")
    return conf


def _stale(row: dict) -> bool:
    """An ENVOI left behind by an interrupted sending (older than TTN_STALE_MIN minutes,
    measured by the database clock)."""
    return bool(row.get("efacture_ttn_interrompu"))


def _claim(db, row: dict) -> bool:
    """Take the document for sending, atomically: two clicks or two users at once never
    both send it. False when it is already being sent, deposited, accepted or submitted."""
    n = exe(db, f"""UPDATE {_TABLE[row['type']]} SET efacture_ttn_statut = 'ENVOI', efacture_ttn_maj_at = CURRENT_TIMESTAMP
                    WHERE id = %s AND NOT COALESCE(efacture_soumise, FALSE)
                      AND (efacture_ttn_statut IS NULL OR efacture_ttn_statut IN ('REJETEE', 'ERREUR')
                           OR (efacture_ttn_statut = 'ENVOI'
                               AND efacture_ttn_maj_at < CURRENT_TIMESTAMP - make_interval(mins => %s)))""",
            (row["id"], TTN_STALE_MIN))
    return bool(n)


def _held_by_ttn(conf, row: dict):
    """A deposit of this document that TTN accepted or is still processing (not a rejected
    one), or None."""
    for d in consult_efact(conf, row["numero"]):
        if d.reference or not d.rejets:
            return d
    return None


def _ttn_update(db, row: dict, **cols):
    sets = ", ".join(f"efacture_ttn_{k} = %s" for k in cols) + ", efacture_ttn_maj_at = CURRENT_TIMESTAMP"
    exe(db, f"UPDATE {_TABLE[row['type']]} SET {sets} WHERE id = %s", (*cols.values(), row["id"]))


def _ttn_follow(db, conf, row: dict, user: dict, previous_id: Optional[str] = None) -> dict:
    """Ask TTN what became of the document and record it. Returns {statut, message, reference}.
    `previous_id`: the deposit of an earlier attempt (rejected), never taken for the new one."""
    try:
        depots = consult_efact(conf, row["numero"])
    except TtnError as e:
        return {"statut": "DEPOSEE", "message": f"Déposée ; statut TTN pas encore disponible ({e})"}
    depots = [d for d in depots if not (previous_id and d.id == previous_id)]
    if row.get("efacture_ttn_id"):
        # TTN gave this deposit's id: only that deposit speaks for it (never an older one
        # of the same number, e.g. sent by hand on the portal or rejected earlier)
        depot = next((d for d in depots if d.id == row["efacture_ttn_id"]), None)
    else:
        depot = depots[0] if depots else None
    if depot is None:
        _ttn_update(db, row, statut="DEPOSEE", message="En cours de traitement par TTN")
        return {"statut": "DEPOSEE", "message": "En cours de traitement par TTN"}
    if depot.reference:
        _ttn_update(db, row, statut="ACCEPTEE", message=None, id=depot.id or row.get("efacture_ttn_id"),
                    xml=depot.xml_ttn or None)
        exe(db, f"""UPDATE {_TABLE[row['type']]} SET efacture_soumise = TRUE, efacture_soumise_at = CURRENT_TIMESTAMP,
                       efacture_soumise_par = %s, efacture_reference = %s WHERE id = %s""",
            (user.get("id"), depot.reference[:100], row["id"]))
        return {"statut": "ACCEPTEE", "reference": depot.reference}
    if depot.rejets:
        msg = " ; ".join(depot.rejets)[:2000]
        _ttn_update(db, row, statut="REJETEE", message=msg, id=depot.id or row.get("efacture_ttn_id"))
        return {"statut": "REJETEE", "message": msg}
    _ttn_update(db, row, statut="DEPOSEE", message="En cours de traitement par TTN", id=depot.id or row.get("efacture_ttn_id"))
    return {"statut": "DEPOSEE", "message": "En cours de traitement par TTN"}


def _log_ttn(db, request: Request, user: dict, rows: List[dict], summary: str):
    one = rows[0] if len(rows) == 1 else None
    log_activity(db, action="EFACTURE_TTN", entity_type=one["type"] if one else "EFACTURE",
                 entity_id=one["id"] if one else None, entity_numero=", ".join(r["numero"] for r in rows)[:100],
                 user_id=user.get("id"), user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 user_role=user.get("role"), ip_address=request.client.host if request.client else None,
                 changes_summary=summary[:400], application_module="EFACTURE")


def _summary(results: List[dict]) -> dict:
    counts = {}
    for r in results:
        counts[r["statut"]] = counts.get(r["statut"], 0) + 1
    return counts


@router.get("/ttn", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def get_ttn(db=Depends(get_db)):
    return serialize(ttn_store.status(db))


class TtnBody(BaseModel):
    environnement: str = "TEST"
    url: str = ""
    login: str
    mot_de_passe: Optional[str] = None
    matricule: Optional[str] = None


@router.put("/ttn")
def put_ttn(body: TtnBody, request: Request, user=Depends(require_admin), db=Depends(get_db)):
    try:
        st = ttn_store.save(db, body.environnement, body.url, body.login, body.mot_de_passe, body.matricule, user.get("id"))
    except ttn_store.TtnConfigError as e:
        raise HTTPException(400, str(e))
    _log_certificat(db, request, user, "EFACTURE_TTN_CONFIG",
                    f"Connexion TTN enregistrée : {st['environnement']}, {st['url']}, identifiant {st['login']}")
    return serialize(st)


@router.delete("/ttn")
def delete_ttn(request: Request, user=Depends(require_admin), db=Depends(get_db)):
    if not ttn_store.status(db).get("configure"):
        raise HTTPException(404, "Aucune connexion TTN enregistrée")
    ttn_store.delete(db)
    _log_certificat(db, request, user, "EFACTURE_TTN_CONFIG", "Connexion TTN retirée")
    return {"ok": True}


@router.post("/ttn/tester")
def test_ttn(user=Depends(require_admin), db=Depends(get_db)):
    conf = _ttn_config(db, get_all_settings(db))
    try:
        check_connection(conf)
    except TtnError as e:
        return {"ok": False, "message": str(e)}
    return {"ok": True, "message": "Connexion à TTN réussie"}


@router.post("/ttn/envoyer", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def send_ttn(body: ExportBody, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    rows = _load(db, body.ids, body.avoir_ids)
    if len(rows) > TTN_BATCH_MAX:
        raise HTTPException(400, f"{TTN_BATCH_MAX} documents au plus par envoi")
    cfg = get_all_settings(db)
    conf = _ttn_config(db, cfg)
    signer = _signer(db)
    if not signer:
        raise HTTPException(409, "TTN n'accepte que des fichiers signés : importez d'abord le certificat de signature dans Paramètres")
    seller_problem = _seller_problem(_seller(cfg))
    results, stopped = [], None
    for r in rows:
        res = {"type": r["type"], "id": r["id"], "numero": r["numero"]}
        if stopped:
            results.append({**res, "statut": "NON_ENVOYEE", "message": stopped})
            continue
        if r.get("efacture_soumise") or (r.get("efacture_ttn_statut") in TTN_IN_PROGRESS
                                         and not _stale(r)):
            results.append({**res, "statut": "IGNOREE", "message": "Déjà envoyée à TTN ou marquée soumise"})
            continue
        probs = _problems(r, seller_problem)
        if probs:
            results.append({**res, "statut": "BLOQUEE", "message": " ; ".join(probs)})
            continue
        try:
            xml = _signed(_xml_for(db, r, cfg), signer, r["numero"])
        except HTTPException as e:
            results.append({**res, "statut": "BLOQUEE", "message": str(e.detail)})
            continue
        before = r.get("efacture_ttn_statut")
        if not _claim(db, r):
            # another user (or a double click) is sending it right now
            results.append({**res, "statut": "IGNOREE", "message": "Déjà en cours d'envoi à TTN"})
            continue
        if before in ("ERREUR", "ENVOI"):
            # The last attempt may have reached TTN although no answer came back (time-out):
            # what TTN already holds is adopted instead of filing the invoice twice.
            try:
                held = _held_by_ttn(conf, r)
            except TtnError as e:
                _ttn_update(db, r, statut="ERREUR", message=str(e)[:2000])
                results.append({**res, "statut": "ERREUR", "message": str(e)})
                stopped = "Envoi interrompu après l'erreur précédente"
                continue
            if held:
                r["efacture_ttn_id"] = held.id or None
                _ttn_update(db, r, statut="DEPOSEE", message=None, id=r["efacture_ttn_id"])
                results.append({**res, **_ttn_follow(db, conf, r, user)})
                continue
        try:
            answer = save_efact(conf, xml)
        except TtnError as e:
            _ttn_update(db, r, statut="ERREUR", message=str(e)[:2000])
            results.append({**res, "statut": "ERREUR", "message": str(e)})
            stopped = "Envoi interrompu après l'erreur précédente"
            continue
        dep_id = answer if answer.isdigit() else None
        previous_id = r.get("efacture_ttn_id")
        exe(db, f"""UPDATE {_TABLE[r['type']]} SET efacture_ttn_statut = 'DEPOSEE', efacture_ttn_message = NULL,
                       efacture_ttn_id = %s, efacture_ttn_envoye_at = CURRENT_TIMESTAMP, efacture_ttn_maj_at = CURRENT_TIMESTAMP,
                       efacture_genere_at = CURRENT_TIMESTAMP WHERE id = %s""", (dep_id, r["id"]))
        r["efacture_ttn_id"] = dep_id
        results.append({**res, **_ttn_follow(db, conf, r, user, previous_id if previous_id != dep_id else None)})
    counts = _summary(results)
    _log_ttn(db, request, user, rows, "Envoi à TTN : " + ", ".join(f"{k} {v}" for k, v in counts.items()))
    return {"resultats": results, "compte": counts}


@router.post("/ttn/actualiser", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def refresh_ttn(body: ExportBody, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    rows = _load(db, body.ids, body.avoir_ids)
    if len(rows) > TTN_BATCH_MAX:
        raise HTTPException(400, f"{TTN_BATCH_MAX} documents au plus par actualisation")
    conf = _ttn_config(db, get_all_settings(db))
    results = []
    for r in rows:
        res = {"type": r["type"], "id": r["id"], "numero": r["numero"]}
        if r.get("efacture_ttn_statut") not in ("DEPOSEE", "ENVOI"):
            results.append({**res, "statut": r.get("efacture_ttn_statut") or "NON_ENVOYEE",
                            "message": "Pas en cours de traitement chez TTN"})
            continue
        if r.get("efacture_ttn_statut") == "ENVOI":
            # Still being sent (or interrupted): it only becomes « deposited » once TTN holds it,
            # otherwise it could never be sent again
            try:
                held = _held_by_ttn(conf, r)
            except TtnError as e:
                results.append({**res, "statut": "ENVOI", "message": f"Statut TTN pas encore disponible ({e})"})
                continue
            if not held:
                results.append({**res, "statut": "ENVOI", "message": "Envoi en cours : TTN n'a encore rien reçu"})
                continue
            r["efacture_ttn_id"] = held.id or None
        results.append({**res, **_ttn_follow(db, conf, r, user)})
    counts = _summary(results)
    _log_ttn(db, request, user, rows, "Statut TTN actualisé : " + ", ".join(f"{k} {v}" for k, v in counts.items()))
    return {"resultats": results, "compte": counts}
