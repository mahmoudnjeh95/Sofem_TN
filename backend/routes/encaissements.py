"""
Encaissements — unified incoming customer payments with allocation (lettrage).

SAP FI-AR style: one payment (any method: VIREMENT, CHEQUE, ESPECES, TRAITE)
can be cleared against one or many open invoices; an invoice can be cleared by
many payments; the unallocated remainder of a payment is an "avance" (customer
credit / payment on account) that can be allocated to invoices later.

Invoice paid amounts are recomputed via tresorerie._recompute_facture_paid,
which already sums chèques + lettres + espèces + these allocations.
"""
import logging
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize, log_activity, atomic
from validation import num
from auth import require_roles_decorator, get_current_user
from routes.tresorerie import _recompute_facture_paid, check_not_refunded
from safe import swallow_audit

logger = logging.getLogger("sofem-encaissements")
router = APIRouter(prefix="/api/encaissements", tags=["encaissements"])

FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
METHODES = {"VIREMENT", "CHEQUE", "ESPECES", "TRAITE"}
EPS = 0.001

# Cheques / bills (traites) already allocated to the invoice and not yet cashed: they
# cover the balance, so they cannot be allocated a second time. `f` is the invoice alias.
PENDING_SQL = """(SELECT COALESCE(SUM(a.montant_affecte),0)
                  FROM encaissement_affectations a JOIN encaissements e ON e.id = a.encaissement_id
                  WHERE a.facture_id = f.id AND e.statut = 'EN_ATTENTE' AND e.rapproche IS NOT TRUE)"""
PENDING_NUMEROS_SQL = """(SELECT string_agg(DISTINCT e.numero || COALESCE(' (' || e.methode || ')', ''), ', ')
                          FROM encaissement_affectations a JOIN encaissements e ON e.id = a.encaissement_id
                          WHERE a.facture_id = f.id AND e.statut = 'EN_ATTENTE' AND e.rapproche IS NOT TRUE)"""


def _list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    if isinstance(rows, dict):
        return [rows]
    return rows if isinstance(rows, list) else []


def _mirror_to_tresorerie(db, enc_id, methode, enc):
    """Create a chèque/lettre row in Trésorerie that mirrors a unified payment.
    facture_id is left NULL (allocation carries the paid amount); the numero is
    the unique ENC- number so there is no collision."""
    try:
        montant = enc["montant"]
        client_id = enc.get("client_id")
        date_recu = enc.get("date_paiement")
        echeance = enc.get("date_echeance")
        banque = enc.get("banque")
        reference = (enc.get("reference") or "").strip()
        # Display the real chèque/traite number as N°/REF in Trésorerie; fall back
        # to the internal ENC number only when no reference was given. The link to
        # the payment is the encaissement_id FK, not the number.
        table = "cheques" if methode == "CHEQUE" else "lettres_change"
        mirror_numero = reference or enc["numero"]
        if reference:
            dup = q(db, f"SELECT 1 FROM {table} WHERE numero=%s", (reference,), fetch_one=True)
            if dup:
                mirror_numero = f"{reference}-{enc_id}"
        # Created pending ('A_SOUMETTRE') — does not count toward the invoice until
        # confirmed (Reçu/Encaissé) in Trésorerie or rapproché in Créances.
        if methode == "CHEQUE":
            exe(db, """INSERT INTO cheques (numero, banque, montant, devise, client_id, facture_id,
                          date_recu, date_echeance, notes, statut, encaissement_id)
                       VALUES (%s,%s,%s,%s,%s,NULL,%s,%s,%s,'A_SOUMETTRE',%s)""",
                (mirror_numero, banque, montant, enc.get("devise", "TND"), client_id,
                 date_recu, echeance, enc.get("notes"), enc_id))
        elif methode == "TRAITE":
            exe(db, """INSERT INTO lettres_change (numero, montant, devise, banque,
                          client_id, facture_id, destination_type, date_recu, date_echeance, notes, statut, encaissement_id)
                       VALUES (%s,%s,%s,%s,%s,NULL,'BANK',%s,%s,%s,'A_SOUMETTRE',%s)""",
                (mirror_numero, montant, enc.get("devise", "TND"), banque,
                 client_id, date_recu, echeance, enc.get("notes"), enc_id))
    except Exception as e:
        logger.warning(f"Mirror to trésorerie failed for encaissement {enc_id}: {e}")


def _next_enc_numero(db, day=None):
    """Next ENC-YYYY-NNN for the payment's year. The advisory lock (held until the
    transaction ends) makes simultaneous payments wait instead of taking the same number."""
    year = _year_of(day)
    q(db, "SELECT pg_advisory_xact_lock(hashtext(%s))", (f"numero:ENC:{year}",), fetch_one=True)
    nrow = q(db, """SELECT COALESCE(MAX(CAST(SPLIT_PART(numero,'-',3) AS INTEGER)),0)+1 AS n
                    FROM encaissements WHERE numero LIKE %s""", (f"ENC-{year}-%",), fetch_one=True)
    return f"ENC-{year}-{int((nrow or {}).get('n') or 1):03d}"


def _year_of(day):
    if day is None:
        return datetime.now().year
    if isinstance(day, str):
        try:
            return int(day[:4])
        except ValueError:
            return datetime.now().year
    return day.year


# Allowed status changes. REFUSE (bounced) and ANNULE are final: a bounced cheque is
# replaced by a new payment, never "un-bounced".
STATUT_TRANSITIONS = {
    "EN_ATTENTE": {"RECU", "ENCAISSE", "REFUSE", "ANNULE"},
    "RECU": {"ENCAISSE", "REFUSE", "ANNULE"},
    "ENCAISSE": {"REFUSE"},
    "REFUSE": set(),
    "ANNULE": set(),
}


def _check_duplicate_instrument(db, client_id, methode, reference, banque, confirmed=False):
    """A cheque or bill number already recorded for this customer (and bank) is most likely
    a double entry: refuse (409) unless the user confirms it is a different instrument. One
    that bounced or was cancelled can be presented again: that is a new payment."""
    ref = (reference or "").strip()
    if confirmed or methode not in ("CHEQUE", "TRAITE") or not ref:
        return
    dup = q(db, """SELECT numero FROM encaissements
                   WHERE methode=%s AND upper(regexp_replace(COALESCE(reference,''), '\\s', '', 'g'))
                                        = upper(regexp_replace(%s, '\\s', '', 'g'))
                     AND COALESCE(client_id,0)=COALESCE(%s,0)
                     AND upper(COALESCE(banque,'')) = upper(COALESCE(%s,''))
                     AND statut NOT IN ('ANNULE','REFUSE')
                   ORDER BY id LIMIT 1""", (methode, ref, client_id, banque or ""), fetch_one=True)
    if dup:
        kind = "Chèque" if methode == "CHEQUE" else "Traite"
        raise HTTPException(409, f"{kind} n° {ref}{' (' + banque + ')' if banque else ''} déjà enregistré "
                                 f"({dup['numero']}) — doublon ?")


def _create_one_payment(db, user, client_id, date_paiement, ligne):
    """Insert one payment instrument (no allocations) and mirror it. Returns the
    encaissement row + whether it counts immediately (virement/espèces)."""
    methode = (ligne.get("methode") or "VIREMENT").upper()
    if methode not in METHODES:
        raise HTTPException(400, f"Méthode invalide: {methode}")
    try:
        montant = round(float(ligne.get("montant") or 0), 3)
    except (TypeError, ValueError):
        montant = 0
    if montant <= 0:
        raise HTTPException(400, "Montant de ligne invalide")
    statut = "EN_ATTENTE" if methode in ("CHEQUE", "TRAITE") else "RECU"
    _check_duplicate_instrument(db, client_id, methode, ligne.get("reference"), ligne.get("banque"),
                                bool(ligne.get("confirmer_doublon")))
    numero = _next_enc_numero(db, date_paiement)
    enc = q(db, """
        INSERT INTO encaissements (numero, methode, montant, devise, client_id, date_paiement,
            date_echeance, banque, reference, statut, notes, created_by, compte_id)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *
    """, (numero, methode, montant, ligne.get("devise", "TND"), client_id, date_paiement,
          ligne.get("echeance") or None, ligne.get("banque"), ligne.get("reference"),
          statut, ligne.get("notes"), user.get("id"), ligne.get("compte_id") or None), fetch_one=True)
    _mirror_to_tresorerie(db, enc["id"], methode, enc)
    return enc, (statut != "EN_ATTENTE")


def check_date_reception(db, jour=None):
    """The day a planned payment is received (default: today): open period, not in the future."""
    from routes.tresorerie_comptes import check_not_future, check_periode
    jour = str(jour)[:10] if jour else datetime.now().date().isoformat()
    try:
        datetime.strptime(jour, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(400, "Date de réception invalide")
    check_periode(db, jour, "L'encaissement")
    check_not_future(jour, "L'encaissement")
    return jour


def _audit(db, user, action, enc_id, numero, summary):
    """ISO 9001 audit trail for a payment movement."""
    try:
        log_activity(db, action=action, entity_type="ENCAISSEMENT", entity_id=enc_id,
                     entity_numero=numero, user_id=(user or {}).get("id"),
                     user_nom=f"{(user or {}).get('prenom','')} {(user or {}).get('nom','')}".strip(),
                     user_role=(user or {}).get("role"), changes_summary=summary)
    except Exception:
        swallow_audit()


def _clean_affectations(affectations):
    """Normalise [{facture_id, montant_affecte}] → list of (id, amount), one entry
    per invoice. Malformed rows are a 400 (they used to be skipped silently, so the
    money silently became an advance)."""
    if affectations is None:
        return [], 0.0
    if not isinstance(affectations, list):
        raise HTTPException(400, "affectations : liste attendue")
    per_invoice = {}
    for i, a in enumerate(affectations, start=1):
        if not isinstance(a, dict):
            raise HTTPException(400, f"Affectation {i} : format invalide")
        try:
            fid = int(a.get("facture_id"))
        except (TypeError, ValueError):
            raise HTTPException(400, f"Affectation {i} : facture_id manquant ou invalide")
        if "montant_affecte" not in a:
            raise HTTPException(400, f"Affectation {i} : champ montant_affecte manquant")
        m = round(num(a.get("montant_affecte"), f"Affectation {i} — montant", default=0.0, min_value=0), 3)
        if m > 0:
            per_invoice[fid] = round(per_invoice.get(fid, 0.0) + m, 3)
    out = list(per_invoice.items())
    return out, round(sum(m for _, m in out), 3)


def _check_affectations(db, affectations, client_id):
    """Each allocation must target a live invoice of THIS client and fit in what is
    still owed on it (TTC − settled − allocations still pending). Invoice rows are
    locked so two simultaneous payments cannot both fill the same balance."""
    for fid, m in affectations:
        f = q(db, """SELECT id, numero, client_id, statut, montant_ttc, montant_paye
                     FROM factures WHERE id=%s FOR UPDATE""", (fid,), fetch_one=True)
        if not f:
            raise HTTPException(400, f"Facture {fid} introuvable")
        if f["statut"] in ("ANNULEE", "BROUILLON"):
            raise HTTPException(400, f"Facture {f['numero']} : impossible d'affecter un paiement "
                                     f"à une facture {'annulée' if f['statut'] == 'ANNULEE' else 'brouillon'}")
        if client_id and f.get("client_id") and int(f["client_id"]) != int(client_id):
            raise HTTPException(400, f"Facture {f['numero']} : elle appartient à un autre client")
        pending = q(db, f"""SELECT {PENDING_SQL} AS s, {PENDING_NUMEROS_SQL} AS numeros
                            FROM factures f WHERE f.id=%s""", (fid,), fetch_one=True) or {}
        en_attente = round(float(pending.get("s") or 0), 3)
        reste = round(float(f.get("montant_ttc") or 0) - float(f.get("montant_paye") or 0) - en_attente, 3)
        if m - reste > EPS:
            msg = (f"Facture {f['numero']} : affectation {m:.3f} supérieure au reste dû "
                   f"({max(reste, 0):.3f} TND)")
            if en_attente > EPS:
                msg += (f". {en_attente:.3f} TND sont déjà couverts par un paiement en attente d'encaissement "
                        f"({pending.get('numeros')}) : confirmez-le ou annulez-le dans Encaissements avant "
                        f"d'enregistrer un autre paiement")
            raise HTTPException(400, msg)


@router.get("", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_encaissements(client_id: int = None, methode: str = None, statut: str = None,
                       rapproche: bool = None, avances_only: bool = False, db=Depends(get_db)):
    """List payments with their allocated total and remaining (avance)."""
    query = """
        SELECT e.*, c.nom AS client_nom,
               COALESCE((SELECT SUM(a.montant_affecte) FROM encaissement_affectations a
                         WHERE a.encaissement_id = e.id), 0) AS montant_affecte,
               e.montant - COALESCE((SELECT SUM(a.montant_affecte) FROM encaissement_affectations a
                         WHERE a.encaissement_id = e.id), 0)
                         - COALESCE((SELECT SUM(r.montant) FROM remboursements_clients r
                         WHERE r.encaissement_id = e.id AND r.statut = 'VALIDE'), 0) AS montant_avance
        FROM encaissements e
        LEFT JOIN clients c ON c.id = e.client_id
        WHERE 1=1
    """
    params = []
    if client_id:
        query += " AND e.client_id=%s"; params.append(client_id)
    if methode:
        query += " AND e.methode=%s"; params.append(methode.upper())
    if statut:
        query += " AND e.statut=%s"; params.append(statut.upper())
    if rapproche is not None:
        query += " AND e.rapproche=%s"; params.append(rapproche)
    query += " ORDER BY e.date_paiement DESC, e.id DESC"
    rows = _list(q(db, query, params))
    if avances_only:
        rows = [r for r in rows if float(r.get("montant_avance") or 0) > EPS
                and (r.get("statut") not in ("REFUSE", "ANNULE"))]
    return rows


@router.get("/open-invoices", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def open_invoices(client_id: int, db=Depends(get_db)):
    """Open (unpaid) invoices for a client — feed for the allocation UI."""
    return _list(q(db, """
        SELECT f.id, f.numero, f.date_facture, f.date_echeance,
               f.montant_ttc, f.montant_paye,
               (f.montant_ttc - f.montant_paye) AS reste,
               """ + PENDING_SQL + """ AS en_attente, """ + PENDING_NUMEROS_SQL + """ AS en_attente_numeros
        FROM factures f
        WHERE f.client_id = %s AND f.statut NOT IN ('ANNULEE','BROUILLON')
          AND (f.montant_ttc - f.montant_paye) > 0.001
        ORDER BY f.date_echeance NULLS LAST, f.id
    """, (client_id,)))


@router.get("/{enc_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def get_encaissement(enc_id: int, db=Depends(get_db)):
    e = q(db, """
        SELECT e.*, c.nom AS client_nom
        FROM encaissements e LEFT JOIN clients c ON c.id = e.client_id
        WHERE e.id=%s
    """, (enc_id,), fetch_one=True)
    if not e:
        raise HTTPException(404, "Encaissement introuvable")
    e = serialize(e)
    e["affectations"] = _list(q(db, """
        SELECT a.id, a.facture_id, a.montant_affecte, f.numero AS facture_numero
        FROM encaissement_affectations a
        LEFT JOIN factures f ON f.id = a.facture_id
        WHERE a.encaissement_id=%s ORDER BY a.id
    """, (enc_id,)))
    allocated = sum(float(x.get("montant_affecte") or 0) for x in e["affectations"])
    rb = q(db, """SELECT COALESCE(SUM(montant),0) AS s FROM remboursements_clients
                  WHERE encaissement_id=%s AND statut='VALIDE'""", (enc_id,), fetch_one=True) or {}
    e["montant_rembourse"] = round(float(rb.get("s") or 0), 3)
    e["montant_affecte"] = round(allocated, 3)
    e["montant_avance"] = round(float(e.get("montant") or 0) - allocated - e["montant_rembourse"], 3)
    return e


@router.post("", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))], status_code=201)
@atomic
def create_encaissement(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Record a payment and allocate it across invoices. Unallocated = avance."""
    methode = (data.get("methode") or "VIREMENT").upper()
    if methode not in METHODES:
        raise HTTPException(400, f"Méthode invalide: {', '.join(sorted(METHODES))}")
    montant = round(num(data.get("montant"), "Montant", required=True, gt=0), 3)

    affectations, total_alloc = _clean_affectations(data.get("affectations"))
    if total_alloc - montant > EPS:
        raise HTTPException(400, f"Le total affecté ({total_alloc}) dépasse le montant ({montant})")

    client_id = data.get("client_id") or None
    _check_affectations(db, affectations, client_id)
    date_paiement = data.get("date_paiement") or datetime.now().date().isoformat()
    from routes.tresorerie_comptes import check_periode
    check_periode(db, date_paiement, "L'encaissement")
    from routes.tresorerie_comptes import check_not_future
    check_not_future(date_paiement, "L'encaissement")
    # Virement/Espèces are immediate cash → counted right away. Chèque/Traite are
    # deferred instruments → pending until confirmed (Reçu/Encaissé) or rapproché.
    statut = (data.get("statut") or ("EN_ATTENTE" if methode in ("CHEQUE", "TRAITE") else "RECU")).upper()

    if statut not in ("EN_ATTENTE", "RECU", "ENCAISSE"):
        raise HTTPException(400, "Statut initial invalide")
    _check_duplicate_instrument(db, client_id, methode, data.get("reference"), data.get("banque"),
                                bool(data.get("confirmer_doublon")))
    numero = _next_enc_numero(db, date_paiement)

    enc = q(db, """
        INSERT INTO encaissements (numero, methode, montant, devise, client_id, date_paiement,
            date_echeance, banque, reference, statut, notes, created_by, compte_id)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *
    """, (numero, methode, montant, data.get("devise", "TND"), client_id, date_paiement,
          (data.get("date_echeance") or None) if methode in ("CHEQUE", "TRAITE") else None, data.get("banque"), data.get("reference"), statut, data.get("notes"), user.get("id"),
          data.get("compte_id") or None),
        fetch_one=True)
    enc_id = enc["id"]
    for fid, m in affectations:
        exe(db, """INSERT INTO encaissement_affectations (encaissement_id, facture_id, montant_affecte)
                   VALUES (%s,%s,%s)""", (enc_id, fid, m))
    for fid, _ in affectations:
        _recompute_facture_paid(db, fid)

    # Mirror cheque/traite into the Trésorerie register so the instrument is
    # visible and manageable there (banking lifecycle). facture_id stays NULL on
    # the mirror so the paid amount is carried by the allocation only (no double
    # count); a REFUSE/ANNULE there syncs back to this payment.
    _mirror_to_tresorerie(db, enc_id, methode, enc)

    uid = user.get("id")
    unom = f"{user.get('prenom','')} {user.get('nom','')}".strip()
    log_activity(db, action="ENCAISSEMENT_CREATE", entity_type="ENCAISSEMENT", entity_id=enc_id,
                 entity_numero=numero, user_id=uid, user_nom=unom, user_role=user.get("role"),
                 changes_summary=f"Encaissement {numero} {methode} {montant} TND — {len(affectations)} facture(s) affectée(s)")
    out = serialize(enc)
    out["montant_affecte"] = total_alloc
    out["montant_avance"] = round(montant - total_alloc, 3)
    return out


@router.post("/batch", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))], status_code=201)
@atomic
def create_batch(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Composite règlement: several instrument lines (avance/espèces + chèque w/
    réf+échéance + virement…), the total lettré across invoices. Allocations are
    drawn from confirmed instruments first (cash/virement), so the amount marked
    paid now reflects confirmed money; chèque/traite portions count once cleared.
    Unallocated total = avance."""
    client_id = data.get("client_id") or None
    date_paiement = data.get("date_paiement") or datetime.now().date().isoformat()
    from routes.tresorerie_comptes import check_periode
    check_periode(db, date_paiement, "Le règlement")
    from routes.tresorerie_comptes import check_not_future
    check_not_future(date_paiement, "Le règlement")
    lignes = [l for l in (data.get("lignes") or []) if l]
    if not lignes:
        raise HTTPException(400, "Au moins une ligne de règlement est requise")

    affectations, total_alloc = _clean_affectations(data.get("affectations"))
    total_recu = round(sum(round(num(l.get("montant"), f"Ligne {i} — montant", required=True, gt=0), 3)
                           for i, l in enumerate(lignes, start=1)), 3)
    if total_alloc - total_recu > EPS:
        raise HTTPException(400, f"Le total affecté ({total_alloc}) dépasse le total reçu ({total_recu})")
    _check_affectations(db, affectations, client_id)

    # Create each instrument; keep confirmed (cash/virement) first for allocation
    created = []  # {enc, remaining, confirmed}
    for l in lignes:
        enc, confirmed = _create_one_payment(db, user, client_id, date_paiement,
                                             dict(l, confirmer_doublon=l.get("confirmer_doublon") or data.get("confirmer_doublon")))
        created.append({"enc": enc, "remaining": float(enc["montant"]), "confirmed": confirmed})
    created.sort(key=lambda x: 0 if x["confirmed"] else 1)

    # Greedy fill: assign each invoice allocation across instruments, confirmed first
    touched = set()
    for fid, amount in affectations:
        need = amount
        for c in created:
            if need <= EPS:
                break
            take = round(min(need, c["remaining"]), 3)
            if take > EPS:
                exe(db, """INSERT INTO encaissement_affectations (encaissement_id, facture_id, montant_affecte)
                           VALUES (%s,%s,%s)""", (c["enc"]["id"], fid, take))
                c["remaining"] = round(c["remaining"] - take, 3)
                need = round(need - take, 3)
                touched.add(fid)
    for fid in touched:
        _recompute_facture_paid(db, fid)

    numeros = [c["enc"]["numero"] for c in created]
    uid = user.get("id")
    unom = f"{user.get('prenom','')} {user.get('nom','')}".strip()
    log_activity(db, action="ENCAISSEMENT_CREATE", entity_type="ENCAISSEMENT",
                 entity_numero=", ".join(numeros), user_id=uid, user_nom=unom, user_role=user.get("role"),
                 changes_summary=f"Règlement {total_recu} TND — {len(lignes)} ligne(s), {len(affectations)} facture(s) affectée(s)")
    return {"ok": True, "numeros": numeros, "total_recu": total_recu,
            "montant_affecte": total_alloc, "montant_avance": round(total_recu - total_alloc, 3)}


@router.post("/{enc_id}/affecter", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
@atomic
def affecter_encaissement(enc_id: int, data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Allocate (more of) an existing payment's remaining amount to invoices (lettrage d'une avance)."""
    enc = q(db, "SELECT id, montant, client_id, statut FROM encaissements WHERE id=%s FOR UPDATE",
            (enc_id,), fetch_one=True)
    if not enc:
        raise HTTPException(404, "Encaissement introuvable")
    if enc.get("statut") in ("REFUSE", "ANNULE"):
        raise HTTPException(400, "Paiement refusé ou annulé : rien à affecter")
    montant = float(enc.get("montant") or 0)
    already = q(db, "SELECT COALESCE(SUM(montant_affecte),0) AS s FROM encaissement_affectations WHERE encaissement_id=%s",
                (enc_id,), fetch_one=True)
    already = float((already or {}).get("s") or 0)
    rb = q(db, """SELECT COALESCE(SUM(montant),0) AS s FROM remboursements_clients
                  WHERE encaissement_id=%s AND statut='VALIDE'""", (enc_id,), fetch_one=True) or {}
    already += float(rb.get("s") or 0)  # refunded money can't be allocated
    affectations, total_alloc = _clean_affectations(data.get("affectations"))
    if already + total_alloc - montant > EPS:
        raise HTTPException(400, f"Affectation ({already + total_alloc}) dépasse le montant ({montant})")
    _check_affectations(db, affectations, enc.get("client_id"))
    for fid, m in affectations:
        exe(db, """INSERT INTO encaissement_affectations (encaissement_id, facture_id, montant_affecte)
                   VALUES (%s,%s,%s)""", (enc_id, fid, m))
    for fid, _ in affectations:
        _recompute_facture_paid(db, fid)
    _audit(db, user, "ENCAISSEMENT_AFFECT", enc_id, None,
           f"Avance affectée: {total_alloc} TND sur {len(affectations)} facture(s)")
    return {"ok": True, "montant_avance": round(montant - already - total_alloc, 3)}


@router.put("/{enc_id}/statut", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
@atomic
def set_statut(enc_id: int, data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    statut = (data.get("statut") or "").upper()
    if statut not in {"RECU", "ENCAISSE", "REFUSE", "ANNULE"}:
        raise HTTPException(400, "Statut invalide")
    enc = q(db, "SELECT numero, statut, methode, rapproche FROM encaissements WHERE id=%s FOR UPDATE", (enc_id,), fetch_one=True)
    if not enc:
        raise HTTPException(404, "Encaissement introuvable")
    current = (enc.get("statut") or "RECU").upper()
    if statut == current:
        return {"ok": True, "statut": statut}
    if statut not in STATUT_TRANSITIONS.get(current, set()):
        raise HTTPException(409, f"Passage {current} → {statut} impossible"
                                 + (" : saisissez un nouveau règlement" if current in ("REFUSE", "ANNULE") else ""))
    if statut in ("REFUSE", "ANNULE"):
        check_not_refunded(db, enc_id)
    if current == "EN_ATTENTE" and statut in ("RECU", "ENCAISSE") and enc.get("methode") in ("VIREMENT", "ESPECES") \
            and not enc.get("rapproche"):
        # A planned transfer / cash instalment: the money comes in now, not the day it was planned
        exe(db, "UPDATE encaissements SET date_paiement=%s WHERE id=%s",
            (check_date_reception(db, data.get("date_paiement")), enc_id))
    exe(db, "UPDATE encaissements SET statut=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s", (statut, enc_id))
    # The cheque / traite behind this payment follows: the bank and the ledger read the
    # instrument (Trésorerie), so "encaissé" here must be "encaissé" there too.
    mirror = {"ENCAISSE": "ENCAISSE", "REFUSE": "REFUSE", "ANNULE": "ANNULE"}.get(statut)
    if mirror:
        for table in ("cheques", "lettres_change"):
            exe(db, f"""UPDATE {table} SET statut=%s,
                             date_encaisse=CASE WHEN %s='ENCAISSE' THEN COALESCE(date_encaisse, CURRENT_DATE)
                                                ELSE date_encaisse END,
                             updated_at=CURRENT_TIMESTAMP
                          WHERE encaissement_id=%s AND statut<>%s""", (mirror, mirror, enc_id, mirror))
    # Recompute every invoice this payment touches (a REFUSE/ANNULE drops its allocations)
    for r in _list(q(db, "SELECT DISTINCT facture_id FROM encaissement_affectations WHERE encaissement_id=%s", (enc_id,))):
        _recompute_facture_paid(db, r["facture_id"])
    _audit(db, user, "ENCAISSEMENT_STATUT", enc_id, enc.get("numero"),
           f"Statut paiement: {enc.get('statut')} → {statut}")
    return {"ok": True, "statut": statut}


@router.put("/{enc_id}/rapprocher", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
@atomic
def rapprocher(enc_id: int, data: dict = None, user=Depends(get_current_user), db=Depends(get_db)):
    """Mark a payment as reconciled against the bank statement (rapprochement bancaire)."""
    data = data or {}
    enc = q(db, "SELECT id, numero, statut, methode, rapproche FROM encaissements WHERE id=%s FOR UPDATE",
            (enc_id,), fetch_one=True)
    if not enc:
        raise HTTPException(404, "Encaissement introuvable")
    rapproche = data.get("rapproche", True)
    date_r = data.get("date_rapprochement") or (datetime.now().date().isoformat() if rapproche else None)
    if rapproche and not enc.get("rapproche") and enc.get("statut") == "EN_ATTENTE" \
            and enc.get("methode") in ("VIREMENT", "ESPECES"):
        # Planned instalment seen on the statement: it was received that day
        exe(db, "UPDATE encaissements SET date_paiement=%s WHERE id=%s", (check_date_reception(db, date_r), enc_id))
    exe(db, "UPDATE encaissements SET rapproche=%s, date_rapprochement=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s",
        (bool(rapproche), date_r, enc_id))
    # Rapprochement also confirms a pending payment, so recompute the invoices it clears
    for r in _list(q(db, "SELECT DISTINCT facture_id FROM encaissement_affectations WHERE encaissement_id=%s", (enc_id,))):
        _recompute_facture_paid(db, r["facture_id"])
    _audit(db, user, "ENCAISSEMENT_RAPPROCHE", enc_id, enc.get("numero"),
           f"Rapprochement bancaire: {'rapproché (paiement confirmé)' if rapproche else 'annulé'}")
    return {"ok": True, "rapproche": bool(rapproche), "date_rapprochement": date_r}


@router.delete("/{enc_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
@atomic
def delete_encaissement(enc_id: int, reason: str = None, user=Depends(get_current_user), db=Depends(get_db)):
    enc = q(db, "SELECT numero, rapproche, date_paiement FROM encaissements WHERE id=%s FOR UPDATE",
            (enc_id,), fetch_one=True)
    if not enc:
        raise HTTPException(404, "Encaissement introuvable")
    if enc.get("rapproche"):
        raise HTTPException(409, "Encaissement rapproché avec le relevé bancaire : annulez d'abord le rapprochement")
    from routes.tresorerie_comptes import check_periode
    check_periode(db, enc.get("date_paiement"), "La suppression de cet encaissement")
    check_not_refunded(db, enc_id)
    factures = _list(q(db, "SELECT DISTINCT facture_id FROM encaissement_affectations WHERE encaissement_id=%s", (enc_id,)))
    exe(db, "DELETE FROM encaissements WHERE id=%s", (enc_id,))  # allocations cascade
    for r in factures:
        _recompute_facture_paid(db, r["facture_id"])
    _audit(db, user, "ENCAISSEMENT_DELETE", enc_id, enc.get("numero"),
           f"Encaissement {enc.get('numero')} supprimé" + (f" — motif: {reason}" if reason else ""))
    return {"ok": True, "message": "Encaissement supprimé"}
