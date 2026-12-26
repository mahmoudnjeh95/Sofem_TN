"""
SOFEM — Côté client : avoirs, retenue à la source, abandons de créance,
remboursements, soldes d'ouverture, plafond de crédit.

How an invoice is settled
  factures.montant_paye = cash payments (encaissements, chèques, traites, espèces)
                        + credit notes allocated to it (avoir_affectations)
                        + withholding made by the customer (retenues_clients)
                        + write-offs (abandons_creances)
  The non-cash parts are also kept in montant_avoir / montant_retenue / montant_abandon.
  tresorerie._recompute_facture_paid does the sum; everything that reads
  "reste = TTC − payé" (créances, échéanciers, open invoices…) stays right.

Avoir (credit note) — issued at once, never edited; cancelling makes it ANNULE.
  • Invoice with lines (from BLs): per line, quantity and unit price to credit and
    what happens to the goods:
        REMETTRE  goods back in stock, on the lots they left from (ENTREE movements)
        PERTE     goods came back but are thrown away (no stock movement, cost kept)
        AUCUN     no goods (price correction / rabais)
    Goods credited ≤ quantity invoiced; HT credited ≤ the line's HT.
  • Invoice without lines (OF, opening balance): one amount HT + VAT rate.
  • The timbre is never credited. The avoir first settles its own invoice; what is
    left is customer credit, used on another invoice or refunded.

Customer credit = advances (payments not allocated) + credit notes not allocated,
minus refunds. Encours (for the credit limit) = what is left on open invoices
+ delivered stock BLs not invoiced yet.
"""
import io
import logging
from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_DOWN
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from auth import get_current_user, get_pdf_user, require_pdf_roles, require_roles_decorator
from database import atomic, get_db, log_activity, q, serialize, temp_numero
from routes.settings import get_all_settings
from routes.ventes_stock import D, EPS, Q4, company_rates, line_amounts, r3, tx, _post_movement, _rows, _user_nom
from safe import swallow

logger = logging.getLogger("sofem-creances-ext")

FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
CHIEF_ROLES = ["ADMIN", "MANAGER"]

router_avoirs = APIRouter(prefix="/api/avoirs", tags=["avoirs"])
router_retenues = APIRouter(prefix="/api/retenues", tags=["retenues"])
router_remb = APIRouter(prefix="/api/remboursements", tags=["remboursements"])
router_misc = APIRouter(tags=["creances-ext"])   # /api/factures/…, /api/abandons, /api/clients/{id}/situation

STOCK_ACTIONS = {"REMETTRE", "PERTE", "AUCUN"}
REMB_METHODES = {"ESPECES", "VIREMENT", "CHEQUE"}


# ════════════════════════════════════════════════════════════════
#  Helpers
# ════════════════════════════════════════════════════════════════

def next_numero(cur, table: str, prefix: str, day: Optional[date] = None, column: str = "numero") -> str:
    """PREFIX-YYYY-NNN, gap-free per year, safe against two users at once."""
    year = (day or date.today()).year
    cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (f"{table}:{prefix}:{year}",))
    cur.execute(f"""SELECT COALESCE(MAX(CAST(SPLIT_PART({column}, '-', 3) AS INTEGER)), 0) + 1 AS n
                    FROM {table} WHERE {column} ~ %s""", (f"^{prefix}-{year}-[0-9]+$",))
    return f"{prefix}-{year}-{int(cur.fetchone()['n']):03d}"


def recompute(db, facture_ids):
    from routes.tresorerie import _recompute_facture_paid
    for fid in {f for f in facture_ids if f}:
        _recompute_facture_paid(db, fid)


def _audit(db, user, request, action, entity, eid, numero, summary):
    try:
        log_activity(db, action=action, entity_type=entity, entity_id=eid, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None,
                     changes_summary=summary)
    except Exception as e:
        logger.warning(f"audit {action} {numero}: {e}")


def _run(cur_or_db, sql, params=(), one=False):
    if hasattr(cur_or_db, "execute"):
        cur_or_db.execute(sql, params)
        return cur_or_db.fetchone() if one else cur_or_db.fetchall()
    return q(cur_or_db, sql, params, fetch_one=one)


def _facture_reste(cur, facture_id):
    """Left to settle: a cheque, bill or instalment received but not cashed yet already covers its part."""
    from routes.encaissements import PENDING_SQL
    cur.execute(f"SELECT f.montant_ttc - f.montant_paye - {PENDING_SQL} AS reste FROM factures f WHERE f.id=%s", (facture_id,))
    r = cur.fetchone()
    return D(r["reste"]) if r else Decimal(0)


def _reduire_retenue(cur, avoir_id, facture_id, tot):
    """A credit note lowers what the customer will withhold on the invoice. Only an expected withholding moves: one with
    its certificate is done. What was taken off is kept on the credit note, to give it back if it is cancelled."""
    cur.execute("SELECT * FROM retenues_clients WHERE facture_id=%s AND statut='ATTENDU' FOR UPDATE", (facture_id,))
    r = cur.fetchone()
    if not r:
        return
    ir, tva = D(r["montant"]) - D(r["montant_tva_retenue"]), D(r["montant_tva_retenue"])
    base = min(D(r["base"]), D(tot["montant_ttc"]))
    if D(r["base"]) - base <= EPS:   # everything is credited: nothing left to withhold on
        d_ir, d_tva = ir, tva
    else:
        d_ir = min(ir, r3(base * D(r["taux"]) / 100))
        d_tva = min(tva, r3(D(tot["montant_tva"]) * D(r["taux_tva_retenue"]) / 100))
    reste = ir + tva - d_ir - d_tva
    cur.execute("""UPDATE retenues_clients SET base = base - %s, montant=%s, montant_ir=%s, montant_tva_retenue=%s, statut=%s WHERE id=%s""",
                (base, reste, ir - d_ir, tva - d_tva, "ATTENDU" if reste > EPS else "ANNULE", r["id"]))
    cur.execute("UPDATE avoirs SET retenue_id=%s, retenue_base=%s, retenue_ir=%s, retenue_tva=%s WHERE id=%s",
                (r["id"], base, d_ir, d_tva, avoir_id))


def _rendre_retenue(cur, a):
    """Cancelled credit note: the expected withholding is what it was (unless its certificate came, or it was cancelled by hand)."""
    if not a.get("retenue_id"):
        return
    cur.execute("SELECT * FROM retenues_clients WHERE id=%s FOR UPDATE", (a["retenue_id"],))
    r = cur.fetchone()
    if not r or not (r["statut"] == "ATTENDU" or (r["statut"] == "ANNULE" and D(r["montant"]) <= EPS)):
        return
    cur.execute("SELECT 1 FROM retenues_clients WHERE facture_id=%s AND id<>%s AND statut<>'ANNULE'", (r["facture_id"], r["id"]))
    if cur.fetchone():
        return   # another withholding was typed since
    ir, tva = D(a["retenue_ir"]), D(a["retenue_tva"])
    cur.execute("""UPDATE retenues_clients SET base = base + %s, montant = montant + %s, montant_ir = COALESCE(montant_ir, 0) + %s,
                       montant_tva_retenue = montant_tva_retenue + %s, statut='ATTENDU' WHERE id=%s""",
                (a["retenue_base"], ir + tva, ir, tva, r["id"]))


def avoir_disponible(cur_or_db, avoir_id) -> Decimal:
    r = _run(cur_or_db, """
        SELECT av.montant_ttc
             - COALESCE((SELECT SUM(montant) FROM avoir_affectations WHERE avoir_id = av.id), 0)
             - COALESCE((SELECT SUM(montant) FROM remboursements_clients
                         WHERE avoir_id = av.id AND statut = 'VALIDE'), 0) AS dispo
        FROM avoirs av WHERE av.id = %s AND av.statut = 'VALIDE'
    """, (avoir_id,), one=True)
    return D((r or {}).get("dispo"))


def avance_disponible(cur_or_db, enc_id) -> Decimal:
    """Unallocated part of a confirmed payment, minus what was refunded."""
    r = _run(cur_or_db, """
        SELECT e.montant
             - COALESCE((SELECT SUM(montant_affecte) FROM encaissement_affectations WHERE encaissement_id = e.id), 0)
             - COALESCE((SELECT SUM(montant) FROM remboursements_clients
                         WHERE encaissement_id = e.id AND statut = 'VALIDE'), 0) AS dispo
        FROM encaissements e
        WHERE e.id = %s AND e.statut NOT IN ('REFUSE','ANNULE')
          AND (e.statut <> 'EN_ATTENTE' OR e.rapproche = TRUE)
    """, (enc_id,), one=True)
    return D((r or {}).get("dispo"))


def encours_client(cur_or_db, client_id) -> dict:
    """What the customer owes now: open invoices + delivered stock BLs not invoiced."""
    r = _run(cur_or_db, """
        SELECT
          COALESCE((SELECT SUM(montant_ttc - montant_paye) FROM factures
                    WHERE client_id = %s AND statut NOT IN ('ANNULEE','BROUILLON')
                      AND montant_ttc - montant_paye > 0.0005), 0) AS factures,
          COALESCE((SELECT SUM(f.montant_ttc - f.montant_paye) FROM factures f
                    WHERE f.client_id = %s AND f.statut = 'BROUILLON'), 0) AS brouillons,
          COALESCE((SELECT SUM(bl.montant_ttc) FROM bons_livraison bl
                    LEFT JOIN factures f ON f.id = bl.facture_id
                    WHERE bl.client_id = %s AND bl.type_bl = 'STOCK'
                      AND bl.statut IN ('LIVRE','LIVRE_PARTIEL')
                      AND (bl.facture_id IS NULL OR f.statut = 'ANNULEE')), 0) AS bl_non_factures
    """, (client_id, client_id, client_id), one=True) or {}
    fac, brou, bl = D(r.get("factures")), D(r.get("brouillons")), D(r.get("bl_non_factures"))
    return {"factures": fac, "brouillons": brou, "bl_non_factures": bl, "total": fac + brou + bl}


def credit_client(cur_or_db, client_id) -> dict:
    av = _rows(_run(cur_or_db, "SELECT id FROM encaissements WHERE client_id=%s", (client_id,)))
    avances = sum((max(Decimal(0), avance_disponible(cur_or_db, r["id"])) for r in av), Decimal(0))
    ao = _rows(_run(cur_or_db, "SELECT id FROM avoirs WHERE client_id=%s AND statut='VALIDE'", (client_id,)))
    avoirs = sum((max(Decimal(0), avoir_disponible(cur_or_db, r["id"])) for r in ao), Decimal(0))
    return {"avances": avances, "avoirs": avoirs, "total": avances + avoirs}


def check_plafond(cur, client_id, montant_nouveau: Decimal, forcer: bool, user: dict):
    """Server-side credit limit check for a sale. Raises 409 when exceeded,
    unless an ADMIN/MANAGER explicitly forces it."""
    cur.execute("SELECT nom, plafond_credit FROM clients WHERE id=%s", (client_id,))
    c = cur.fetchone()
    if not c or c.get("plafond_credit") is None:
        return None
    plafond = D(c["plafond_credit"])
    enc = encours_client(cur, client_id)
    total = enc["total"] + montant_nouveau
    if total <= plafond + EPS:
        return None
    msg = (f"Plafond de crédit dépassé pour {c['nom']}: encours {r3(enc['total'])} + cette vente "
           f"{r3(montant_nouveau)} = {r3(total)} TND > plafond {r3(plafond)} TND")
    if forcer and (user or {}).get("role") in CHIEF_ROLES:
        return msg  # allowed, the caller logs it
    raise HTTPException(409, msg + ("" if (user or {}).get("role") in CHIEF_ROLES
                                    else " — un responsable peut forcer la vente"))


def _f(v):
    return float(v) if isinstance(v, Decimal) else v


# ════════════════════════════════════════════════════════════════
#  AVOIRS
# ════════════════════════════════════════════════════════════════

class AvoirLigneIn(BaseModel):
    facture_ligne_id: int
    quantite: float
    prix_unitaire_ht: Optional[float] = None
    action_stock: str = "AUCUN"


class AvoirCreate(BaseModel):
    facture_id: int
    motif: str
    date_avoir: Optional[date] = None
    lignes: Optional[List[AvoirLigneIn]] = None
    # Invoices without lines: one amount
    montant_ht: Optional[float] = None
    taux_tva: Optional[float] = None
    designation: Optional[str] = None


class AvoirAffecter(BaseModel):
    facture_id: int
    montant: Optional[float] = None


class Annulation(BaseModel):
    motif: str


def _credited_by_line(cur, facture_id):
    """Per invoice line: goods already credited (qty) and amounts already credited."""
    cur.execute("""
        SELECT al.facture_ligne_id,
               COALESCE(SUM(al.quantite) FILTER (WHERE al.action_stock IN ('REMETTRE','PERTE')), 0) AS qte_retour,
               COALESCE(SUM(al.montant_ht), 0) AS ht,
               COALESCE(SUM(al.montant_fodec), 0) AS fodec, COALESCE(SUM(al.montant_tva), 0) AS tva
        FROM avoir_lignes al JOIN avoirs av ON av.id = al.avoir_id
        WHERE av.facture_id = %s AND av.statut = 'VALIDE' AND al.facture_ligne_id IS NOT NULL
        GROUP BY al.facture_ligne_id
    """, (facture_id,))
    return {r["facture_ligne_id"]: r for r in cur.fetchall()}


@router_avoirs.get("/preparation/{facture_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def avoir_preparation(facture_id: int, db=Depends(get_db)):
    """What can still be credited on an invoice, line by line."""
    with tx(db) as cur:
        cur.execute("""SELECT f.*, COALESCE(c.nom, f.client_nom) AS client_name FROM factures f
                       LEFT JOIN clients c ON c.id = f.client_id WHERE f.id=%s""", (facture_id,))
        f = cur.fetchone()
        if not f:
            raise HTTPException(404, "Facture introuvable")
        cur.execute("""SELECT fl.*, bll.materiau_id, bll.cout_unitaire, bl.numero AS bl_numero
                       FROM facture_lignes fl LEFT JOIN bl_lignes bll ON bll.id = fl.bl_ligne_id
                       LEFT JOIN bons_livraison bl ON bl.id = fl.bl_id
                       WHERE fl.facture_id=%s ORDER BY fl.id""", (facture_id,))
        lignes = cur.fetchall()
        done = _credited_by_line(cur, facture_id)
        cur.execute("SELECT COALESCE(SUM(montant_ttc),0) AS t FROM avoirs WHERE facture_id=%s AND statut='VALIDE'",
                    (facture_id,))
        deja = D(cur.fetchone()["t"])
        cur.execute("SELECT COALESCE(SUM(montant_ht),0) AS t FROM avoirs WHERE facture_id=%s AND statut='VALIDE'",
                    (facture_id,))
        ht_deja = D(cur.fetchone()["t"])
    out = []
    for l in lignes:
        d = done.get(l["id"], {})
        ht_left = max(Decimal(0), D(l["montant_ht"]) - D(d.get("ht")))
        # Quantity still creditable at the invoiced price (read-only help for bulk credit notes)
        qte_left = (D(l["quantite"]) * ht_left / D(l["montant_ht"])).quantize(Decimal("0.0001"), rounding=ROUND_DOWN) \
            if D(l["montant_ht"]) > 0 else Decimal(0)
        out.append({**serialize(l),
                    "qte_max": float(qte_left),
                    "qte_retour_deja": float(D(d.get("qte_retour"))),
                    "ht_deja": float(D(d.get("ht"))),
                    "qte_retour_max": float(max(Decimal(0), D(l["quantite"]) - D(d.get("qte_retour")))),
                    "ht_max": float(max(Decimal(0), D(l["montant_ht"]) - D(d.get("ht")))),
                    "stockable": bool(l.get("bl_ligne_id") and l.get("materiau_id"))})
    return {"facture": serialize(f), "lignes": out, "avoirs_ttc_deja": float(deja),
            "sans_lignes": not lignes,
            "ht_max": float(max(Decimal(0), D(f["montant_ht"]) - ht_deja)),
            "ttc_max": float(max(Decimal(0), D(f["montant_ttc"]) - D(f["timbre"]) - deja))}


def _reste_ligne(fl, d):
    """What is left to credit on an invoice line, from its stored amounts: the credit note that
    completes a line gives back exactly what was invoiced (the VAT of an invoice is balanced per
    rate, so recomputing it line by line can differ by a millime)."""
    ht = D(fl["montant_ht"]) - D(d.get("ht"))
    fodec = D(fl["montant_fodec"]) - D(d.get("fodec"))
    tva = D(fl["montant_tva"]) - D(d.get("tva"))
    return {"montant_ht": ht, "montant_fodec": fodec, "montant_tva": tva, "montant_ttc": ht + fodec + tva}


def _deduction_en_cours(cur, facture_id):
    """(number of the live invoice deducting this down payment or None)."""
    from routes.factures_bl import DEDUCTION_ACOMPTE_SQL
    cur.execute(f"SELECT {DEDUCTION_ACOMPTE_SQL} AS n FROM factures f WHERE f.id=%s", (facture_id,))
    return (cur.fetchone() or {}).get("n")


def _lots_to_return(cur, bl_ligne_id, qte: Decimal):
    """Lots a delivered BL line took, minus what credit notes already put back;
    the last lot taken comes back first."""
    cur.execute("SELECT * FROM bl_ligne_lots WHERE bl_ligne_id=%s ORDER BY id DESC", (bl_ligne_id,))
    picked = cur.fetchall()
    cur.execute("""
        SELECT all_.lot_numero, SUM(all_.quantite) AS q
        FROM avoir_ligne_lots all_
        JOIN avoir_lignes al ON al.id = all_.avoir_ligne_id
        JOIN avoirs av ON av.id = al.avoir_id AND av.statut = 'VALIDE'
        JOIN facture_lignes fl ON fl.id = al.facture_ligne_id
        WHERE fl.bl_ligne_id = %s AND al.action_stock = 'REMETTRE'
        GROUP BY all_.lot_numero
    """, (bl_ligne_id,))
    back = {r["lot_numero"]: D(r["q"]) for r in cur.fetchall()}
    # Quantity taken per lot, keeping the order (last taken first)
    per_lot = {}
    for p in picked:
        k = p["lot_numero"]
        if k not in per_lot:
            per_lot[k] = {**p, "quantite": Decimal(0)}
        per_lot[k]["quantite"] += D(p["quantite"])
    out, reste = [], D(qte)
    for lot, p in per_lot.items():
        if reste <= EPS:
            break
        free = p["quantite"] - back.get(lot, Decimal(0))
        if free <= EPS:
            continue
        take = min(free, reste)
        out.append({"lot_numero": lot, "date_expiration": p["date_expiration"], "quantite": take,
                    "unit_cost": D(p["unit_cost"]), "materiau_id": p["materiau_id"]})
        reste -= take
    if reste > EPS:
        raise HTTPException(409, "Plus de quantité livrée à remettre en stock sur cette ligne")
    return out


@router_avoirs.post("", status_code=201, dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
@atomic
def create_avoir(data: AvoirCreate, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    motif = (data.motif or "").strip()
    if len(motif) < 3:
        raise HTTPException(400, "Motif obligatoire")
    cfg = get_all_settings(db)
    _, fodec_rate, _ = company_rates(cfg)
    day = data.date_avoir or date.today()
    from routes.tresorerie_comptes import check_periode
    check_periode(db, day, "L'avoir")
    with tx(db) as cur:
        cur.execute("SELECT * FROM factures WHERE id=%s FOR UPDATE", (data.facture_id,))
        f = cur.fetchone()
        if not f:
            raise HTTPException(404, "Facture introuvable")
        if f["statut"] in ("BROUILLON", "ANNULEE"):
            raise HTTPException(409, "Avoir impossible sur une facture brouillon ou annulée "
                                     "(modifiez ou supprimez le brouillon)")
        if f.get("date_facture") and day < f["date_facture"]:
            raise HTTPException(400, f"L'avoir ne peut pas être daté avant sa facture {f['numero']} "
                                     f"({f['date_facture'].strftime('%d/%m/%Y')})")
        if day > date.today():
            raise HTTPException(400, "Un avoir ne peut pas être daté dans le futur")
        deduit = _deduction_en_cours(cur, f["id"]) if f.get("source") == "ACOMPTE" else None
        if deduit:
            raise HTTPException(409, f"Cet acompte est déduit sur la facture {deduit} : le client l'a déjà récupéré. "
                                     f"Établissez l'avoir sur {deduit}")
        # The AV series stays chronological: never dated before the last credit note of its year
        cur.execute("""SELECT numero, date_avoir FROM avoirs WHERE numero ~ %s
                       ORDER BY date_avoir DESC, id DESC LIMIT 1""", (f"^AV-{day.year}-[0-9]+$",))
        last = cur.fetchone()
        if last and last["date_avoir"] and day < last["date_avoir"]:
            raise HTTPException(400, f"L'avoir {last['numero']} est daté du {last['date_avoir'].strftime('%d/%m/%Y')} : "
                                     "un nouvel avoir ne peut pas être daté avant (numérotation chronologique)")
        cur.execute("SELECT * FROM facture_lignes WHERE facture_id=%s", (data.facture_id,))
        flines = {l["id"]: l for l in cur.fetchall()}
        lignes = []
        if flines:
            if not data.lignes:
                raise HTTPException(400, "Choisissez les lignes à créditer")
            done = _credited_by_line(cur, data.facture_id)
            for i, a in enumerate(data.lignes, 1):
                fl = flines.get(a.facture_ligne_id)
                if not fl:
                    raise HTTPException(400, f"Ligne {i}: n'appartient pas à la facture")
                qte = D(a.quantite)
                if qte <= 0:
                    continue
                action = (a.action_stock or "AUCUN").upper()
                if action not in STOCK_ACTIONS:
                    raise HTTPException(400, f"Ligne {i}: action stock invalide")
                pu = D(a.prix_unitaire_ht) if a.prix_unitaire_ht is not None else D(fl["prix_unitaire_ht"])
                if pu < 0 or pu > D(fl["prix_unitaire_ht"]) + EPS:
                    raise HTTPException(400, f"Ligne {i}: le prix crédité dépasse le prix facturé")
                d = done.get(fl["id"], {})
                if action in ("REMETTRE", "PERTE") and qte > D(fl["quantite"]) - D(d.get("qte_retour")) + EPS:
                    raise HTTPException(409, f"« {fl['designation']} »: retour de {qte} > "
                                             f"{D(fl['quantite']) - D(d.get('qte_retour'))} encore retournable")
                amt = line_amounts(qte, pu, fl["remise_pct"], fl["taux_tva"], fl["soumis_fodec"], fodec_rate)
                if amt["montant_ht"] > D(fl["montant_ht"]) - D(d.get("ht")) + EPS:
                    raise HTTPException(409, f"« {fl['designation']} »: avoir de {amt['montant_ht']} HT > "
                                             f"{D(fl['montant_ht']) - D(d.get('ht'))} encore créditable")
                reste_l = _reste_ligne(fl, d)
                if abs(amt["montant_ht"] - reste_l["montant_ht"]) <= EPS:
                    amt = reste_l
                mat = None
                if action == "REMETTRE":
                    if not fl.get("bl_ligne_id"):
                        raise HTTPException(400, f"« {fl['designation']} »: pas de BL, rien à remettre en stock")
                    cur.execute("SELECT materiau_id, cout_unitaire FROM bl_lignes WHERE id=%s", (fl["bl_ligne_id"],))
                    mat = cur.fetchone()
                lignes.append({"fl": fl, "qte": qte, "pu": pu, "action": action, "amt": amt, "bl": mat,
                               "remise": D(fl["remise_pct"]), "taux": D(fl["taux_tva"]),
                               "fodec": bool(fl["soumis_fodec"])})
                # (one line given twice in the same credit note counts the first time)
                done[fl["id"]] = {"qte_retour": D(d.get("qte_retour")) + (qte if action in ("REMETTRE", "PERTE") else 0),
                                  "ht": D(d.get("ht")) + amt["montant_ht"], "fodec": D(d.get("fodec")) + amt["montant_fodec"],
                                  "tva": D(d.get("tva")) + amt["montant_tva"]}
            # Everything sold on the invoice is now credited: the down payments it deducted go back too
            if lignes and all(D(fl["montant_ht"]) - D(done.get(i, {}).get("ht")) <= EPS
                              for i, fl in flines.items() if D(fl["montant_ht"]) > 0):
                for i, fl in sorted(flines.items()):
                    if D(fl["montant_ht"]) < 0 and i not in done:
                        lignes.append({"fl": fl, "qte": D(fl["quantite"]), "pu": D(fl["prix_unitaire_ht"]), "action": "AUCUN",
                                       "amt": _reste_ligne(fl, {}), "bl": None, "remise": D(fl["remise_pct"]),
                                       "taux": D(fl["taux_tva"]), "fodec": bool(fl["soumis_fodec"])})
        else:
            ht = D(data.montant_ht)
            if ht <= 0:
                raise HTTPException(400, "Montant HT de l'avoir obligatoire")
            taux = D(data.taux_tva) if data.taux_tva is not None else (
                Decimal(0) if f.get("source") == "OUVERTURE" else D(f["taux_tva"]))
            fodec = D(f.get("montant_fodec")) > 0
            amt = line_amounts(Decimal(1), ht, 0, taux, fodec, fodec_rate)
            cur.execute("""SELECT COALESCE(SUM(montant_ht),0) AS ht, COALESCE(SUM(montant_fodec),0) AS fodec,
                                  COALESCE(SUM(montant_tva),0) AS tva FROM avoirs WHERE facture_id=%s AND statut='VALIDE'""", (f["id"],))
            reste_l = _reste_ligne(f, cur.fetchone())
            if abs(amt["montant_ht"] - reste_l["montant_ht"]) <= EPS and (data.taux_tva is None or taux == D(f["taux_tva"])):
                amt = reste_l
            lignes.append({"fl": None, "qte": Decimal(1), "pu": ht, "action": "AUCUN", "amt": amt, "bl": None,
                           "remise": Decimal(0), "taux": taux, "fodec": fodec,
                           "designation": (data.designation or f"Avoir sur facture {f['numero']}").strip()})
        if not lignes:
            raise HTTPException(400, "Aucune quantité à créditer")

        tot = {k: sum((l["amt"][k] for l in lignes), Decimal(0))
               for k in ("montant_ht", "montant_fodec", "montant_tva", "montant_ttc")}
        cur.execute("SELECT COALESCE(SUM(montant_ttc),0) AS t FROM avoirs WHERE facture_id=%s AND statut='VALIDE'",
                    (data.facture_id,))
        plafond = D(f["montant_ttc"]) - D(f["timbre"]) - D(cur.fetchone()["t"])
        if tot["montant_ttc"] > plafond + EPS:
            raise HTTPException(409, f"Avoir de {r3(tot['montant_ttc'])} TTC > {r3(plafond)} encore créditable "
                                     "(le timbre n'est pas crédité)")

        numero = next_numero(cur, "avoirs", "AV", day)
        cur.execute("""INSERT INTO avoirs (numero, facture_id, client_id, date_avoir, motif, montant_ht,
                                           montant_fodec, montant_tva, montant_ttc, created_by)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (numero, f["id"], f["client_id"], day, motif, tot["montant_ht"], tot["montant_fodec"],
                     tot["montant_tva"], tot["montant_ttc"], user.get("id")))
        avoir_id = cur.fetchone()["id"]
        mats = sorted({int(l["bl"]["materiau_id"]) for l in lignes if l["bl"] and l["bl"].get("materiau_id")})
        for mid in mats:
            cur.execute("SELECT id FROM materiaux WHERE id=%s FOR UPDATE", (mid,))
        for l in lignes:
            fl = l["fl"] or {}
            cout = None
            if l["action"] in ("REMETTRE", "PERTE") and fl.get("bl_ligne_id"):
                cur.execute("SELECT cout_unitaire FROM bl_lignes WHERE id=%s", (fl["bl_ligne_id"],))
                cu = cur.fetchone() or {}
                if cu.get("cout_unitaire") is not None:
                    cout = r3(D(cu["cout_unitaire"]) * l["qte"])
            cur.execute("""
                INSERT INTO avoir_lignes (avoir_id, facture_ligne_id, produit_id, materiau_id, designation, unite,
                    quantite, prix_unitaire_ht, remise_pct, soumis_fodec, montant_ht, montant_fodec, taux_tva,
                    montant_tva, montant_ttc, action_stock, cout_total)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id
            """, (avoir_id, fl.get("id"), fl.get("produit_id"), (l["bl"] or {}).get("materiau_id"),
                  fl.get("designation") or l.get("designation"), fl.get("unite"), l["qte"], l["pu"], l["remise"],
                  l["fodec"], l["amt"]["montant_ht"], l["amt"]["montant_fodec"], l["taux"],
                  l["amt"]["montant_tva"], l["amt"]["montant_ttc"], l["action"], cout))
            al_id = cur.fetchone()["id"]
            if l["action"] == "REMETTRE":
                for p in _lots_to_return(cur, fl["bl_ligne_id"], l["qte"]):
                    _post_movement(cur, int(p["materiau_id"]), "ENTREE", p["quantite"], p["lot_numero"],
                                   p["date_expiration"], p["unit_cost"].quantize(Q4),
                                   f"Retour client {numero}", avoir_id, numero, doc_type="AVOIR")
                    cur.execute("""INSERT INTO avoir_ligne_lots (avoir_ligne_id, materiau_id, lot_numero,
                                       date_expiration, quantite, unit_cost) VALUES (%s,%s,%s,%s,%s,%s)""",
                                (al_id, p["materiau_id"], p["lot_numero"], p["date_expiration"], p["quantite"],
                                 p["unit_cost"].quantize(Q4)))
        _reduire_retenue(cur, avoir_id, f["id"], tot)
        recompute(db, [f["id"]])   # the balance without the withholding that is no longer expected
        # Settle its own invoice first; the rest is customer credit
        alloc = min(tot["montant_ttc"], max(Decimal(0), _facture_reste(cur, f["id"])))
        if alloc > EPS:
            cur.execute("INSERT INTO avoir_affectations (avoir_id, facture_id, montant) VALUES (%s,%s,%s)",
                        (avoir_id, f["id"], alloc))
    recompute(db, [f["id"]])
    _audit(db, user, request, "AVOIR_CREATE", "AVOIR", avoir_id, numero,
           f"Avoir {numero} sur {f['numero']} — {r3(tot['montant_ttc'])} TTC — {motif}")
    return avoir_detail(db, avoir_id)


def avoir_detail(db, avoir_id):
    a = q(db, """SELECT av.*, f.numero AS facture_numero, COALESCE(c.nom, f.client_nom) AS client_nom,
                        c.matricule_fiscal, c.adresse AS client_adresse, c.ville AS client_ville
                 FROM avoirs av JOIN factures f ON f.id = av.facture_id
                 LEFT JOIN clients c ON c.id = av.client_id WHERE av.id=%s""", (avoir_id,), fetch_one=True)
    if not a:
        raise HTTPException(404, "Avoir introuvable")
    a = serialize(a)
    a["lignes"] = serialize(_rows(q(db, "SELECT * FROM avoir_lignes WHERE avoir_id=%s ORDER BY id", (avoir_id,))))
    lots = serialize(_rows(q(db, """SELECT all_.* FROM avoir_ligne_lots all_ JOIN avoir_lignes al
                                    ON al.id = all_.avoir_ligne_id WHERE al.avoir_id=%s ORDER BY all_.id""",
                             (avoir_id,))))
    for l in a["lignes"]:
        l["lots"] = [x for x in lots if x["avoir_ligne_id"] == l["id"]]
    a["affectations"] = serialize(_rows(q(db, """SELECT aa.*, f.numero AS facture_numero FROM avoir_affectations aa
                                                 JOIN factures f ON f.id = aa.facture_id
                                                 WHERE aa.avoir_id=%s ORDER BY aa.id""", (avoir_id,))))
    a["remboursements"] = serialize(_rows(q(db, """SELECT * FROM remboursements_clients
                                                   WHERE avoir_id=%s ORDER BY id""", (avoir_id,))))
    a["disponible"] = float(avoir_disponible(db, avoir_id)) if a["statut"] == "VALIDE" else 0.0
    return a


@router_avoirs.get("", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_avoirs(client_id: Optional[int] = None, facture_id: Optional[int] = None, db=Depends(get_db)):
    sql = """
        SELECT av.*, f.numero AS facture_numero, COALESCE(c.nom, f.client_nom) AS client_nom,
               COALESCE((SELECT SUM(montant) FROM avoir_affectations WHERE avoir_id = av.id), 0) AS montant_affecte,
               COALESCE((SELECT SUM(montant) FROM remboursements_clients
                         WHERE avoir_id = av.id AND statut = 'VALIDE'), 0) AS montant_rembourse,
               (SELECT string_agg(DISTINCT al.action_stock, ',') FROM avoir_lignes al WHERE al.avoir_id = av.id) AS actions
        FROM avoirs av JOIN factures f ON f.id = av.facture_id LEFT JOIN clients c ON c.id = av.client_id
        WHERE 1=1"""
    params = []
    if client_id:
        sql += " AND av.client_id=%s"; params.append(client_id)
    if facture_id:
        sql += " AND av.facture_id=%s"; params.append(facture_id)
    rows = serialize(_rows(q(db, sql + " ORDER BY av.date_avoir DESC, av.id DESC", params)))
    for r in rows:
        r["disponible"] = round(float(r["montant_ttc"]) - float(r["montant_affecte"]) - float(r["montant_rembourse"]), 3) \
            if r["statut"] == "VALIDE" else 0.0
    return rows


@router_avoirs.get("/{avoir_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def get_avoir(avoir_id: int, db=Depends(get_db)):
    return avoir_detail(db, avoir_id)


@router_avoirs.post("/{avoir_id}/affecter", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
@atomic
def affecter_avoir(avoir_id: int, data: AvoirAffecter, request: Request,
                   user=Depends(get_current_user), db=Depends(get_db)):
    """Use what is left of a credit note on another open invoice of the same customer."""
    with tx(db) as cur:
        cur.execute("SELECT * FROM avoirs WHERE id=%s FOR UPDATE", (avoir_id,))
        a = cur.fetchone()
        if not a or a["statut"] != "VALIDE":
            raise HTTPException(404, "Avoir introuvable ou annulé")
        cur.execute("SELECT id, numero, client_id, statut FROM factures WHERE id=%s FOR UPDATE", (data.facture_id,))
        f = cur.fetchone()
        if not f or f["statut"] in ("ANNULEE", "BROUILLON"):
            raise HTTPException(409, "Facture introuvable, brouillon ou annulée")
        if f["client_id"] != a["client_id"]:
            raise HTTPException(400, "La facture n'est pas du même client")
        dispo, reste = avoir_disponible(cur, avoir_id), _facture_reste(cur, f["id"])
        m = D(data.montant) if data.montant is not None else min(dispo, reste)
        if m <= 0 or m > dispo + EPS or m > reste + EPS:
            raise HTTPException(409, f"Montant invalide (avoir disponible {r3(dispo)}, reste facture {r3(reste)})")
        cur.execute("INSERT INTO avoir_affectations (avoir_id, facture_id, montant) VALUES (%s,%s,%s)",
                    (avoir_id, f["id"], r3(m)))
    recompute(db, [f["id"]])
    _audit(db, user, request, "AVOIR_AFFECT", "AVOIR", avoir_id, a["numero"],
           f"Avoir {a['numero']}: {r3(m)} TND affectés à {f['numero']}")
    return {"ok": True, "montant": float(r3(m)), "disponible": float(avoir_disponible(db, avoir_id))}


def _check_avoir_acompte(cur, a):
    """Cancelling a credit note must not make a down payment count twice: refused when the down
    payment it credited is deducted since, or when the deduction it gave back was used again."""
    cur.execute("SELECT numero, source FROM factures WHERE id=%s", (a["facture_id"],))
    f = cur.fetchone() or {}
    deduit = _deduction_en_cours(cur, a["facture_id"]) if f.get("source") == "ACOMPTE" else None
    if deduit:
        raise HTTPException(409, f"L'acompte {f['numero']} est déduit sur la facture {deduit} : cet avoir ne peut plus être annulé")
    cur.execute("""SELECT DISTINCT ac.id, ac.numero FROM avoir_lignes al JOIN facture_lignes fl ON fl.id = al.facture_ligne_id
                   JOIN factures ac ON ac.id = fl.acompte_facture_id WHERE al.avoir_id=%s ORDER BY ac.id""", (a["id"],))
    for ac in cur.fetchall():
        cur.execute("SELECT numero FROM avoirs WHERE facture_id=%s AND statut='VALIDE' ORDER BY id LIMIT 1", (ac["id"],))
        credite = (cur.fetchone() or {}).get("numero")
        usage = _deduction_en_cours(cur, ac["id"]) or credite
        if usage:
            raise HTTPException(409, f"L'acompte {ac['numero']} rendu par cet avoir a été réutilisé depuis ({usage}) : "
                                     "cet avoir ne peut plus être annulé")


@router_avoirs.post("/{avoir_id}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF_ROLES))])
@atomic
def annuler_avoir(avoir_id: int, data: Annulation, request: Request,
                  user=Depends(get_current_user), db=Depends(get_db)):
    """Cancel a credit note: allocations removed, goods put back in stock taken out again."""
    if len((data.motif or "").strip()) < 3:
        raise HTTPException(400, "Motif obligatoire")
    with tx(db) as cur:
        cur.execute("SELECT * FROM avoirs WHERE id=%s FOR UPDATE", (avoir_id,))
        a = cur.fetchone()
        if not a or a["statut"] != "VALIDE":
            raise HTTPException(409, "Avoir introuvable ou déjà annulé")
        if a.get("efacture_soumise") or a.get("efacture_ttn_statut") in ("ENVOI", "DEPOSEE", "ACCEPTEE"):
            # A credit note filed with El Fatoora is a tax document: cancelling it here would
            # leave the books and TTN disagreeing. The correction is a new invoice.
            raise HTTPException(409, f"L'avoir {a['numero']} est déjà soumis à El Fatoora (TTN) : il ne peut plus être "
                                     "annulé. Établissez une nouvelle facture pour le corriger ; si le marquage « soumis » "
                                     "est une erreur, retirez-le d'abord dans E-Facture.")
        from routes.tresorerie_comptes import check_periode
        check_periode(db, a["date_avoir"], "L'annulation de cet avoir")
        _check_avoir_acompte(cur, a)
        cur.execute("SELECT 1 FROM remboursements_clients WHERE avoir_id=%s AND statut='VALIDE'", (avoir_id,))
        if cur.fetchone():
            raise HTTPException(409, "Cet avoir a été remboursé: annulez d'abord le remboursement")
        cur.execute("""SELECT all_.* FROM avoir_ligne_lots all_ JOIN avoir_lignes al ON al.id = all_.avoir_ligne_id
                       WHERE al.avoir_id=%s ORDER BY all_.materiau_id, all_.id""", (avoir_id,))
        lots = cur.fetchall()
        for mid in sorted({int(x["materiau_id"]) for x in lots}):
            cur.execute("SELECT id FROM materiaux WHERE id=%s FOR UPDATE", (mid,))
        for x in lots:
            from routes.ventes_stock import lots_on_hand
            info = lots_on_hand(cur, int(x["materiau_id"]))
            have = next((l["quantite"] for l in info["lots"] if l["lot_numero"] == x["lot_numero"]),
                        info["sans_lot"] if x["lot_numero"] is None else Decimal(0))
            if have + EPS < D(x["quantite"]):
                raise HTTPException(409, f"Le lot {x['lot_numero'] or 'sans lot'} n'a plus les {x['quantite']} "
                                         "remis en stock par cet avoir (déjà revendus)")
            _post_movement(cur, int(x["materiau_id"]), "SORTIE", D(x["quantite"]), x["lot_numero"],
                           x["date_expiration"], D(x["unit_cost"]), f"Annulation {a['numero']}", avoir_id,
                           a["numero"], doc_type="AVOIR")
        cur.execute("SELECT DISTINCT facture_id FROM avoir_affectations WHERE avoir_id=%s", (avoir_id,))
        touched = [r["facture_id"] for r in cur.fetchall()]
        cur.execute("DELETE FROM avoir_affectations WHERE avoir_id=%s", (avoir_id,))
        cur.execute("""UPDATE avoirs SET statut='ANNULE', annule_le=CURRENT_TIMESTAMP, annule_par=%s, annule_motif=%s
                       WHERE id=%s""", (user.get("id"), data.motif.strip(), avoir_id))
        _rendre_retenue(cur, a)
    recompute(db, touched + [a["facture_id"]])
    _audit(db, user, request, "AVOIR_ANNULE", "AVOIR", avoir_id, a["numero"], f"Avoir {a['numero']} annulé: {data.motif}")
    return {"ok": True, "message": f"Avoir {a['numero']} annulé"}


@router_avoirs.get("/{avoir_id}/pdf")
def avoir_pdf(avoir_id: int, user=Depends(require_pdf_roles(FINANCE_ROLES)), db=Depends(get_db)):
    from routes.devis import _load_cfg, _pdf_colors, _draw_client_block, _draw_notes, _draw_signature
    from routes.facture import draw_header, draw_footer, montant_en_toutes_lettres_fr
    a = avoir_detail(db, avoir_id)
    cfg, s = _load_cfg(db)
    co = _pdf_colors(cfg)
    W, H = A4
    buf = io.BytesIO()
    from routes.devis import _fr_date
    now = _fr_date(a.get("date_avoir")) if a.get("date_avoir") else datetime.now().strftime("%d/%m/%Y")
    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"Avoir {a['numero']}")
    draw_header(c, W, H, colors, "AVOIR" if a["statut"] == "VALIDE" else "AVOIR (ANNULÉ)", a["numero"], now, cfg=cfg)
    y = H - 63 * mm
    _draw_client_block(c, W, y, {"nom": a["client_nom"], "adresse": a.get("client_adresse"),
                                 "ville": a.get("client_ville"), "matricule_fiscal": a.get("matricule_fiscal")}, co)
    y_cur = y - 8 * mm
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
    c.drawString(15 * mm, y_cur, f"Date: {_fr_date(a['date_avoir'])}   ·   Facture d'origine: {a['facture_numero']}")
    y_cur -= 5 * mm
    c.drawString(15 * mm, y_cur, ("Motif: " + a["motif"])[:120])
    y_cur -= 9 * mm
    cols = [15 * mm, 95 * mm, 113 * mm, 135 * mm, 155 * mm, 174 * mm]
    hdrs = ["DÉSIGNATION", "QTÉ", "P.U. HT", "TVA%", "RETOUR", "TOTAL HT"]
    c.setFillColor(co["HEAD"]); c.rect(15 * mm, y_cur - 6 * mm, W - 30 * mm, 8 * mm, fill=1, stroke=0)
    c.setFillColor(co["WHITE"]); c.setFont("Helvetica-Bold", 7)
    for i, h in enumerate(hdrs):
        c.drawString(cols[i] + 1.5 * mm, y_cur - 3 * mm, h)
    y_cur -= 6 * mm
    act = {"REMETTRE": "En stock", "PERTE": "Perte", "AUCUN": "—"}
    for l in a["lignes"]:
        y_cur -= 8 * mm
        c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
        vals = [str(l["designation"])[:46], f"{float(l['quantite']):g}", f"{float(l['prix_unitaire_ht']):.3f}",
                "Exo." if float(l["taux_tva"]) == 0 else f"{float(l['taux_tva']):g}",
                act.get(l["action_stock"], ""), f"{float(l['montant_ht']):.3f}"]
        for i, v in enumerate(vals):
            c.drawString(cols[i] + 1.5 * mm, y_cur + 2.5 * mm, v)
        c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.3); c.line(15 * mm, y_cur, W - 15 * mm, y_cur)
    y_cur -= 10 * mm
    for lbl, key in [("Total HT", "montant_ht"), ("FODEC", "montant_fodec"), ("TVA", "montant_tva"),
                     ("TOTAL AVOIR TTC", "montant_ttc")]:
        c.setFont("Helvetica-Bold", 10 if key == "montant_ttc" else 8.5)
        c.drawString(W - 85 * mm, y_cur, lbl)
        c.drawRightString(W - 17 * mm, y_cur, f"{float(a[key] or 0):.3f} TND")
        y_cur -= 6.5 * mm
    try:
        c.setFont("Helvetica-Bold", 8.5)
        c.drawString(15 * mm, y_cur - 4 * mm, "Arrêté le présent avoir à la somme de: "
                     + montant_en_toutes_lettres_fr(float(a["montant_ttc"] or 0)))
        y_cur -= 10 * mm
    except Exception:
        swallow()
    from pdf_branding import branding
    if branding(cfg)["qr_ttn"] and ((a.get("efacture_reference") or "").strip() or a.get("efacture_ttn_xml")):
        from efacture.qr import draw_ttn_qr
        if y_cur - 46 * mm < 16 * mm:
            draw_footer(c, W, colors, a["numero"], now, s["nom"], s["tag"], s["addr"], s["ville"], s["web"], s["mf"], s["pied"], cfg=cfg)
            c.showPage()
            y_cur = H - 20 * mm
        draw_ttn_qr(c, 15 * mm, y_cur - 44 * mm, 28 * mm, a.get("efacture_reference"), a.get("efacture_ttn_xml"), co["GRAY"])
    _draw_signature(c, W, y_cur, co)
    draw_footer(c, W, colors, a["numero"], now, s["nom"], s["tag"], s["addr"], s["ville"], s["web"], s["mf"], s["pied"], cfg=cfg)
    c.save()
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="{a["numero"]}.pdf"'})


# ════════════════════════════════════════════════════════════════
#  RETENUE À LA SOURCE (made by the customer)
# ════════════════════════════════════════════════════════════════

def retenue_rates(cfg):
    return D(cfg.get("retenue_source_taux", 1), "1"), D(cfg.get("retenue_source_seuil", 1000), "1000")


def retenue_client_calc(cfg, client: dict, f: dict, taux=None):
    """Withholding a customer makes on an invoice: income-tax part on the TTC (stamp
    excluded) at the customer's rate (else the company rate), plus, for public bodies
    (clients.retenue_tva), 25 % (setting retenue_tva_taux) of the invoice VAT."""
    taux_def, _ = retenue_rates(cfg)
    if taux is None:
        taux = D(client.get("taux_retenue")) if client.get("taux_retenue") is not None else taux_def
    base = D(f["montant_ttc"]) - D(f.get("timbre"))
    ir = r3(base * D(taux) / 100)
    taux_tva = D(cfg.get("retenue_tva_taux", 25), "25") if client.get("retenue_tva") else Decimal(0)
    tva_ret = r3(D(f.get("montant_tva")) * taux_tva / 100)
    return {"taux": D(taux), "base": base, "montant_ir": ir, "taux_tva_retenue": taux_tva,
            "montant_tva_retenue": tva_ret, "montant": r3(ir + tva_ret)}


def auto_retenue(db, facture_id: int, user: Optional[dict] = None):
    """When a customer who withholds gets an invoice at or above the threshold
    (TTC without the timbre), record the withholding expected from them."""
    try:
        f = q(db, """SELECT f.id, f.client_id, f.montant_ttc, f.montant_tva, f.timbre, c.soumis_retenue,
                            c.taux_retenue, c.retenue_tva, c.regime_tva
                     FROM factures f JOIN clients c ON c.id = f.client_id WHERE f.id=%s""",
              (facture_id,), fetch_one=True)
        if not f or not (f.get("soumis_retenue") or f.get("retenue_tva")) or f.get("regime_tva") == "NON_ASSUJETTI":
            return None
        if q(db, "SELECT 1 FROM retenues_clients WHERE facture_id=%s AND statut<>'ANNULE'", (facture_id,), fetch_one=True):
            return None
        cfg = get_all_settings(db)
        _, seuil = retenue_rates(cfg)
        if D(f["montant_ttc"]) - D(f["timbre"]) < seuil:
            return None
        k = retenue_client_calc(cfg, f, f, taux=None if f.get("soumis_retenue") else Decimal(0))
        if k["montant"] <= 0:
            return None
        with tx(db) as cur:
            cur.execute("""INSERT INTO retenues_clients (facture_id, client_id, taux, base, montant, montant_ir,
                                                         taux_tva_retenue, montant_tva_retenue, created_by)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                        (facture_id, f["client_id"], k["taux"], k["base"], k["montant"], k["montant_ir"],
                         k["taux_tva_retenue"], k["montant_tva_retenue"], (user or {}).get("id")))
            rid = cur.fetchone()["id"]
        recompute(db, [facture_id])
        return rid
    except Exception as e:
        logger.warning(f"auto_retenue({facture_id}): {e}")
        return None


class RetenueIn(BaseModel):
    facture_id: int
    taux: Optional[float] = None
    montant: Optional[float] = None
    numero_certificat: Optional[str] = None
    date_certificat: Optional[date] = None
    notes: Optional[str] = None


class RetenueUpdate(BaseModel):
    montant: Optional[float] = None
    numero_certificat: Optional[str] = None
    date_certificat: Optional[date] = None
    notes: Optional[str] = None


@router_retenues.get("", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_retenues(statut: Optional[str] = None, client_id: Optional[int] = None, db=Depends(get_db)):
    sql = """SELECT r.*, f.numero AS facture_numero, f.date_facture, COALESCE(c.nom, f.client_nom) AS client_nom
             FROM retenues_clients r JOIN factures f ON f.id = r.facture_id LEFT JOIN clients c ON c.id = r.client_id
             WHERE 1=1"""
    params = []
    if statut:
        sql += " AND r.statut=%s"; params.append(statut.upper())
    if client_id:
        sql += " AND r.client_id=%s"; params.append(client_id)
    return serialize(_rows(q(db, sql + " ORDER BY r.statut, f.date_facture DESC, r.id DESC", params)))


@router_retenues.post("", status_code=201, dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
@atomic
def create_retenue(data: RetenueIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    cfg = get_all_settings(db)
    with tx(db) as cur:
        cur.execute("SELECT * FROM factures WHERE id=%s FOR UPDATE", (data.facture_id,))
        f = cur.fetchone()
        if not f or f["statut"] == "ANNULEE":
            raise HTTPException(404, "Facture introuvable ou annulée")
        cur.execute("SELECT 1 FROM retenues_clients WHERE facture_id=%s AND statut<>'ANNULE'", (f["id"],))
        if cur.fetchone():
            raise HTTPException(409, "Une retenue existe déjà pour cette facture: modifiez-la")
        cur.execute("SELECT taux_retenue, retenue_tva FROM clients WHERE id=%s", (f["client_id"],))
        cl = cur.fetchone() or {}
        k = retenue_client_calc(cfg, cl, f, taux=D(data.taux) if data.taux is not None else None)
        base, taux = k["base"], k["taux"]
        montant = r3(D(data.montant)) if data.montant is not None else k["montant"]
        if montant <= 0 or montant > _facture_reste(cur, f["id"]) + EPS:
            raise HTTPException(409, "Montant de retenue invalide (doit être ≤ reste de la facture)")
        tva_ret = min(k["montant_tva_retenue"], montant)
        statut = "RECU" if (data.numero_certificat or "").strip() else "ATTENDU"
        cur.execute("""INSERT INTO retenues_clients (facture_id, client_id, taux, base, montant, montant_ir,
                           taux_tva_retenue, montant_tva_retenue, numero_certificat, date_certificat, statut, notes, created_by)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (f["id"], f["client_id"], taux, base, montant, montant - tva_ret, k["taux_tva_retenue"], tva_ret,
                     (data.numero_certificat or "").strip() or None, data.date_certificat, statut, data.notes, user.get("id")))
        rid = cur.fetchone()["id"]
    recompute(db, [f["id"]])
    _audit(db, user, request, "RETENUE_CREATE", "FACTURE", f["id"], f["numero"],
           f"Retenue à la source {montant} TND sur {f['numero']}")
    return {"id": rid, "montant": float(montant), "statut": statut}


@router_retenues.put("/{rid}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
@atomic
def update_retenue(rid: int, data: RetenueUpdate, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Record the certificate (→ RECU) or correct the amount withheld."""
    with tx(db) as cur:
        cur.execute("SELECT * FROM retenues_clients WHERE id=%s FOR UPDATE", (rid,))
        r = cur.fetchone()
        if not r or r["statut"] == "ANNULE":
            raise HTTPException(404, "Retenue introuvable ou annulée")
        montant = D(r["montant"])
        if data.montant is not None:
            montant = r3(D(data.montant))
            reste = _facture_reste(cur, r["facture_id"]) + D(r["montant"])
            if montant <= 0 or montant > reste + EPS:
                raise HTTPException(409, "Montant de retenue invalide")
        cert = (data.numero_certificat if data.numero_certificat is not None else r["numero_certificat"]) or None
        cert = cert.strip() if cert else None
        tva_ret = min(D(r.get("montant_tva_retenue")), montant)
        cur.execute("""UPDATE retenues_clients SET montant=%s, montant_ir=%s, montant_tva_retenue=%s, numero_certificat=%s,
                           date_certificat=%s, statut=%s, notes=COALESCE(%s, notes) WHERE id=%s""",
                    (montant, montant - tva_ret, tva_ret, cert,
                     data.date_certificat or r["date_certificat"] or (date.today() if cert else None),
                     "RECU" if cert else "ATTENDU", data.notes, rid))
    recompute(db, [r["facture_id"]])
    _audit(db, user, request, "RETENUE_UPDATE", "FACTURE", r["facture_id"], None,
           f"Retenue {rid}: {'certificat ' + cert if cert else 'montant ' + str(montant)}")
    return {"ok": True, "statut": "RECU" if cert else "ATTENDU"}


@router_retenues.post("/{rid}/annuler", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
@atomic
def annuler_retenue(rid: int, data: Annulation, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    r = q(db, "SELECT * FROM retenues_clients WHERE id=%s", (rid,), fetch_one=True)
    if not r or r["statut"] == "ANNULE":
        raise HTTPException(404, "Retenue introuvable ou déjà annulée")
    if r["statut"] == "RECU":
        # A certificate received belongs to its month; a retenue still expected is only a forecast
        from routes.tresorerie_comptes import check_periode
        check_periode(db, r.get("date_certificat") or r.get("created_at"), "L'annulation de cette retenue")
    with tx(db) as cur:
        cur.execute("UPDATE retenues_clients SET statut='ANNULE', notes=COALESCE(notes,'') || %s WHERE id=%s",
                    (f"\n[ANNULÉE] {data.motif}", rid))
    recompute(db, [r["facture_id"]])
    _audit(db, user, request, "RETENUE_ANNULE", "FACTURE", r["facture_id"], None, f"Retenue {rid} annulée: {data.motif}")
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  ABANDON DE CRÉANCE (write-off)
# ════════════════════════════════════════════════════════════════

class AbandonIn(BaseModel):
    montant: Optional[float] = None
    motif: str


@router_misc.post("/api/factures/{facture_id}/abandon", status_code=201,
                  dependencies=[Depends(require_roles_decorator(CHIEF_ROLES))])
@atomic
def abandon_creance(facture_id: int, data: AbandonIn, request: Request,
                    user=Depends(get_current_user), db=Depends(get_db)):
    """Write off (part of) what is left on an invoice, with its reason (small gap,
    customer gone…). Managers only."""
    motif = (data.motif or "").strip()
    if len(motif) < 3:
        raise HTTPException(400, "Motif obligatoire")
    from routes.tresorerie_comptes import check_periode
    check_periode(db, date.today(), "L'abandon")
    with tx(db) as cur:
        cur.execute("SELECT * FROM factures WHERE id=%s FOR UPDATE", (facture_id,))
        f = cur.fetchone()
        if not f or f["statut"] in ("ANNULEE", "BROUILLON"):
            raise HTTPException(409, "Facture introuvable, brouillon ou annulée")
        reste = _facture_reste(cur, facture_id)
        m = r3(D(data.montant)) if data.montant is not None else r3(reste)
        if m <= 0 or m > reste + EPS:
            raise HTTPException(409, f"Montant invalide (reste {r3(reste)})")
        numero = next_numero(cur, "abandons_creances", "AB")
        cur.execute("""INSERT INTO abandons_creances (numero, facture_id, client_id, montant, motif, created_by)
                       VALUES (%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (numero, facture_id, f["client_id"], m, motif, user.get("id")))
        aid = cur.fetchone()["id"]
    recompute(db, [facture_id])
    _audit(db, user, request, "ABANDON_CREANCE", "FACTURE", facture_id, f["numero"],
           f"{numero}: {m} TND abandonnés sur {f['numero']} — {motif}")
    return {"id": aid, "numero": numero, "montant": float(m)}


@router_misc.get("/api/abandons", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_abandons(client_id: Optional[int] = None, db=Depends(get_db)):
    sql = """SELECT a.*, f.numero AS facture_numero, COALESCE(c.nom, f.client_nom) AS client_nom
             FROM abandons_creances a JOIN factures f ON f.id = a.facture_id LEFT JOIN clients c ON c.id = a.client_id"""
    params = []
    if client_id:
        sql += " WHERE a.client_id=%s"; params.append(client_id)
    return serialize(_rows(q(db, sql + " ORDER BY a.id DESC", params)))


@router_misc.post("/api/abandons/{aid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF_ROLES))])
@atomic
def annuler_abandon(aid: int, data: Annulation, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    a = q(db, "SELECT * FROM abandons_creances WHERE id=%s", (aid,), fetch_one=True)
    if not a or a["statut"] != "VALIDE":
        raise HTTPException(404, "Abandon introuvable ou déjà annulé")
    from routes.tresorerie_comptes import check_periode
    check_periode(db, a["created_at"], "L'annulation de cet abandon")
    with tx(db) as cur:
        cur.execute("UPDATE abandons_creances SET statut='ANNULE', motif = motif || %s WHERE id=%s",
                    (f"\n[ANNULÉ] {data.motif}", aid))
    recompute(db, [a["facture_id"]])
    _audit(db, user, request, "ABANDON_ANNULE", "FACTURE", a["facture_id"], a["numero"], f"{a['numero']} annulé: {data.motif}")
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  REMBOURSEMENTS (credit given back to the customer)
# ════════════════════════════════════════════════════════════════

class RemboursementIn(BaseModel):
    client_id: int
    avoir_id: Optional[int] = None
    encaissement_id: Optional[int] = None
    montant: float
    methode: str = "VIREMENT"
    date_remboursement: Optional[date] = None
    reference: Optional[str] = None
    notes: Optional[str] = None
    compte_id: Optional[int] = None    # treasury account the money left (default: caisse / banque)


@router_remb.get("", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_remboursements(client_id: Optional[int] = None, db=Depends(get_db)):
    sql = """SELECT r.*, c.nom AS client_nom, av.numero AS avoir_numero, e.numero AS encaissement_numero
             FROM remboursements_clients r LEFT JOIN clients c ON c.id = r.client_id
             LEFT JOIN avoirs av ON av.id = r.avoir_id LEFT JOIN encaissements e ON e.id = r.encaissement_id"""
    params = []
    if client_id:
        sql += " WHERE r.client_id=%s"; params.append(client_id)
    return serialize(_rows(q(db, sql + " ORDER BY r.id DESC", params)))


@router_remb.post("", status_code=201, dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def create_remboursement(data: RemboursementIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    if bool(data.avoir_id) == bool(data.encaissement_id):
        raise HTTPException(400, "Remboursez soit un avoir, soit une avance (un seul des deux)")
    methode = (data.methode or "").upper()
    if methode not in REMB_METHODES:
        raise HTTPException(400, f"Méthode invalide ({', '.join(sorted(REMB_METHODES))})")
    m = r3(D(data.montant))
    if m <= 0:
        raise HTTPException(400, "Montant invalide")
    from routes.tresorerie_comptes import check_periode
    check_periode(db, data.date_remboursement or date.today(), "Le remboursement")
    with tx(db) as cur:
        if data.avoir_id:
            cur.execute("SELECT id, client_id, numero FROM avoirs WHERE id=%s FOR UPDATE", (data.avoir_id,))
            src = cur.fetchone()
            dispo = avoir_disponible(cur, data.avoir_id)
            # The credit exists because a cheque covers the invoice: if it bounces, the invoice is owed again
            from routes.encaissements import PENDING_SQL, PENDING_NUMEROS_SQL
            cur.execute(f"""SELECT f.numero, {PENDING_SQL} AS s, {PENDING_NUMEROS_SQL} AS numeros
                            FROM factures f JOIN avoirs av ON av.facture_id = f.id WHERE av.id=%s""", (data.avoir_id,))
            att = cur.fetchone()
            if att and D(att["s"]) > EPS:
                raise HTTPException(409, f"La facture {att['numero']} a un paiement en attente d'encaissement ({att['numeros']}) : "
                                         "remboursez cet avoir une fois ce paiement encaissé")
        else:
            cur.execute("SELECT id, client_id, numero FROM encaissements WHERE id=%s FOR UPDATE", (data.encaissement_id,))
            src = cur.fetchone()
            dispo = avance_disponible(cur, data.encaissement_id)
        if not src or src["client_id"] != data.client_id:
            raise HTTPException(404, "Avoir ou avance introuvable pour ce client")
        if m > dispo + EPS:
            raise HTTPException(409, f"Montant > disponible ({r3(dispo)} TND)")
        numero = next_numero(cur, "remboursements_clients", "RB", data.date_remboursement)
        cur.execute("""INSERT INTO remboursements_clients (numero, client_id, avoir_id, encaissement_id, montant,
                           methode, date_remboursement, reference, notes, created_by, compte_id)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (numero, data.client_id, data.avoir_id, data.encaissement_id, m, methode,
                     data.date_remboursement or date.today(), data.reference, data.notes, user.get("id"), data.compte_id))
        rid = cur.fetchone()["id"]
    _audit(db, user, request, "REMBOURSEMENT", "CLIENT", data.client_id, numero,
           f"{numero}: {m} TND remboursés ({methode}) depuis {src['numero']}")
    return {"id": rid, "numero": numero, "montant": float(m)}


@router_remb.post("/{rid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF_ROLES))])
def annuler_remboursement(rid: int, data: Annulation, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    r = q(db, "SELECT * FROM remboursements_clients WHERE id=%s", (rid,), fetch_one=True)
    if not r or r["statut"] != "VALIDE":
        raise HTTPException(404, "Remboursement introuvable ou déjà annulé")
    from routes.tresorerie_comptes import check_periode
    check_periode(db, r["date_remboursement"], "L'annulation de ce remboursement")
    with tx(db) as cur:
        cur.execute("UPDATE remboursements_clients SET statut='ANNULE', notes=COALESCE(notes,'') || %s WHERE id=%s",
                    (f"\n[ANNULÉ] {data.motif}", rid))
    _audit(db, user, request, "REMBOURSEMENT_ANNULE", "CLIENT", r["client_id"], r["numero"], f"Annulé: {data.motif}")
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  SOLDES D'OUVERTURE + SITUATION CLIENT
# ════════════════════════════════════════════════════════════════

class OuvertureIn(BaseModel):
    client_id: int
    montant: float
    date_facture: Optional[date] = None
    date_echeance: Optional[date] = None
    reference: Optional[str] = None


@router_misc.post("/api/factures/ouverture", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF_ROLES))])
def create_ouverture(data: OuvertureIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """What a customer already owed before SOFEM (from the old books). It is an
    open item payments can settle; it carries no VAT and is not in the VAT return."""
    m = r3(D(data.montant))
    if m <= 0:
        raise HTTPException(400, "Montant invalide")
    day = data.date_facture or date.today()
    from routes.tresorerie_comptes import check_periode
    check_periode(db, day, "Le solde d'ouverture")
    with tx(db) as cur:
        cur.execute("SELECT nom FROM clients WHERE id=%s", (data.client_id,))
        c = cur.fetchone()
        if not c:
            raise HTTPException(404, "Client introuvable")
        numero = temp_numero("OUV", db)
        cur.execute("""INSERT INTO factures (numero, source, client_id, client_nom, date_facture, date_echeance,
                           montant_ht, montant_fodec, taux_tva, montant_tva, timbre, montant_ttc, montant_paye,
                           statut, notes, created_by)
                       VALUES (%s,'OUVERTURE',%s,%s,%s,%s,%s,0,0,0,0,%s,0,'ENVOYEE',%s,%s) RETURNING id""",
                    (numero, data.client_id, c["nom"], day, data.date_echeance or day, m, m,
                     f"Solde d'ouverture{(' — ' + data.reference) if data.reference else ''}", user.get("id")))
        fid = cur.fetchone()["id"]
    _audit(db, user, request, "SOLDE_OUVERTURE", "FACTURE", fid, numero, f"Solde d'ouverture {m} TND — {c['nom']}")
    return {"id": fid, "numero": numero, "montant": float(m)}


@router_misc.get("/api/clients/{cid}/situation", dependencies=[Depends(require_roles_decorator(
        ["ADMIN", "MANAGER", "FINANCE", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER"]))])
def client_situation(cid: int, db=Depends(get_db)):
    """Credit limit, encours, customer credit, withholding certificates still expected."""
    c = q(db, "SELECT id, nom, plafond_credit, soumis_retenue, delai_paiement_jours FROM clients WHERE id=%s",
          (cid,), fetch_one=True)
    if not c:
        raise HTTPException(404, "Client introuvable")
    enc = encours_client(db, cid)
    cred = credit_client(db, cid)
    ret = q(db, """SELECT COUNT(*) AS n, COALESCE(SUM(montant),0) AS m FROM retenues_clients
                   WHERE client_id=%s AND statut='ATTENDU'""", (cid,), fetch_one=True) or {}
    plafond = D(c["plafond_credit"]) if c.get("plafond_credit") is not None else None
    return serialize({
        "client": c,
        "plafond_credit": _f(plafond),
        "encours": {k: _f(v) for k, v in enc.items()},
        "disponible_plafond": _f(plafond - enc["total"]) if plafond is not None else None,
        "depasse": bool(plafond is not None and enc["total"] > plafond + EPS),
        "credit": {k: _f(v) for k, v in cred.items()},
        "retenues_attendues": {"nb": int(ret.get("n") or 0), "montant": float(ret.get("m") or 0)},
    })
