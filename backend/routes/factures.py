"""
SOFEM MES — Factures de vente (Sales Invoices Register)

Persists sales invoices in the `factures` table with sequential numbering
(FAC-YYYY-NNN), status tracking and payment amount. An invoice is created
from a completed OF (reusing the same frozen-snapshot totals as the PDF
generator in routes/facture.py), so the register matches the printed PDF.

This is the foundation for Accounts-Receivable (créances) and the TVA
declaration, which both read from this table.
"""
import logging
from datetime import datetime, timedelta, date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from routes.pagination import paged_query, limit_param, offset_param, sort_param, dir_param, order_by, escape_like
from routes.encaissements import PENDING_SQL, PENDING_NUMEROS_SQL
from concurrency import check_version
from database import get_db, q, exe, serialize, temp_numero, invoice_numero, log_activity, atomic, transaction
from routes.approvals import require_or_request_approval
from auth import require_roles_decorator, get_current_user
from routes.settings import get_all_settings
from routes.facture import get_of_data

logger = logging.getLogger("sofem-factures")
router = APIRouter(prefix="/api/factures", tags=["factures"])

FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]

# Status lifecycle: BROUILLON -> ENVOYEE -> (PARTIELLE) -> PAYEE ; ANNULEE while nothing is settled
VALID_STATUTS = {"BROUILLON", "ENVOYEE", "EN_REGLEMENT", "PARTIELLE", "PAYEE", "ANNULEE"}


def cancel_blockers(db, facture_id):
    """Why an invoice cannot be cancelled (None when it can). An invoice that money,
    a credit note or a write-off was recorded against must keep existing: the payment
    would otherwise point at a cancelled invoice and silently disappear from the AR."""
    r = q(db, """
        SELECT
          (SELECT COUNT(*) FROM encaissement_affectations a JOIN encaissements e ON e.id = a.encaissement_id
            WHERE a.facture_id=%s AND e.statut NOT IN ('REFUSE','ANNULE')) AS paiements,
          (SELECT COUNT(*) FROM cheques WHERE facture_id=%s AND statut IN ('A_SOUMETTRE','RECU','SOUMIS','ENCAISSE')) +
          (SELECT COUNT(*) FROM lettres_change WHERE facture_id=%s AND statut IN ('A_SOUMETTRE','RECU','SOUMIS','ENCAISSE')) +
          (SELECT COUNT(*) FROM encaissements_especes WHERE facture_id=%s) AS effets,
          (SELECT COUNT(*) FROM avoirs WHERE facture_id=%s AND statut='VALIDE') +
          (SELECT COUNT(*) FROM abandons_creances WHERE facture_id=%s AND statut='VALIDE') AS avoirs
    """, (facture_id,) * 6, fetch_one=True) or {}
    if int(r.get("paiements") or 0) or int(r.get("effets") or 0):
        return "Des paiements sont affectés à cette facture : annulez ou réaffectez-les d'abord"
    if int(r.get("avoirs") or 0):
        return "Cette facture a des avoirs ou un abandon : annulez-les d'abord"
    used = q(db, """SELECT g.numero FROM facture_lignes fl JOIN factures g ON g.id = fl.facture_id
                    WHERE fl.acompte_facture_id=%s AND g.statut<>'ANNULEE' LIMIT 1""", (facture_id,), fetch_one=True)
    if used:
        return f"Cet acompte est déduit sur la facture {used['numero']} : annulez-la d'abord"
    return None


def issued_blocker(current_statut):
    """An issued invoice (sent, being collected, paid) is a tax document: it is never
    cancelled by changing its status. The legal way is a credit note (avoir) of the
    same amount, dated the day it is made. Only a draft can be cancelled."""
    if current_statut in (None, "BROUILLON", "ANNULEE"):
        return None
    return ("Une facture émise ne s'annule pas : établissez un avoir (total ou partiel) "
            "depuis la fiche de la facture")


def draft_numero(cur_or_db, facture_id: int) -> str:
    """Provisional number of a draft: PROV-<id>. The definitive FAC-YYYY-NNN number is
    given when the invoice is issued, so cancelled drafts never leave a hole in the series."""
    return f"PROV-{int(facture_id):06d}"


def provisional_placeholder() -> str:
    import uuid
    return f"PROV-TMP-{uuid.uuid4().hex[:12]}"


def cancel_period_blocker(db, facture_id, current_statut):
    """An ISSUED invoice dated in a closed period (VAT already declared) cannot simply be
    cancelled: that would silently change a closed month. A credit note (avoir), dated
    today, is the legal way to cancel it. Drafts were never issued and can be cancelled."""
    if current_statut in (None, "BROUILLON"):
        return None
    row = q(db, "SELECT date_facture FROM factures WHERE id=%s", (facture_id,), fetch_one=True) or {}
    from routes.tresorerie_comptes import periode_cloturee
    lock = periode_cloturee(db)
    d = row.get("date_facture")
    if lock and d:
        if isinstance(d, str):
            d = date.fromisoformat(d[:10])
        if d <= lock:
            return (f"Facture du {d.strftime('%d/%m/%Y')} dans une période clôturée (jusqu'au "
                    f"{lock.strftime('%d/%m/%Y')}) : établissez un avoir au lieu de l'annuler")
    return None


def _rates(cfg: dict):
    """Resolve fiscal rates from settings (tva_rate falls back to tva_pourcentage, then 19)."""
    tva = cfg.get("tva_rate", cfg.get("tva_pourcentage", 19))
    fodec = cfg.get("fodec_rate", 1)
    timbre = cfg.get("timbre_montant", 1.0)
    delai = cfg.get("delai_paiement_jours", 30)
    try:
        tva = float(tva)
    except Exception:
        tva = 19.0
    try:
        fodec = float(fodec)
    except Exception:
        fodec = 1.0
    try:
        timbre = float(timbre)
    except Exception:
        timbre = 1.0
    try:
        delai = int(float(delai))
    except Exception:
        delai = 30
    return tva, fodec, timbre, delai


def _compute_of_totals(of: dict, cfg: dict, regime: dict = None, produit: dict = None) -> dict:
    """Totals of an OF invoice through the shared engine (fiscal.totaux_document): the
    product's VAT rate and FODEC flag, the customer's regime (VAT / FODEC / stamp)."""
    from fiscal import totaux_document, r3, D
    tva_rate, fodec_rate, timbre, _ = _rates(cfg)
    p = produit or {}
    qty = D(of.get("quantite_facturee") or of.get("quantite") or 1)   # the ordered quantity (12,5 m), not the 13 made
    pu_ht = D(of.get("prix_vente_ht") or 0)
    line = {"montant_ht": r3(pu_ht * qty), "taux_tva": p.get("taux_tva"),
            "soumis_fodec": p.get("soumis_fodec") is not False}
    t = totaux_document([line], tva_rate, fodec_rate, timbre, regime or {})
    return {k: float(t[k]) for k in ("montant_ht", "montant_fodec", "taux_tva", "montant_tva", "timbre", "montant_ttc")}


def _serialize_list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    if isinstance(rows, dict):
        return [rows]
    return rows if isinstance(rows, list) else []


# Every column of factures except efacture_ttn_xml (the signed TTN file, tens of KB a row): only the
# single-invoice routes (PDF / QR / e-invoice export) read it, no list consumer does.
_LIST_COLS = (
    "f.id, f.numero, f.of_id, f.client_id, f.client_nom, f.date_facture, f.date_echeance, f.montant_ht, f.montant_fodec, f.taux_tva, f.montant_tva, f.timbre, f.montant_ttc, f.montant_paye, f.statut, f.notes, f.created_by, f.created_at, f.updated_at, f.source, f.montant_avoir, f.montant_retenue, f.montant_abandon, f.regime_tva, f.mention_fiscale, f.efacture_soumise, f.efacture_soumise_at, f.efacture_soumise_par, f.efacture_reference, f.efacture_genere_at, f.efacture_ttn_statut, f.efacture_ttn_message, f.efacture_ttn_id, f.efacture_ttn_envoye_at, f.efacture_ttn_maj_at, f.commande_id, f.version"
)


# ── LIST ───────────────────────────────────────────────────────

@router.get("", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_factures(
    statut: Optional[str] = None,
    client_id: Optional[int] = None,
    search: Optional[str] = None,
    date_start: Optional[str] = None,
    date_end: Optional[str] = None,
    open: Optional[bool] = None,
    response: Response = None,
    limit: Optional[int] = limit_param(),
    offset: int = offset_param(),
    sort: Optional[str] = sort_param(),
    dir: str = dir_param(),
    db=Depends(get_db),
):
    """List sales invoices with optional filters. open=true → only invoices with a remaining balance."""
    query = f"""
        SELECT {_LIST_COLS}, COALESCE(c.nom, f.client_nom, 'Inconnu') AS client_name,
               CASE WHEN f.statut = 'ANNULEE' THEN 0 ELSE f.montant_ttc - f.montant_paye END AS reste_a_payer,
               o.numero AS of_numero, cc.numero AS commande_numero,
               (SELECT string_agg(bl.numero, ', ' ORDER BY bl.id) FROM bons_livraison bl
                 WHERE bl.facture_id = f.id) AS bl_numeros
        FROM factures f
        LEFT JOIN clients c ON c.id = f.client_id
        LEFT JOIN ordres_fabrication o ON o.id = f.of_id
        LEFT JOIN commandes_client cc ON cc.id = o.commande_id
        WHERE 1=1
    """
    params = []
    if open:
        query += " AND f.statut NOT IN ('PAYEE','ANNULEE') AND (f.montant_ttc - f.montant_paye) > 0.001"
    if statut:
        query += " AND f.statut = %s"
        params.append(statut)
    if client_id:
        query += " AND f.client_id = %s"
        params.append(client_id)
    if search:
        from routes.factures_bl import REFERENCES_CLIENT_SQL   # customers quote their own order number
        query += f" AND (f.numero ILIKE %s OR COALESCE(c.nom, f.client_nom) ILIKE %s OR ({REFERENCES_CLIENT_SQL}) ILIKE %s)"
        params.extend([escape_like(search)] * 3)
    if date_start:
        query += " AND f.date_facture >= %s"
        params.append(date_start)
    if date_end:
        query += " AND f.date_facture <= %s"
        params.append(date_end)
    query += order_by(sort, dir, {
        "numero": "f.numero", "client": "COALESCE(c.nom, f.client_nom)", "date": "f.date_facture",
        "echeance": "f.date_echeance", "ttc": "f.montant_ttc", "statut": "f.statut",
        "reste": "(CASE WHEN f.statut = 'ANNULEE' THEN 0 ELSE f.montant_ttc - f.montant_paye END)",
    }, "f.date_facture DESC, f.id DESC")
    return _serialize_list(paged_query(db, query, params, limit, offset, response))


# ── STATS (declared before /{id} so the path is not captured) ──

@router.get("/stats", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def factures_stats(db=Depends(get_db)):
    """Headline totals for the invoices page."""
    row = q(db, """
        SELECT
            COUNT(*)                                                   AS total,
            COUNT(*) FILTER (WHERE statut='BROUILLON')                 AS brouillon,
            COUNT(*) FILTER (WHERE statut='ENVOYEE')                   AS envoyee,
            COUNT(*) FILTER (WHERE statut IN ('PARTIELLE'))            AS partielle,
            COUNT(*) FILTER (WHERE statut='PAYEE')                     AS payee,
            COALESCE(SUM(montant_ttc) FILTER (WHERE statut<>'ANNULEE'), 0)                      AS total_ttc,
            -- cash only (montant_paye also holds credit notes, withholding, write-offs)
            COALESCE(SUM(montant_paye - montant_avoir - montant_retenue - montant_abandon)
                     FILTER (WHERE statut<>'ANNULEE'), 0)                                       AS total_paye,
            COALESCE(SUM(montant_avoir) FILTER (WHERE statut<>'ANNULEE'), 0)                    AS total_avoir,
            COALESCE(SUM(montant_retenue) FILTER (WHERE statut<>'ANNULEE'), 0)                  AS total_retenue,
            COALESCE(SUM(montant_abandon) FILTER (WHERE statut<>'ANNULEE'), 0)                  AS total_abandon,
            COALESCE(SUM(montant_ttc - montant_paye) FILTER (WHERE statut NOT IN ('ANNULEE','BROUILLON')), 0) AS total_du,
            -- same rule as the receivables aging (creances.py): issued, not cancelled, balance due, due date passed
            COUNT(*) FILTER (WHERE statut NOT IN ('ANNULEE','BROUILLON') AND montant_ttc - montant_paye > 0.001
                             AND date_echeance < CURRENT_DATE)                                  AS en_retard
        FROM factures
    """, fetch_one=True)
    return serialize(row) or {}


# ── ELIGIBLE OFs (completed OFs without an active invoice) ──────

@router.get("/eligible-ofs", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def eligible_ofs(db=Depends(get_db)):
    """Completed OFs that do not yet have a non-cancelled invoice."""
    rows = q(db, """
        SELECT o.id, o.numero, o.quantite, o.client_id,
               COALESCE(c.nom, 'Sans client') AS client_nom,
               p.nom AS produit_nom
        FROM ordres_fabrication o
        LEFT JOIN clients c ON c.id = o.client_id
        LEFT JOIN produits p ON p.id = o.produit_id
        WHERE o.statut = 'COMPLETED'
          AND NOT EXISTS (
              SELECT 1 FROM factures f
              WHERE f.statut <> 'ANNULEE' AND (f.of_id = o.id OR f.id IN (
                    SELECT fl.facture_id FROM facture_lignes fl WHERE fl.of_id = o.id))
          )
        ORDER BY o.id DESC
    """)
    return _serialize_list(rows)


# ── DETAIL ─────────────────────────────────────────────────────

@router.get("/{facture_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def get_facture(facture_id: int, db=Depends(get_db)):
    row = q(db, """
        SELECT f.*, COALESCE(c.nom, f.client_nom, 'Inconnu') AS client_name,
               c.matricule_fiscal, c.adresse AS client_adresse, c.ville AS client_ville, c.pays AS client_pays,
               CASE WHEN f.statut = 'ANNULEE' THEN 0 ELSE f.montant_ttc - f.montant_paye END AS reste_a_payer,
               """ + PENDING_SQL + """ AS en_attente, """ + PENDING_NUMEROS_SQL + """ AS en_attente_numeros,
               o.numero AS of_numero, cc.numero AS commande_numero
        FROM factures f
        LEFT JOIN clients c ON c.id = f.client_id
        LEFT JOIN ordres_fabrication o ON o.id = f.of_id
        LEFT JOIN commandes_client cc ON cc.id = COALESCE(f.commande_id, o.commande_id)
        WHERE f.id = %s
    """, (facture_id,), fetch_one=True)
    if not row:
        raise HTTPException(404, "Facture introuvable")
    row = serialize(row)
    # Invoices built from BLs carry lines (VAT per line) and a VAT recap
    from routes.factures_bl import facture_lignes_and_recap
    row["lignes"], row["tva_recap"], row["bls"] = facture_lignes_and_recap(db, facture_id)
    return row


@router.get("/{facture_id}/historique", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def get_facture_historique(facture_id: int, db=Depends(get_db)):
    """Timeline of an invoice: creation, payments, credit notes, withholding, write-offs (newest first).

    Each event: {type, date, numero, montant, statut, detail}. Read-only; amounts are what was
    allocated to THIS invoice (a payment spread over several invoices shows its share here)."""
    fac = q(db, """SELECT f.id, f.numero, f.created_at, f.date_facture, f.montant_ttc,
                          NULLIF(TRIM(COALESCE(u.prenom,'') || ' ' || COALESCE(u.nom,'')), '') AS created_by_nom
                   FROM factures f LEFT JOIN users u ON u.id = f.created_by WHERE f.id=%s""",
            (facture_id,), fetch_one=True)
    if not fac:
        raise HTTPException(404, "Facture introuvable")
    fac = serialize(fac)
    events = [{"type": "CREATION", "date": fac.get("created_at") or fac.get("date_facture"), "numero": fac["numero"],
               "montant": fac.get("montant_ttc"), "statut": None, "detail": fac.get("created_by_nom")}]

    def add(kind, sql, params=(facture_id,)):
        for r in q(db, sql, params) or []:
            e = serialize(r)
            e["type"] = kind
            events.append(e)

    add("ENCAISSEMENT", """
        SELECT COALESCE(e.date_paiement::text, a.created_at::text) AS date, e.numero, a.montant_affecte AS montant,
               e.statut, e.methode AS detail
        FROM encaissement_affectations a JOIN encaissements e ON e.id = a.encaissement_id
        WHERE a.facture_id=%s""")
    add("CHEQUE", "SELECT date_recu::text AS date, numero, montant, statut, banque AS detail FROM cheques WHERE facture_id=%s")
    add("ESPECES", "SELECT date_recu::text AS date, numero, montant, NULL AS statut, notes AS detail FROM encaissements_especes WHERE facture_id=%s")
    add("AVOIR", """
        SELECT av.date_avoir::text AS date, av.numero, COALESCE(aa.montant, av.montant_ttc) AS montant, av.statut, av.motif AS detail
        FROM avoirs av LEFT JOIN avoir_affectations aa ON aa.avoir_id = av.id AND aa.facture_id = %s
        WHERE av.facture_id=%s OR aa.facture_id IS NOT NULL""", (facture_id, facture_id))
    add("RETENUE", """SELECT COALESCE(date_certificat::text, created_at::text) AS date, numero_certificat AS numero, montant, statut,
                             (taux::text || ' %%') AS detail FROM retenues_clients WHERE facture_id=%s""")
    add("ABANDON", "SELECT created_at::text AS date, numero, montant, statut, motif AS detail FROM abandons_creances WHERE facture_id=%s")
    add("MODIFICATION", """SELECT created_at::text AS date, NULL AS numero, NULL AS montant, NULL AS statut,
                                  CONCAT_WS(' · ', motif, par_nom) AS detail FROM facture_versions WHERE facture_id=%s""")
    # Newest first; on the same day the creation stays last (it came before everything else).
    events.sort(key=lambda e: (str(e.get("date") or "")[:10], e["type"] != "CREATION"), reverse=True)
    return events


# ── CREATE FROM OF ─────────────────────────────────────────────

@router.post("/from-of/{of_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))], status_code=201)
@atomic
def create_facture_from_of(of_id: int, request: Request, data: dict = None,
                           user=Depends(get_current_user), db=Depends(get_db)):
    """Create a persisted sales invoice from a completed OF."""
    data = data or {}
    # Two clicks at once: the second waits here, then sees the invoice of the first
    q(db, "SELECT id FROM ordres_fabrication WHERE id=%s FOR UPDATE", (of_id,), fetch_one=True)
    of = get_of_data(of_id, db)  # raises 404 if OF missing; pulls frozen snapshot prices
    if of.get("statut") != "COMPLETED":
        raise HTTPException(400, "Facture disponible uniquement pour les OFs terminés")

    # Prevent a duplicate active invoice for the same OF
    existing = q(db, """SELECT id, numero FROM factures WHERE statut<>'ANNULEE' AND (of_id=%s OR id IN (
                            SELECT facture_id FROM facture_lignes WHERE of_id=%s)) LIMIT 1""",
                 (of_id, of_id), fetch_one=True)
    if existing:
        raise HTTPException(400, f"Une facture existe déjà pour cet OF: {existing['numero']}")

    # An order without a frozen price cannot be invoiced as "stamp only": the unit price
    # must be given here; it is then frozen on the OF (same path as "Fixer le prix").
    if float(of.get("prix_vente_ht") or 0) <= 0:
        try:
            prix = float(data.get("prix_unitaire_ht") or 0)
        except (TypeError, ValueError):
            prix = 0
        if prix <= 0:
            raise HTTPException(400, "Prix unitaire HT requis : cet ordre de fabrication n'a pas de prix de facturation")
        prix = round(prix, 3)
        frozen = q(db, "SELECT produit_prix_snapshot FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
        if float((frozen or {}).get("produit_prix_snapshot") or 0) <= 0:
            from routes.of.of import set_of_prix_snapshot
            set_of_prix_snapshot(of_id, prix, user=user, db=db)
            of = get_of_data(of_id, db)
        if float(of.get("prix_vente_ht") or 0) <= 0:
            of["prix_vente_ht"] = prix

    cfg = get_all_settings(db)
    _, _, _, delai = _rates(cfg)
    if of.get("client_id"):
        # The customer's own payment term comes first, like invoices from a BL
        c_delai = q(db, "SELECT delai_paiement_jours FROM clients WHERE id=%s", (of["client_id"],), fetch_one=True)
        if c_delai and c_delai.get("delai_paiement_jours") is not None:
            delai = int(c_delai["delai_paiement_jours"])

    date_facture = data.get("date_facture") or date.today().isoformat()
    from fiscal import client_regime
    regime = client_regime(db, of.get("client_id"), date_facture) if of.get("client_id") else {"regime": "ASSUJETTI", "mention": None}
    produit = q(db, "SELECT taux_tva, soumis_fodec FROM produits WHERE id=%s", (of.get("produit_id"),), fetch_one=True)
    totals = _compute_of_totals(of, cfg, regime, produit)
    if data.get("date_echeance"):
        date_echeance = data["date_echeance"]
    else:
        try:
            base = datetime.fromisoformat(str(date_facture)).date()
        except Exception:
            base = date.today()
        date_echeance = (base + timedelta(days=delai)).isoformat()

    from routes.tresorerie_comptes import check_periode
    check_periode(db, date_facture, "La facture")
    from routes.tresorerie_comptes import check_not_future
    check_not_future(date_facture, "La facture")
    numero = provisional_placeholder()
    client_id = of.get("client_id")
    client_nom = of.get("client_nom")

    row = q(db, """
        INSERT INTO factures
            (numero, of_id, client_id, client_nom, date_facture, date_echeance,
             montant_ht, montant_fodec, taux_tva, montant_tva, timbre, montant_ttc,
             montant_paye, statut, notes, created_by, regime_tva, mention_fiscale)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,0,'BROUILLON',%s,%s,%s,%s)
        RETURNING *
    """, (
        numero, of_id, client_id, client_nom, date_facture, date_echeance,
        totals["montant_ht"], totals["montant_fodec"], totals["taux_tva"],
        totals["montant_tva"], totals["timbre"], totals["montant_ttc"],
        data.get("notes", ""), user.get("id"), regime["regime"], regime["mention"],
    ), fetch_one=True)
    numero = draft_numero(db, row["id"])
    exe(db, "UPDATE factures SET numero=%s WHERE id=%s", (numero, row["id"]))
    # One invoice line, so the invoice prints like the others (lines, VAT recap, mention)
    qty = float(of.get("quantite_facturee") or of.get("quantite") or 1)
    exe(db, """INSERT INTO facture_lignes (facture_id, produit_id, designation, unite, quantite, prix_unitaire_ht,
                                          remise_pct, montant_ht, soumis_fodec, montant_fodec, taux_tva, montant_tva, montant_ttc)
               VALUES (%s,%s,%s,%s,%s,%s,0,%s,%s,%s,%s,%s,%s)""",
        (row["id"], of.get("produit_id"), f"{of.get('produit_nom') or 'Produit'} — {of.get('numero')}", "u", qty,
         float(of.get("prix_vente_ht") or 0), totals["montant_ht"], totals["montant_fodec"] > 0, totals["montant_fodec"],
         totals["taux_tva"], totals["montant_tva"], round(totals["montant_ht"] + totals["montant_fodec"] + totals["montant_tva"], 3)))
    row = dict(row, numero=numero)

    log_activity(
        db, action="FACTURE_CREATE", entity_type="FACTURE",
        entity_id=row["id"], entity_numero=numero,
        user_id=user.get("id"),
        user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        user_role=user.get("role"),
        ip_address=request.client.host if request.client else None,
        changes_summary=f"Facture {numero} créée depuis {of.get('numero')} — {totals['montant_ttc']:.3f} TND TTC",
    )
    from routes.creances_ext import auto_retenue
    auto_retenue(db, row["id"], user)
    return serialize(row)


# ── PRICE OF A DRAFT'S LINE ────────────────────────────────────

@router.put("/{facture_id}/lignes/{ligne_id}/prix", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
@atomic
def set_prix_ligne(facture_id: int, ligne_id: int, data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """New price of a line of a draft (managers: ``emises`` for an issued one), carried back to the order, work order and delivery note behind it (routes/prix_vente.py)."""
    from routes.prix_vente import demande_prix
    check_version(db, "factures", facture_id, request)
    l = q(db, """SELECT fl.produit_id, COALESCE(o.variant_price_delta, cl.variant_price_delta, 0) AS delta
                 FROM facture_lignes fl JOIN factures f ON f.id = fl.facture_id
                 LEFT JOIN ordres_fabrication o ON o.id = COALESCE(fl.of_id, f.of_id)
                 LEFT JOIN bl_lignes bll ON bll.id = fl.bl_ligne_id
                 LEFT JOIN commande_client_lignes cl ON cl.id = COALESCE(fl.commande_ligne_id, bll.commande_ligne_id)
                 WHERE fl.id=%s AND fl.facture_id=%s""", (ligne_id, facture_id), fetch_one=True)
    if not l:
        raise HTTPException(404, "Ligne de facture introuvable")
    return demande_prix(db, "facture", ligne_id, data, user, request, l["produit_id"], l["delta"])


# ── UPDATE STATUS ──────────────────────────────────────────────

@router.put("/{facture_id}/statut", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def update_facture_statut(facture_id: int, data: dict, request: Request,
                          user=Depends(get_current_user), db=Depends(get_db)):
    statut = (data.get("statut") or "").upper()
    if statut not in VALID_STATUTS:
        raise HTTPException(400, f"Statut invalide. Valeurs: {', '.join(sorted(VALID_STATUTS))}")
    fac = q(db, """SELECT numero, statut, montant_ttc, montant_paye, date_facture, date_echeance
                   FROM factures WHERE id=%s""", (facture_id,), fetch_one=True)
    if not fac:
        raise HTTPException(404, "Facture introuvable")
    check_version(db, "factures", facture_id, request)
    paid = float(fac.get("montant_paye") or 0)
    ttc = float(fac.get("montant_ttc") or 0)
    current = fac.get("statut")
    if current == "ANNULEE" and statut != "ANNULEE":
        raise HTTPException(409, "Une facture annulée ne peut pas être rouverte : créez une nouvelle facture")
    if statut == "BROUILLON" and current not in (None, "BROUILLON"):
        raise HTTPException(409, "Une facture émise ne peut pas revenir en brouillon")
    if statut == "ANNULEE" and current != "ANNULEE":
        why = issued_blocker(current) or cancel_blockers(db, facture_id) or cancel_period_blocker(db, facture_id, current)
        if why:
            raise HTTPException(409, why)
    if statut == "EN_REGLEMENT" and current != "EN_REGLEMENT":
        raise HTTPException(409, "Le statut « En règlement » vient de l'échéancier : créez un échéancier pour cette facture")
    # "Payée" / "Partielle" are DERIVED from recorded payments — they must not be set
    # by hand (that produced "PAYÉE with reste > 0"). Require matching encaissements;
    # the payment flow then sets the status automatically via _recompute_facture_paid.
    if statut == "PAYEE" and paid < ttc - 0.001:
        raise HTTPException(400, f"Facture non soldée (reste {round(ttc - paid, 3)} TND). "
                                 "Utilisez « Encaisser » pour enregistrer le règlement — "
                                 "le statut passera à Payée automatiquement.")
    if statut == "PARTIELLE" and not (0.001 < paid < ttc - 0.001):
        raise HTTPException(400, "Le statut « Partielle » est déduit des encaissements. "
                                 "Utilisez « Encaisser » pour saisir un paiement partiel.")
    if current in (None, "BROUILLON") and statut not in ("BROUILLON", "ENVOYEE", "ANNULEE"):
        raise HTTPException(409, "Émettez d'abord la facture : un brouillon n'a pas de numéro définitif")
    # Value-level authorization: issuing above the role's ceiling is parked as an
    # approval request (409) until a manager approves; then the retry proceeds.
    # NOT @atomic: the approval gate above parks a PENDING request and raises 409, and
    # that request must survive. Only the writes below are one transaction.
    if statut == "ENVOYEE":
        require_or_request_approval(db, user, "FACTURE", facture_id, fac["numero"],
                                    ttc, "STATUT:ENVOYEE")
    numero = fac["numero"]
    with transaction(db):
        # Read again under a lock: issued twice at once, an invoice keeps its first number
        now = q(db, "SELECT numero, statut FROM factures WHERE id=%s FOR UPDATE", (facture_id,), fetch_one=True)
        if not now:
            raise HTTPException(404, "Facture introuvable")
        if now["statut"] != current:
            if statut == "ENVOYEE" and now["statut"] not in ("BROUILLON", "ANNULEE"):
                return {"ok": True, "statut": now["statut"], "numero": now["numero"]}
            raise HTTPException(409, "Cette facture vient d'être modifiée par quelqu'un d'autre : rechargez la page")
        if statut == "ENVOYEE" and current in (None, "BROUILLON"):
            numero = _issue(db, facture_id, fac, data.get("date_facture"))
        exe(db, "UPDATE factures SET statut=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s",
            (statut, facture_id))
        if statut == "ANNULEE":
            # No certificate is expected on a cancelled invoice
            exe(db, "UPDATE retenues_clients SET statut='ANNULE' WHERE facture_id=%s AND statut<>'ANNULE'", (facture_id,))
        if statut == "ENVOYEE":
            # Issued: withholding / credit notes already recorded now count (→ PARTIELLE / PAYEE)
            from routes.tresorerie import _recompute_facture_paid
            _recompute_facture_paid(db, facture_id)
        log_activity(
            db, action="FACTURE_STATUT", entity_type="FACTURE",
            entity_id=facture_id, entity_numero=fac["numero"],
            user_id=user.get("id"),
            user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
            user_role=user.get("role"),
            ip_address=request.client.host if request.client else None,
            old_value={"statut": fac["statut"]}, new_value={"statut": statut},
            changes_summary=f"Statut: {fac['statut']} → {statut}"
                            + (f" — numéro définitif {numero}" if numero != fac["numero"] else ""),
        )
    return {"ok": True, "statut": statut, "numero": numero}


def _issue(db, facture_id, fac, new_date=None):
    """Give a draft its definitive, chronological number when it is issued.
    ``new_date`` (optional) re-dates the draft first (e.g. the draft is older than the
    last issued invoice); the due date keeps the same delay."""
    from routes.tresorerie_comptes import check_periode
    d = fac.get("date_facture")
    if isinstance(d, str):
        d = date.fromisoformat(d[:10])
    if new_date:
        nd = date.fromisoformat(str(new_date)[:10])
        ech = fac.get("date_echeance")
        if isinstance(ech, str):
            ech = date.fromisoformat(ech[:10])
        new_ech = (nd + (ech - d)) if (ech and d) else ech
        d = nd
        exe(db, "UPDATE factures SET date_facture=%s, date_echeance=%s WHERE id=%s", (d, new_ech, facture_id))
    check_periode(db, d, "La facture")
    from routes.tresorerie_comptes import check_not_future
    check_not_future(d, "La facture")
    numero = fac["numero"]
    if not str(numero).startswith("FAC-"):
        numero = invoice_numero(db, d)
        exe(db, "UPDATE factures SET numero=%s WHERE id=%s", (numero, facture_id))
    return numero


# ── DELETE / CANCEL ────────────────────────────────────────────

@router.delete("/{facture_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
@atomic
def delete_facture(facture_id: int, request: Request,
                   user=Depends(get_current_user), db=Depends(get_db)):
    """Hard-delete a draft invoice; otherwise mark it ANNULEE (audit-safe)."""
    fac = q(db, "SELECT numero, statut FROM factures WHERE id=%s", (facture_id,), fetch_one=True)
    if not fac:
        raise HTTPException(404, "Facture introuvable")
    if fac["statut"] == "ANNULEE":
        raise HTTPException(409, "Facture déjà annulée")
    why = issued_blocker(fac["statut"]) or cancel_blockers(db, facture_id) or cancel_period_blocker(db, facture_id, fac["statut"])
    if why:
        raise HTTPException(409, why)
    exe(db, "UPDATE retenues_clients SET statut='ANNULE' WHERE facture_id=%s AND statut<>'ANNULE'", (facture_id,))
    # Only drafts get here (issued invoices need a credit note). A draft carries a
    # provisional PROV- number, so cancelling it leaves no hole in the FAC series; it is
    # kept, cancelled, for the audit trail.
    exe(db, "UPDATE factures SET statut='ANNULEE', updated_at=CURRENT_TIMESTAMP WHERE id=%s",
        (facture_id,))
    if fac["statut"] == "BROUILLON":
        action, summary = "FACTURE_ANNULEE", f"Facture brouillon {fac['numero']} annulée (numéro conservé)"
    else:
        action, summary = "FACTURE_ANNULEE", f"Facture {fac['numero']} annulée"
    # Its BLs can be invoiced again
    exe(db, "UPDATE bons_livraison SET facture_id=NULL WHERE facture_id=%s", (facture_id,))
    log_activity(
        db, action=action, entity_type="FACTURE",
        entity_id=facture_id, entity_numero=fac["numero"],
        user_id=user.get("id"),
        user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        user_role=user.get("role"),
        ip_address=request.client.host if request.client else None,
        changes_summary=summary,
    )
    return {"ok": True, "message": summary}
