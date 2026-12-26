"""
SOFEM — Factures de vente depuis les BL (ventes depuis le stock)

An invoice gathers one or several delivered stock BLs of ONE customer. Its lines
are copied from the BL lines (delivered quantity, price, discount, VAT rate,
FODEC flag), so one invoice can mix VAT rates (e.g. exempt, 7 %, 19 %).

    HT line   = qty × PU × (1 − remise)
    FODEC     = HT × fodec% (lines subject to FODEC only)
    TVA line  = (HT + FODEC) × taux
    TTC       = Σ(HT + FODEC + TVA) + timbre (once per invoice)

A BL is invoiced at most once (bons_livraison.facture_id). Cancelling or deleting
the invoice frees its BLs. The OF-based invoices (routes/factures.py) are untouched.
"""
import io
import logging
from collections import OrderedDict
from datetime import date, timedelta
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from auth import get_current_user, get_pdf_user, require_pdf_roles, require_roles_decorator
from database import exe, get_db, invoice_numero, log_activity, preview_rollback, q, serialize, temp_numero
from routes.settings import get_all_settings
from services.doc_email import EmailRequest, send_document
from routes.ventes_stock import D, company_rates, line_amounts, r3, tx, _rows, _user_nom

logger = logging.getLogger("sofem-factures-bl")
router = APIRouter(prefix="/api/factures", tags=["factures-bl"])

FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]


class FactureFromBLs(BaseModel):
    bl_ids: List[int]
    date_facture: Optional[date] = None
    date_echeance: Optional[date] = None
    notes: Optional[str] = None
    # Down-payment invoices to deduct. None: those of the BLs' orders; []: none.
    acompte_ids: Optional[List[int]] = None


class EstimateBLs(BaseModel):
    bl_ids: List[int]
    acompte_ids: Optional[List[int]] = None


class AcompteCreate(BaseModel):
    commande_id: int
    montant_ht: Optional[float] = Field(None, gt=0)
    pourcentage: Optional[float] = Field(None, gt=0, le=100)
    date_facture: Optional[date] = None
    date_echeance: Optional[date] = None
    designation: Optional[str] = Field(None, max_length=300)
    notes: Optional[str] = None


# ════════════════════════════════════════════════════════════════
#  BLs waiting for an invoice
# ════════════════════════════════════════════════════════════════

_TO_INVOICE_SQL = """
    FROM bons_livraison bl
    LEFT JOIN clients c ON c.id = bl.client_id
    LEFT JOIN commandes_client cc ON cc.id = bl.commande_id
    LEFT JOIN factures f ON f.id = bl.facture_id
    WHERE bl.type_bl = 'STOCK'
      AND bl.statut IN ('LIVRE','LIVRE_PARTIEL')
      AND (bl.facture_id IS NULL OR f.statut = 'ANNULEE')
"""


@router.get("/bl-a-facturer", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def bl_a_facturer(client_id: Optional[int] = None, db=Depends(get_db)):
    """Delivered stock BLs not yet invoiced (optionally one customer), and counts per customer."""
    params, extra = [], ""
    if client_id:
        extra, params = " AND bl.client_id = %s", [client_id]
    rows = q(db, f"""
        SELECT bl.id, bl.numero, bl.client_id, c.nom AS client_nom, bl.date_livraison, bl.statut,
               bl.montant_ht, bl.montant_tva, bl.montant_ttc, cc.numero AS commande_numero
        {_TO_INVOICE_SQL} {extra}
        ORDER BY c.nom, bl.date_livraison, bl.id
    """, params)
    counts = q(db, f"""
        SELECT bl.client_id, c.nom AS client_nom, COUNT(*) AS nb_bl, COALESCE(SUM(bl.montant_ttc), 0) AS montant_ttc
        {_TO_INVOICE_SQL}
        GROUP BY bl.client_id, c.nom ORDER BY c.nom
    """)
    return {"bls": serialize(_rows(rows)), "clients": serialize(_rows(counts))}


def _load_bls(cur, bl_ids, lock=False):
    ids = sorted({int(i) for i in bl_ids or []})
    if not ids:
        raise HTTPException(400, "Choisissez au moins un BL")
    cur.execute(f"""SELECT bl.*, f.statut AS facture_statut, f.numero AS facture_numero
                    FROM bons_livraison bl LEFT JOIN factures f ON f.id = bl.facture_id
                    WHERE bl.id = ANY(%s) ORDER BY bl.date_livraison, bl.id
                    {'FOR UPDATE OF bl' if lock else ''}""", (ids,))
    bls = cur.fetchall()
    if len(bls) != len(ids):
        raise HTTPException(404, "BL introuvable")
    clients = {b["client_id"] for b in bls}
    if len(clients) != 1 or None in clients:
        raise HTTPException(400, "Tous les BL doivent être du même client")
    for b in bls:
        if b.get("type_bl") != "STOCK":
            raise HTTPException(400, f"{b['numero']}: BL d'OF, facturez-le depuis son OF")
        if b["statut"] not in ("LIVRE", "LIVRE_PARTIEL"):
            raise HTTPException(409, f"{b['numero']}: BL non livré (statut {b['statut']})")
        if b.get("facture_id") and b.get("facture_statut") != "ANNULEE":
            raise HTTPException(409, f"{b['numero']} est déjà sur la facture {b['facture_numero']}")
    return bls


def _build_lines(cur, bls, cfg, regime=None, acomptes=None):
    """Invoice lines + totals from the BLs' delivered lines. ``regime`` (fiscal.regime_of):
    exempt / suspended / export customers get no VAT; export also no FODEC and no stamp."""
    cur.execute("""SELECT * FROM bl_lignes WHERE bl_id = ANY(%s) AND COALESCE(quantite_livree, 0) > 0
                   ORDER BY bl_id, id""", ([b["id"] for b in bls],))
    rows = [{**{k: l[k] for k in ("bl_id", "produit_id", "designation", "unite", "prix_unitaire_ht",
                                  "remise_pct", "taux_tva", "soumis_fodec")},
             "bl_ligne_id": l["id"], "quantite": D(l["quantite_livree"])} for l in cur.fetchall()]
    if not rows:
        raise HTTPException(400, "Les BL choisis n'ont aucune quantité livrée")
    return _lines_from(rows, cfg, regime, acomptes)


def _lines_from(rows, cfg, regime=None, acomptes=None, what="des BL"):
    """Invoice lines + totals + VAT recap from ready lines (quantite, prix_unitaire_ht, remise_pct,
    taux_tva, soumis_fodec, designation…), with the down payments deducted."""
    _, fodec_rate, timbre = company_rates(cfg)
    regime = regime or {}
    if regime.get("sans_timbre"):
        timbre = Decimal("0.000")
    lignes, tot = [], {"montant_ht": Decimal(0), "montant_fodec": Decimal(0), "montant_tva": Decimal(0)}
    recap = OrderedDict()
    for l in rows:
        l = dict(l)
        if regime.get("sans_tva"):
            l["taux_tva"] = Decimal(0)
        if regime.get("sans_fodec"):
            l["soumis_fodec"] = False
        a = line_amounts(l["quantite"], l["prix_unitaire_ht"], l.get("remise_pct") or 0, l["taux_tva"],
                         l["soumis_fodec"], fodec_rate)
        lignes.append({"bl_id": None, "bl_ligne_id": None, "of_id": None, "commande_ligne_id": None,
                       "remise_pct": Decimal(0), **l, "quantite": D(l["quantite"]), **a})
        for k in tot:
            tot[k] += a[k]
        key = D(l["taux_tva"]).normalize()
        r = recap.setdefault(key, {"taux_tva": D(l["taux_tva"]), "base": Decimal(0), "montant_tva": Decimal(0)})
        r["base"] += a["montant_ht"] + a["montant_fodec"]
        r["montant_tva"] += a["montant_tva"]
    for a_ in acomptes or []:
        # Deduction of a down-payment invoice: minus its HT at the VAT rate it was invoiced with
        # (no FODEC: the down-payment carried none, the delivered lines carry all of it).
        taux = D(a_["taux_tva"] or 0)
        a = line_amounts(1, -D(a_["montant_ht"]), 0, taux, False, fodec_rate)
        lignes.append({"bl_id": None, "produit_id": None, "bl_ligne_id": None, "unite": None,
                       "designation": f"Déduction acompte {a_['numero']} du {_dmy(a_['date_facture'])}"
                                      + (f" (commande {a_['commande_numero']})" if a_.get("commande_numero") else ""),
                       "prix_unitaire_ht": -D(a_["montant_ht"]), "remise_pct": Decimal(0), "taux_tva": taux,
                       "soumis_fodec": False, "quantite": Decimal(1), "acompte_facture_id": a_["id"], **a})
        for k in tot:
            tot[k] += a[k]
        r = recap.setdefault(taux.normalize(), {"taux_tva": taux, "base": Decimal(0), "montant_tva": Decimal(0)})
        r["base"] += a["montant_ht"]
        r["montant_tva"] += a["montant_tva"]
    if acomptes and tot["montant_ht"] + tot["montant_fodec"] + tot["montant_tva"] <= 0:
        raise HTTPException(400, f"Les acomptes déduits dépassent le montant {what}")
    _balance_vat(lignes, tot, recap)
    tot["timbre"] = timbre
    tot["montant_ttc"] = tot["montant_ht"] + tot["montant_fodec"] + tot["montant_tva"] + timbre
    return lignes, tot, sorted(recap.values(), key=lambda r: r["taux_tva"])


def _balance_vat(lignes, tot, recap):
    """The VAT of a rate is base x rate rounded once (what the summary, the TEIF and TTN's
    check use), not the sum of VAT rounded line by line, which can drift by a millime or two.
    The difference is carried by the line with the largest VAT of that rate, so the lines
    still add up to the summary."""
    for key, r in recap.items():
        target = r3(r["base"] * r["taux_tva"] / 100)
        diff = target - r["montant_tva"]
        if not diff:
            continue
        same = [l for l in lignes if D(l["taux_tva"]).normalize() == key]
        if not same:
            continue
        big = max(same, key=lambda l: abs(l["montant_tva"]))
        big["montant_tva"] += diff
        big["montant_ttc"] += diff
        r["montant_tva"] = target
        tot["montant_tva"] += diff


def _dmy(v) -> str:
    v = str(v or "")[:10]
    return f"{v[8:10]}/{v[5:7]}/{v[0:4]}" if len(v) == 10 else v


# Invoice deducting the down payment `f`: a live one, unless it was itself credited in full (the
# deduction went back with the credit note). Only one can exist at a time.
DEDUCTION_ACOMPTE_SQL = """(SELECT g.numero FROM facture_lignes fl JOIN factures g ON g.id = fl.facture_id
    WHERE fl.acompte_facture_id = f.id AND g.statut <> 'ANNULEE'
      AND NOT EXISTS (SELECT 1 FROM avoir_lignes al JOIN avoirs av ON av.id = al.avoir_id
                      WHERE al.facture_ligne_id = fl.id AND av.statut = 'VALIDE')
    ORDER BY g.id LIMIT 1)"""


def _avoirs_sql(col):
    """Already credited on invoice `f` (``col``: an amount column of avoirs)."""
    return f"COALESCE((SELECT SUM(av.{col}) FROM avoirs av WHERE av.facture_id = f.id AND av.statut = 'VALIDE'), 0)"


# Amounts are what is left of the down payment once its own credit notes are taken off
_ACOMPTES_LIBRES_SQL = f"""
    SELECT * FROM (
    SELECT f.id, f.numero, f.date_facture, f.montant_ht - {_avoirs_sql('montant_ht')} AS montant_ht,
           f.montant_tva - {_avoirs_sql('montant_tva')} AS montant_tva,
           f.montant_ttc - {_avoirs_sql('montant_ttc')} AS montant_ttc, f.commande_id,
           f.statut, cc.numero AS commande_numero,
           COALESCE((SELECT MAX(taux_tva) FROM facture_lignes WHERE facture_id = f.id), f.taux_tva) AS taux_tva
    FROM factures f LEFT JOIN commandes_client cc ON cc.id = f.commande_id
    WHERE f.source = 'ACOMPTE' AND f.client_id = %s AND f.statut NOT IN ('BROUILLON','ANNULEE')
      AND {DEDUCTION_ACOMPTE_SQL} IS NULL
    ) x WHERE x.montant_ht > 0
    ORDER BY x.date_facture, x.id
"""


def acomptes_libres(cur, client_id):
    """Issued down-payment invoices of a customer not yet deducted on a live invoice."""
    cur.execute(_ACOMPTES_LIBRES_SQL, (client_id,))
    return [dict(r) for r in cur.fetchall()]


def _pick_acomptes(cur, bls, acompte_ids):
    """(chosen, available): ``acompte_ids`` None → those of the BLs' orders."""
    libres = acomptes_libres(cur, bls[0]["client_id"])
    cmd_ids = {b.get("commande_id") for b in bls if b.get("commande_id")}
    if acompte_ids is None:
        chosen = [a for a in libres if a.get("commande_id") in cmd_ids]
    else:
        wanted = {int(i) for i in acompte_ids}
        chosen = [a for a in libres if a["id"] in wanted]
        missing = wanted - {a["id"] for a in chosen}
        if missing:
            raise HTTPException(409, "Acompte introuvable, non émis ou déjà déduit")
    for a in libres:
        a["suggere"] = a.get("commande_id") in cmd_ids
    return chosen, libres


def _f(d):
    return {k: (float(v) if isinstance(v, Decimal) else v) for k, v in d.items()}


@router.post("/estimate-bls", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def estimate_bls(data: EstimateBLs, db=Depends(get_db)):
    """What the invoice would be, without saving anything."""
    cfg = get_all_settings(db)
    from fiscal import client_regime
    with tx(db) as cur:
        bls = _load_bls(cur, data.bl_ids)
        regime = client_regime(cur, bls[0]["client_id"], date.today(), strict=False)
        chosen, libres = _pick_acomptes(cur, bls, data.acompte_ids)
        lignes, tot, recap = _build_lines(cur, bls, cfg, regime, chosen)
    chosen_ids = {a["id"] for a in chosen}
    return serialize({"totaux": _f(tot), "tva_recap": [_f(r) for r in recap],
                      "acomptes": [{**_f(a), "deduit": a["id"] in chosen_ids} for a in libres],
                      "regime_tva": regime["regime"], "mention_fiscale": regime["mention"],
                      "lignes": [_f(l) for l in lignes], "bls": [b["numero"] for b in bls]})


@router.post("/from-bls", status_code=201, dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def create_facture_from_bls(data: FactureFromBLs, request: Request,
                            user=Depends(get_current_user), db=Depends(get_db)):
    cfg = get_all_settings(db)
    try:
        delai = int(float(cfg.get("delai_paiement_jours", 30)))
    except Exception:
        delai = 30
    date_facture = data.date_facture or date.today()
    date_echeance = data.date_echeance or (date_facture + timedelta(days=delai))
    if date_echeance < date_facture:
        raise HTTPException(400, "L'échéance est avant la date de facture")
    from routes.tresorerie_comptes import check_periode
    check_periode(db, date_facture, "La facture")
    from routes.tresorerie_comptes import check_not_future
    check_not_future(date_facture, "La facture")
    from fiscal import client_regime
    with tx(db) as cur:
        bls = _load_bls(cur, data.bl_ids, lock=True)
        last = max((b.get("date_livraison") for b in bls if b.get("date_livraison")), default=None)
        if hasattr(last, "date"):
            last = last.date()
        if last and date_facture < last:
            raise HTTPException(400, f"La facture ne peut pas être datée avant la livraison qu'elle facture "
                                     f"({last.strftime('%d/%m/%Y')})")
        client_id = bls[0]["client_id"]
        regime = client_regime(cur, client_id, date_facture)
        chosen, _libres = _pick_acomptes(cur, bls, data.acompte_ids)
        if chosen:
            # Lock the down-payments, then look again: another invoice may have deducted one meanwhile.
            ids = sorted(a["id"] for a in chosen)
            cur.execute("SELECT id FROM factures WHERE id = ANY(%s) ORDER BY id FOR UPDATE", (ids,))
            chosen, _libres = _pick_acomptes(cur, bls, data.acompte_ids)
            if sorted(a["id"] for a in chosen) != ids:
                raise HTTPException(409, "Un acompte vient d'être déduit sur une autre facture : recommencez")
        lignes, tot, recap = _build_lines(cur, bls, cfg, regime, chosen)
        # Same rule as a work order: a product with no price is not invoiced for the stamp only
        # (a free item keeps its price, with a 100 % discount).
        sans_prix = [l["designation"] for l in lignes if l.get("produit_id") and D(l["prix_unitaire_ht"]) <= 0]
        if sans_prix:
            raise HTTPException(409, f"Pas de prix de vente : {', '.join(sans_prix)}. Fixez le prix sur le bon de "
                                     "livraison avant de facturer (article offert : gardez le prix et mettez 100 % de remise)")
        cur.execute("SELECT nom, delai_paiement_jours FROM clients WHERE id=%s", (client_id,))
        client = cur.fetchone() or {}
        if not data.date_echeance and client.get("delai_paiement_jours") is not None:
            date_echeance = date_facture + timedelta(days=int(client["delai_paiement_jours"]))
        from routes.factures import provisional_placeholder, draft_numero
        numero = provisional_placeholder()
        # Header rate: the only rate, or the highest one when the invoice mixes rates
        # (the per-rate breakdown is in facture_lignes / the PDF recap).
        taux_header = max(r["taux_tva"] for r in recap)
        bl_nums = ", ".join(b["numero"] for b in bls)
        notes = (data.notes or "").strip() or f"BL: {bl_nums}"
        cur.execute("""
            INSERT INTO factures (numero, source, client_id, client_nom, date_facture, date_echeance,
                                  montant_ht, montant_fodec, taux_tva, montant_tva, timbre, montant_ttc,
                                  montant_paye, statut, notes, created_by, regime_tva, mention_fiscale)
            VALUES (%s,'BL',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,0,'BROUILLON',%s,%s,%s,%s) RETURNING id
        """, (numero, client_id, client.get("nom"), date_facture, date_echeance,
              tot["montant_ht"], tot["montant_fodec"], taux_header, tot["montant_tva"], tot["timbre"],
              tot["montant_ttc"], notes, user.get("id"), regime["regime"], regime["mention"]))
        fid = cur.fetchone()["id"]
        numero = draft_numero(cur, fid)
        cur.execute("UPDATE factures SET numero=%s WHERE id=%s", (numero, fid))
        for l in lignes:
            cur.execute("""
                INSERT INTO facture_lignes (facture_id, bl_id, bl_ligne_id, produit_id, designation, unite,
                                            quantite, prix_unitaire_ht, remise_pct, montant_ht, soumis_fodec,
                                            montant_fodec, taux_tva, montant_tva, montant_ttc, acompte_facture_id)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            """, (fid, l["bl_id"], l["bl_ligne_id"], l["produit_id"], l["designation"], l["unite"],
                  l["quantite"], l["prix_unitaire_ht"], l["remise_pct"], l["montant_ht"], l["soumis_fodec"],
                  l["montant_fodec"], l["taux_tva"], l["montant_tva"], l["montant_ttc"],
                  l.get("acompte_facture_id")))
        cur.execute("UPDATE bons_livraison SET facture_id=%s WHERE id = ANY(%s)", (fid, [b["id"] for b in bls]))
    try:
        log_activity(db, action="FACTURE_CREATE", entity_type="FACTURE", entity_id=fid, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request.client else None,
                     changes_summary=f"Facture {numero} créée depuis {bl_nums} — {float(tot['montant_ttc']):.3f} TND TTC")
    except Exception as e:
        logger.warning(f"log_activity failed for facture {numero}: {e}")
    from routes.creances_ext import auto_retenue
    auto_retenue(db, fid, user)
    return facture_detail(db, fid)


# ════════════════════════════════════════════════════════════════
#  One invoice for an order: its finished OFs and its service lines
# ════════════════════════════════════════════════════════════════

# An OF / an order line already on a live invoice (its own OF invoice, or a line of an order invoice)
OF_FACTURE_SQL = """(SELECT f.id FROM factures f WHERE f.statut <> 'ANNULEE' AND (f.of_id = {o}.id
                       OR f.id IN (SELECT fl.facture_id FROM facture_lignes fl WHERE fl.of_id = {o}.id))
                     ORDER BY f.id DESC LIMIT 1)"""


class FactureFromCommande(BaseModel):
    date_facture: Optional[date] = None
    date_echeance: Optional[date] = None
    notes: Optional[str] = None
    acompte_ids: Optional[List[int]] = None   # None: the order's down payments; []: none


def _commande_a_facturer(cur, cmd_id, cfg, lock=False):
    """(order, rows, waiting): the lines one invoice of the order would carry now — each finished OF
    not invoiced yet (the ordered quantity, at the order's price) and each service line not invoiced
    yet — and the OFs still in production."""
    cur.execute(f"SELECT * FROM commandes_client WHERE id=%s {'FOR UPDATE' if lock else ''}", (cmd_id,))
    cc = cur.fetchone()
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    if (cc.get("statut") or "").upper() == "ANNULEE":
        raise HTTPException(409, "Commande annulée")
    tva_def, _, _ = company_rates(cfg)
    if lock:
        # The invoice of a single OF (factures.create_facture_from_of) takes the same lock
        cur.execute("SELECT id FROM ordres_fabrication WHERE commande_id=%s ORDER BY id FOR UPDATE", (cmd_id,))
    cur.execute(f"""
        SELECT o.id, o.numero, o.statut, o.produit_id, COALESCE(o.quantite_facturee, o.quantite) AS quantite,
               COALESCE(o.produit_prix_snapshot, 0) AS pu, p.nom AS produit_nom, p.unite,
               COALESCE(cl.taux_tva, p.taux_tva) AS taux_tva, COALESCE(cl.soumis_fodec, p.soumis_fodec, TRUE) AS soumis_fodec,
               {OF_FACTURE_SQL.format(o="o")} AS facture_id
        FROM ordres_fabrication o
        LEFT JOIN produits p ON p.id = o.produit_id
        LEFT JOIN LATERAL (SELECT taux_tva, soumis_fodec FROM commande_client_lignes
                           WHERE commande_id = o.commande_id AND produit_id = o.produit_id ORDER BY id LIMIT 1) cl ON TRUE
        WHERE o.commande_id = %s AND o.statut <> 'CANCELLED' ORDER BY o.id""", (cmd_id,))
    ofs = [dict(r) for r in cur.fetchall()]
    cur.execute("""
        SELECT cl.*, p.nom AS produit_nom, p.unite, p.taux_tva AS p_tva, p.soumis_fodec AS p_fodec
        FROM commande_client_lignes cl LEFT JOIN produits p ON p.id = cl.produit_id
        WHERE cl.commande_id = %s AND ((cl.produit_id IS NULL AND NOT COALESCE(cl.nouveau_produit, FALSE)) OR COALESCE(p.est_service, FALSE))
          AND NOT EXISTS (SELECT 1 FROM facture_lignes fl JOIN factures f ON f.id = fl.facture_id
                          WHERE fl.commande_ligne_id = cl.id AND f.statut <> 'ANNULEE')
          -- on a delivery note: invoiced with that BL, not here
          AND NOT EXISTS (SELECT 1 FROM bl_lignes bll JOIN bons_livraison bl ON bl.id = bll.bl_id
                          WHERE bll.commande_ligne_id = cl.id AND bl.statut <> 'ANNULE')
        ORDER BY cl.id""", (cmd_id,))
    services = [dict(r) for r in cur.fetchall()]
    rows, waiting = [], []
    for o in ofs:
        if o["facture_id"]:
            continue
        if o["statut"] != "COMPLETED":
            waiting.append(o["numero"])
            continue
        if D(o["pu"]) <= 0:
            raise HTTPException(409, f"{o['numero']} n'a pas de prix de vente : fixez-le sur l'OF avant de facturer")
        rows.append({"of_id": o["id"], "produit_id": o["produit_id"],
                     "designation": f"{o['produit_nom'] or 'Produit'} — {o['numero']}", "unite": o["unite"] or "u",
                     "quantite": D(o["quantite"]), "prix_unitaire_ht": D(o["pu"]),
                     "taux_tva": D(o["taux_tva"]) if o["taux_tva"] is not None else tva_def,
                     "soumis_fodec": bool(o["soumis_fodec"])})
    for l in services:
        if D(l.get("prix_unitaire_ht")) <= 0 or D(l.get("quantite")) <= 0:
            continue
        taux = l["taux_tva"] if l.get("taux_tva") is not None else l.get("p_tva")
        fodec = l["soumis_fodec"] if l.get("soumis_fodec") is not None else bool(l.get("p_fodec")) if l.get("produit_id") else False
        rows.append({"commande_ligne_id": l["id"], "produit_id": l.get("produit_id"), "designation": l["designation"],
                     "unite": l.get("unite") or "u", "quantite": D(l["quantite"]), "prix_unitaire_ht": D(l["prix_unitaire_ht"]),
                     "taux_tva": D(taux) if taux is not None else tva_def, "soumis_fodec": bool(fodec)})
    return cc, rows, waiting


def _acomptes_commande(cur, cc, acompte_ids):
    return _pick_acomptes(cur, [{"client_id": cc["client_id"], "commande_id": cc["id"]}], acompte_ids)


@router.get("/commande/{cmd_id}/a-facturer", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def commande_a_facturer(cmd_id: int, db=Depends(get_db)):
    """What "Facturer la commande" would invoice now (nothing saved)."""
    cfg = get_all_settings(db)
    from fiscal import client_regime
    with tx(db) as cur:
        cc, rows, waiting = _commande_a_facturer(cur, cmd_id, cfg)
        if not rows:
            return {"lignes": [], "en_production": waiting, "totaux": None, "acomptes": []}
        regime = client_regime(cur, cc["client_id"], date.today(), strict=False)
        chosen, libres = _acomptes_commande(cur, cc, None)
        lignes, tot, recap = _lines_from(rows, cfg, regime, chosen, what="de la commande")
    chosen_ids = {a["id"] for a in chosen}
    return serialize({"lignes": [_f(l) for l in lignes], "totaux": _f(tot), "tva_recap": [_f(r) for r in recap],
                      "en_production": waiting, "acomptes": [{**_f(a), "deduit": a["id"] in chosen_ids} for a in libres]})


@router.post("/from-commande/{cmd_id}", status_code=201, dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def create_facture_from_commande(cmd_id: int, request: Request, data: FactureFromCommande = None,
                                 user=Depends(get_current_user), db=Depends(get_db)):
    """One invoice (one stamp) for the order's finished OFs and its service lines not invoiced yet."""
    data = data or FactureFromCommande()
    cfg = get_all_settings(db)
    date_facture = data.date_facture or date.today()
    from routes.tresorerie_comptes import check_periode, check_not_future
    check_periode(db, date_facture, "La facture")
    check_not_future(date_facture, "La facture")
    from fiscal import client_regime
    with tx(db) as cur:
        cc, rows, waiting = _commande_a_facturer(cur, cmd_id, cfg, lock=True)
        if not rows:
            raise HTTPException(400, "Rien à facturer sur cette commande pour l'instant"
                                     + (f" : {', '.join(waiting)} en production" if waiting else ""))
        client_id = cc["client_id"]
        regime = client_regime(cur, client_id, date_facture)
        chosen, _ = _acomptes_commande(cur, cc, data.acompte_ids)
        if chosen:
            ids = sorted(a["id"] for a in chosen)
            cur.execute("SELECT id FROM factures WHERE id = ANY(%s) ORDER BY id FOR UPDATE", (ids,))
            # Then look again: another invoice may have deducted one, or a credit note been made, meanwhile
            chosen, _ = _acomptes_commande(cur, cc, data.acompte_ids)
            if sorted(a["id"] for a in chosen) != ids:
                raise HTTPException(409, "Un acompte vient d'être déduit sur une autre facture : recommencez")
        lignes, tot, recap = _lines_from(rows, cfg, regime, chosen, what="de la commande")
        cur.execute("SELECT nom, delai_paiement_jours FROM clients WHERE id=%s", (client_id,))
        client = cur.fetchone() or {}
        delai = client.get("delai_paiement_jours")
        if delai is None:
            try:
                delai = int(float(cfg.get("delai_paiement_jours", 30)))
            except Exception:
                delai = 30
        date_echeance = data.date_echeance or (date_facture + timedelta(days=int(delai)))
        if date_echeance < date_facture:
            raise HTTPException(400, "L'échéance est avant la date de facture")
        from routes.factures import provisional_placeholder, draft_numero
        numero = provisional_placeholder()
        taux_header = max(r["taux_tva"] for r in recap)
        notes = (data.notes or "").strip() or f"Commande {cc['numero']}"
        cur.execute("""
            INSERT INTO factures (numero, source, client_id, client_nom, commande_id, date_facture, date_echeance,
                                  montant_ht, montant_fodec, taux_tva, montant_tva, timbre, montant_ttc,
                                  montant_paye, statut, notes, created_by, regime_tva, mention_fiscale)
            VALUES (%s,'COMMANDE',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,0,'BROUILLON',%s,%s,%s,%s) RETURNING id
        """, (numero, client_id, client.get("nom") or cc.get("client_nom"), cc["id"], date_facture, date_echeance,
              tot["montant_ht"], tot["montant_fodec"], taux_header, tot["montant_tva"], tot["timbre"],
              tot["montant_ttc"], notes, user.get("id"), regime["regime"], regime["mention"]))
        fid = cur.fetchone()["id"]
        numero = draft_numero(cur, fid)
        cur.execute("UPDATE factures SET numero=%s WHERE id=%s", (numero, fid))
        for l in lignes:
            cur.execute("""
                INSERT INTO facture_lignes (facture_id, of_id, commande_ligne_id, produit_id, designation, unite,
                                            quantite, prix_unitaire_ht, remise_pct, montant_ht, soumis_fodec,
                                            montant_fodec, taux_tva, montant_tva, montant_ttc, acompte_facture_id)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            """, (fid, l.get("of_id"), l.get("commande_ligne_id"), l.get("produit_id"), l["designation"][:500], l.get("unite"),
                  l["quantite"], l["prix_unitaire_ht"], l["remise_pct"], l["montant_ht"], l["soumis_fodec"],
                  l["montant_fodec"], l["taux_tva"], l["montant_tva"], l["montant_ttc"], l.get("acompte_facture_id")))
    try:
        log_activity(db, action="FACTURE_CREATE", entity_type="FACTURE", entity_id=fid, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request.client else None,
                     changes_summary=f"Facture {numero} de la commande {cc['numero']} — {float(tot['montant_ttc']):.3f} TND TTC")
    except Exception as e:
        logger.warning(f"log_activity failed for facture {numero}: {e}")
    from routes.creances_ext import auto_retenue
    auto_retenue(db, fid, user)
    return facture_detail(db, fid)


@router.get("/a-facturer", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def a_facturer(db=Depends(get_db)):
    """Everything waiting for an invoice, one row per draft it would give, oldest first:
      BL        the delivered stock BLs of a customer (POST /from-bls);
      COMMANDE  an order with a finished OF, its service lines included (POST /from-commande);
      OF        a finished OF without an order (POST /from-of).
    Orders made only of services are not listed: nothing here says that the work is done.
    ``blocage``: why it cannot be invoiced as it stands (no selling price)."""
    out = []
    for r in _rows(q(db, f"""
        SELECT bl.client_id, c.nom AS client_nom, ARRAY_AGG(bl.id ORDER BY bl.id) AS bl_ids,
               ARRAY_AGG(bl.numero ORDER BY bl.id) AS documents, MIN(bl.date_livraison)::date AS depuis,
               COALESCE(SUM(bl.montant_ht), 0) AS montant_ht
        {_TO_INVOICE_SQL} AND bl.client_id IS NOT NULL GROUP BY bl.client_id, c.nom""")):
        out.append({**r, "type": "BL", "id": r["client_id"], "blocage": None})
    ofs = _rows(q(db, f"""
        SELECT o.id, o.numero, cc.id AS commande_id, cc.numero AS commande_numero,
               COALESCE(o.client_id, cc.client_id) AS client_id, COALESCE(c.nom, cc.client_nom) AS client_nom,
               COALESCE(o.quantite_facturee, o.quantite) * COALESCE(NULLIF(o.produit_prix_snapshot, 0), p.prix_vente_ht, 0) AS montant_ht,
               COALESCE((SELECT MAX(x.fin) FROM of_operations x WHERE x.of_id = o.id), o.updated_at)::date AS depuis
        FROM ordres_fabrication o
        LEFT JOIN commandes_client cc ON cc.id = o.commande_id AND cc.statut <> 'ANNULEE'
        LEFT JOIN clients c ON c.id = COALESCE(o.client_id, cc.client_id)
        LEFT JOIN produits p ON p.id = o.produit_id
        WHERE o.statut = 'COMPLETED' AND {OF_FACTURE_SQL.format(o="o")} IS NULL
        ORDER BY o.id"""))
    commandes = OrderedDict()
    for o in ofs:
        if o["commande_id"]:
            commandes.setdefault(o["commande_id"], []).append(o)
        else:
            out.append({"type": "OF", "id": o["id"], "client_id": o["client_id"], "client_nom": o["client_nom"], "bl_ids": [],
                        "documents": [o["numero"]], "depuis": o["depuis"], "montant_ht": o["montant_ht"],
                        "blocage": None if D(o["montant_ht"]) > 0 else f"{o['numero']} n'a pas de prix de vente"})
    if commandes:
        cfg = get_all_settings(db)
        with tx(db) as cur:
            for cid, group in commandes.items():
                montant, blocage = sum((D(o["montant_ht"]) for o in group), Decimal(0)), None
                try:
                    _, lines, _ = _commande_a_facturer(cur, cid, cfg)
                    montant = sum((line_amounts(l["quantite"], l["prix_unitaire_ht"], 0, l["taux_tva"], False, 0)["montant_ht"]
                                   for l in lines), Decimal(0))
                except HTTPException as e:
                    blocage = str(e.detail)
                out.append({"type": "COMMANDE", "id": cid, "client_id": group[0]["client_id"], "client_nom": group[0]["client_nom"],
                            "bl_ids": [], "documents": [group[0]["commande_numero"], *(o["numero"] for o in group)],
                            "depuis": min((o["depuis"] for o in group if o["depuis"]), default=None),
                            "montant_ht": montant, "blocage": blocage})
    out.sort(key=lambda r: (r["depuis"] or date.max, r["client_nom"] or "", r["type"], r["id"]))
    return serialize([{**r, "cle": f"{r['type']}-{r['id']}", "montant_ht": float(r3(D(r["montant_ht"])))} for r in out])


# ════════════════════════════════════════════════════════════════
#  Detail (lines + VAT recap) — used by GET /api/factures/{id}
# ════════════════════════════════════════════════════════════════

def facture_lignes_and_recap(db, facture_id: int):
    lignes = serialize(_rows(q(db, """
        SELECT fl.*, bl.numero AS bl_numero, p.code AS produit_code, fa.numero AS acompte_numero
        FROM facture_lignes fl
        LEFT JOIN bons_livraison bl ON bl.id = fl.bl_id
        LEFT JOIN produits p ON p.id = fl.produit_id
        LEFT JOIN factures fa ON fa.id = fl.acompte_facture_id
        WHERE fl.facture_id = %s ORDER BY fl.id
    """, (facture_id,))))
    recap = serialize(_rows(q(db, """
        SELECT taux_tva, SUM(montant_ht + montant_fodec) AS base, SUM(montant_tva) AS montant_tva
        FROM facture_lignes WHERE facture_id = %s GROUP BY taux_tva ORDER BY taux_tva
    """, (facture_id,))))
    bls = serialize(_rows(q(db, """
        SELECT DISTINCT bl.id, bl.numero, bl.date_livraison
        FROM facture_lignes fl JOIN bons_livraison bl ON bl.id = fl.bl_id
        WHERE fl.facture_id = %s ORDER BY bl.date_livraison, bl.id
    """, (facture_id,))))
    return lignes, recap, bls


# The customers' own order numbers behind an invoice ``f``: its order, its OFs' orders, its delivery notes' orders
REFERENCES_CLIENT_SQL = """
    SELECT STRING_AGG(DISTINCT cr.reference_client, ', ') FROM commandes_client cr
    WHERE cr.reference_client IS NOT NULL AND cr.id IN (
        SELECT f.commande_id
        UNION SELECT o.commande_id FROM ordres_fabrication o WHERE o.id = f.of_id
        UNION SELECT o.commande_id FROM facture_lignes fl JOIN ordres_fabrication o ON o.id = fl.of_id WHERE fl.facture_id = f.id
        UNION SELECT COALESCE(bl.commande_id, o.commande_id) FROM facture_lignes fl JOIN bons_livraison bl ON bl.id = fl.bl_id
              LEFT JOIN ordres_fabrication o ON o.id = bl.of_id WHERE fl.facture_id = f.id)"""


def facture_detail(db, facture_id: int):
    f = q(db, f"""
        SELECT f.*, COALESCE(c.nom, f.client_nom, 'Inconnu') AS client_name,
               c.matricule_fiscal, c.adresse AS client_adresse, c.ville AS client_ville, c.pays AS client_pays,
               c.telephone AS client_tel, (f.montant_ttc - f.montant_paye) AS reste_a_payer,
               cc.numero AS commande_numero, ({REFERENCES_CLIENT_SQL}) AS reference_client
        FROM factures f LEFT JOIN clients c ON c.id = f.client_id
        LEFT JOIN commandes_client cc ON cc.id = f.commande_id WHERE f.id = %s
    """, (facture_id,), fetch_one=True)
    if not f:
        raise HTTPException(404, "Facture introuvable")
    f = serialize(f)
    f["lignes"], f["tva_recap"], f["bls"] = facture_lignes_and_recap(db, facture_id)
    f["retenue"] = serialize(q(db, """SELECT * FROM retenues_clients WHERE facture_id=%s AND statut<>'ANNULE'
                                      ORDER BY id DESC LIMIT 1""", (facture_id,), fetch_one=True))
    return f


# ════════════════════════════════════════════════════════════════
#  PDF of an invoice with lines
# ════════════════════════════════════════════════════════════════

@router.get("/{facture_id}/pdf")
def facture_pdf(facture_id: int, duplicata: bool = False, user=Depends(require_pdf_roles(FINANCE_ROLES)), db=Depends(get_db)):
    """``?duplicata=1`` reprints an ISSUED invoice marked "DUPLICATA": same number, date and amounts,
    read-only (no new invoice, no new number, nothing billed again)."""
    buf, fname = _facture_pdf(db, facture_id, duplicata)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="{fname}"'})


@router.post("/{facture_id}/email", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def facture_email(facture_id: int, data: EmailRequest, db=Depends(get_db)):
    f = facture_detail(db, facture_id)
    if f.get("statut") in ("BROUILLON", "ANNULE", "ANNULEE"):
        raise HTTPException(400, "Seule une facture émise peut être envoyée.")
    buf, _ = _facture_pdf(db, facture_id, False)
    return send_document(db, data, "Facture", f["numero"], buf.getvalue(), get_all_settings(db).get("societe_nom"))


@router.get("/{facture_id}/versions", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_versions(facture_id: int, db=Depends(get_db)):
    """The versions of an issued invoice replaced by a price change, newest first."""
    return serialize(_rows(q(db, """SELECT id, created_at, motif, par_nom, (contenu->>'montant_ttc')::numeric AS montant_ttc
                                    FROM facture_versions WHERE facture_id=%s ORDER BY id DESC""", (facture_id,))))


@router.get("/{facture_id}/versions/{version_id}/pdf")
def version_pdf(facture_id: int, version_id: int, user=Depends(require_pdf_roles(FINANCE_ROLES)), db=Depends(get_db)):
    """A replaced version, as it was issued, marked as replaced."""
    v = q(db, "SELECT contenu, created_at FROM facture_versions WHERE id=%s AND facture_id=%s", (version_id, facture_id), fetch_one=True)
    if not v:
        raise HTTPException(404, "Version introuvable")
    f = dict(v["contenu"], _mention_doc=f"VERSION REMPLACÉE le {v['created_at'].strftime('%d/%m/%Y')} : ne plus utiliser.")
    buf, _ = _facture_pdf(db, facture_id, False, f)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="{f["numero"]}-version-{version_id}.pdf"'})


def _facture_pdf(db, facture_id: int, duplicata: bool, version: dict = None):
    from routes.devis import _load_cfg
    from pdf_branding import apply_template
    f = version or facture_detail(db, facture_id)
    if not version:
        v = q(db, "SELECT MAX(created_at) AS le FROM facture_versions WHERE facture_id=%s", (facture_id,), fetch_one=True)
        if v and v["le"]:
            f["_mention_doc"] = f"Facture modifiée le {v['le'].strftime('%d/%m/%Y')} : annule et remplace la version précédente du même numéro."
    if duplicata:
        if f.get("statut") in ("BROUILLON", "ANNULE", "ANNULEE"):
            raise HTTPException(400, "Un duplicata n'existe que pour une facture émise.")
        f["_duplicata"] = True
    if not f["lignes"]:
        f["lignes"], f["tva_recap"] = _header_only_lines(db, f)
    cfg, s = _load_cfg(db)
    cfg = apply_template(db, cfg, client_id=f.get("client_id"))
    if f.get("source") == "ACOMPTE":
        f["_titre"] = "FACTURE D'ACOMPTE"
        if f.get("commande_numero"):
            f["_ref"] = f"Commande : {f['commande_numero']}"
    if f.get("reference_client"):
        f["_ref"] = "   ·   ".join(x for x in (f.get("_ref"), f"Votre commande : {f['reference_client']}") if x)
    buf = render_facture_pdf(f, cfg, s)
    fname = f'{f["numero"]}-duplicata.pdf' if duplicata else f'{f["numero"]}.pdf'
    return buf, fname


def _header_only_lines(db, f):
    """Invoices made from an OF before invoices carried lines: one line rebuilt from the header
    (the OF's product and quantity when known), so they print like the others."""
    ht, fodec, tva = (float(f.get(k) or 0) for k in ("montant_ht", "montant_fodec", "montant_tva"))
    taux = float(f.get("taux_tva") or 0)
    of = q(db, """SELECT o.numero, o.quantite, p.nom AS produit_nom, p.code AS produit_code
                  FROM ordres_fabrication o LEFT JOIN produits p ON p.id = o.produit_id WHERE o.id=%s""",
           (f.get("of_id"),), fetch_one=True) if f.get("of_id") else None
    qte = float((of or {}).get("quantite") or 1) or 1
    des = f"{of.get('produit_nom') or 'Produit'} — {of.get('numero')}" if of else f"Facture {f.get('numero')}"
    line = {"designation": des, "produit_code": (of or {}).get("produit_code"), "quantite": qte, "unite": "u",
            "prix_unitaire_ht": round(ht / qte, 3), "remise_pct": 0, "taux_tva": taux, "montant_ht": ht,
            "montant_fodec": fodec, "montant_tva": tva}
    return [line], [{"taux_tva": taux, "base": round(ht + fodec, 3), "montant_tva": tva}]


def _wrap(text, font, size, width):
    from pdf_facture import wrap
    return wrap(text, font, size, width)


def render_facture_pdf(f: dict, cfg: dict, s: dict) -> io.BytesIO:
    """The customer invoice as printed (pdf_facture): standard layout, or the layout drawn in
    the template designer when ``cfg`` carries one (pdf_branding.apply_template)."""
    from pdf_facture import render
    return render(f, cfg, s)


def sample_facture(nb_lignes: int = 3) -> dict:
    """Example invoice for the look / template previews."""
    from pdf_facture import sample_facture as _sample
    return _sample(nb_lignes)


# ════════════════════════════════════════════════════════════════
#  Down-payment invoices (factures d'acompte)
# ════════════════════════════════════════════════════════════════

@router.get("/acomptes", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_acomptes(commande_id: Optional[int] = None, client_id: Optional[int] = None, db=Depends(get_db)):
    """Down-payment invoices of an order (or a customer), with where each one was deducted."""
    if not commande_id and not client_id:
        raise HTTPException(400, "commande_id ou client_id requis")
    where, params = ("f.commande_id = %s", [commande_id]) if commande_id else ("f.client_id = %s", [client_id])
    rows = q(db, f"""
        SELECT f.id, f.numero, f.date_facture, f.statut, f.montant_ht, f.montant_tva, f.montant_ttc,
               f.montant_paye, f.commande_id, cc.numero AS commande_numero,
               {_avoirs_sql('montant_ht')} AS montant_avoir_ht,
               {DEDUCTION_ACOMPTE_SQL} AS deduit_sur
        FROM factures f LEFT JOIN commandes_client cc ON cc.id = f.commande_id
        WHERE f.source = 'ACOMPTE' AND {where}
        ORDER BY f.date_facture, f.id
    """, params)
    return serialize(_rows(rows))


@router.post("/acompte", status_code=201, dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def create_acompte(data: AcompteCreate, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Draft down-payment invoice on a customer order: one line (amount HT, or a percentage of
    the order HT) at the order's VAT rate (none for an exempt / suspended / export customer),
    no FODEC, the stamp duty unless the customer is exempt from it. Once issued, it is deducted
    on the invoice of the order's BLs."""
    if (data.montant_ht is None) == (data.pourcentage is None):
        raise HTTPException(400, "Indiquez un montant HT ou un pourcentage")
    cfg = get_all_settings(db)
    _, fodec_rate, timbre = company_rates(cfg)
    date_facture = data.date_facture or date.today()
    date_echeance = data.date_echeance or date_facture
    if date_echeance < date_facture:
        raise HTTPException(400, "L'échéance est avant la date de facture")
    from routes.tresorerie_comptes import check_periode
    check_periode(db, date_facture, "La facture")
    from routes.tresorerie_comptes import check_not_future
    check_not_future(date_facture, "La facture")
    from fiscal import client_regime
    from routes.factures import provisional_placeholder, draft_numero
    with tx(db) as cur:
        cur.execute("""SELECT cc.*, c.nom AS client_nom_actuel FROM commandes_client cc
                       LEFT JOIN clients c ON c.id = cc.client_id WHERE cc.id=%s FOR UPDATE OF cc""",
                    (data.commande_id,))
        cmd = cur.fetchone()
        if not cmd:
            raise HTTPException(404, "Commande introuvable")
        if cmd["statut"] == "ANNULEE":
            raise HTTPException(409, "Commande annulée")
        if not cmd.get("client_id"):
            raise HTTPException(400, "La commande n'a pas de client")
        cmd_ht = D(cmd["montant_ht"] or 0)
        ht = D(data.montant_ht) if data.montant_ht is not None else (cmd_ht * D(data.pourcentage) / 100)
        ht = ht.quantize(Decimal("0.001"))
        if ht <= 0:
            raise HTTPException(400, "Montant d'acompte nul")
        cur.execute(f"""SELECT COALESCE(SUM(f.montant_ht - {_avoirs_sql('montant_ht')}), 0) AS s FROM factures f
                        WHERE f.source='ACOMPTE' AND f.commande_id=%s AND f.statut<>'ANNULEE'""", (cmd["id"],))
        deja = D(cur.fetchone()["s"])
        if cmd_ht > 0 and deja + ht > cmd_ht + Decimal("0.001"):
            raise HTTPException(400, f"Les acomptes dépasseraient le montant HT de la commande "
                                     f"({float(deja):.3f} déjà facturés sur {float(cmd_ht):.3f})")
        regime = client_regime(cur, cmd["client_id"], date_facture)
        taux = Decimal(0) if regime.get("sans_tva") else D(cmd.get("taux_tva") or 0)
        if regime.get("sans_timbre"):
            timbre = Decimal("0.000")
        a = line_amounts(1, ht, 0, taux, False, fodec_rate)
        ttc = a["montant_ttc"] + timbre
        pct = f"{float(ht / cmd_ht * 100):.4g} % " if cmd_ht > 0 else ""
        designation = (data.designation or "").strip() or f"Acompte {pct}sur la commande {cmd['numero']}"
        numero = provisional_placeholder()
        cur.execute("""
            INSERT INTO factures (numero, source, client_id, client_nom, commande_id, date_facture, date_echeance,
                                  montant_ht, montant_fodec, taux_tva, montant_tva, timbre, montant_ttc,
                                  montant_paye, statut, notes, created_by, regime_tva, mention_fiscale)
            VALUES (%s,'ACOMPTE',%s,%s,%s,%s,%s,%s,0,%s,%s,%s,%s,0,'BROUILLON',%s,%s,%s,%s) RETURNING id
        """, (numero, cmd["client_id"], cmd.get("client_nom_actuel") or cmd.get("client_nom"), cmd["id"],
              date_facture, date_echeance, a["montant_ht"], taux, a["montant_tva"], timbre, ttc,
              (data.notes or "").strip() or None, user.get("id"), regime["regime"], regime["mention"]))
        fid = cur.fetchone()["id"]
        numero = draft_numero(cur, fid)
        cur.execute("UPDATE factures SET numero=%s WHERE id=%s", (numero, fid))
        cur.execute("""
            INSERT INTO facture_lignes (facture_id, designation, unite, quantite, prix_unitaire_ht, remise_pct,
                                        montant_ht, soumis_fodec, montant_fodec, taux_tva, montant_tva, montant_ttc)
            VALUES (%s,%s,'forfait',1,%s,0,%s,FALSE,0,%s,%s,%s)
        """, (fid, designation[:500], ht, a["montant_ht"], taux, a["montant_tva"], a["montant_ttc"]))
    try:
        log_activity(db, action="FACTURE_CREATE", entity_type="FACTURE", entity_id=fid, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request.client else None,
                     changes_summary=f"Facture d'acompte {numero} sur {cmd['numero']} — {float(ttc):.3f} TND TTC")
    except Exception as e:
        logger.warning(f"log_activity failed for acompte {numero}: {e}")
    from routes.creances_ext import auto_retenue
    auto_retenue(db, fid, user)
    return facture_detail(db, fid)


@router.post("/preview-of/{of_id}/pdf", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def preview_facture_from_of_pdf(of_id: int, request: Request, data: dict = None,
                                user=Depends(get_current_user), db=Depends(get_db)):
    """The invoice of an OF being prepared, rendered as it will print (customer template
    included). Nothing is saved: the draft, its number and a price typed here are rolled back."""
    from routes.factures import create_facture_from_of

    def run():
        f = create_facture_from_of(of_id, request, data=data or {}, user=user, db=db)
        exe(db, "UPDATE factures SET numero=%s WHERE id=%s", ("APERÇU", f["id"]))
        return facture_pdf(f["id"], user=user, db=db)
    return preview_rollback(db, run)


@router.post("/preview-bls/pdf", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def preview_facture_from_bls_pdf(data: FactureFromBLs, request: Request,
                                 user=Depends(get_current_user), db=Depends(get_db)):
    """The invoice being prepared, rendered as it will print. Nothing is saved:
    the draft, its number and the BL links are rolled back."""
    def run():
        f = create_facture_from_bls(data, request, user=user, db=db)
        exe(db, "UPDATE factures SET numero=%s WHERE id=%s", ("APERÇU", f["id"]))
        return facture_pdf(f["id"], user=user, db=db)
    return preview_rollback(db, run)
