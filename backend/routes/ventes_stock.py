"""
SOFEM — Ventes depuis le stock (négoce / distribution)

A sales flow that does not need a production order (OF):

    Commande client ─┐
                     ├─► BL "STOCK" (lines) ─► validation = stock out, lots FEFO ─► Facture (1..n BL)
    Vente directe ───┘

Rules
  • A BL line sells a product (produits) whose stock lives on the stocked article
    it points to (produits.materiau_id), or a stocked article directly (materiau_id).
  • Validation takes the delivered quantities out of stock in ONE transaction:
    lots are taken first-expired-first-out (FEFO); expired lots are never sold.
    Each lot taken is one SORTIE movement in mouvements_stock (the lot ledger) and
    one row in bl_ligne_lots, with its unit cost (→ cost of goods sold, margin).
  • A draft BL is editable. A validated BL is not: cancelling it puts the same
    lots back (ENTREE movements). A BL that is on an active invoice can't be cancelled.
  • Each line carries its own VAT rate and FODEC flag (copied from the product,
    company default when the product has none), so one invoice can mix rates.

Lot on hand = SUM(ENTREE) − SUM(SORTIE) per (article, lot) in mouvements_stock.
Stock that carries no lot (older movements, adjustments) is the "SANS LOT" bucket:
materiaux.stock_actuel − the lots' total. It is taken after the lots.
"""
import io
import logging
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from auth import get_current_user, get_pdf_user, require_any_role, require_pdf_roles, require_roles_decorator
from database import exe, get_db, log_activity, preview_rollback, q, serialize, temp_numero, transaction
from routes.settings import get_all_settings

logger = logging.getLogger("sofem-ventes-stock")
router = APIRouter(prefix="/api/bl", tags=["bl-stock"])

BL_WRITE_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "FINANCE"]
BL_READ_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER",
                 "QUALITY_MANAGER", "FINANCE"]
DELIVERED = ("LIVRE", "LIVRE_PARTIEL")
EPS = Decimal("0.0005")
Q3 = Decimal("0.001")
Q4 = Decimal("0.0001")


# ════════════════════════════════════════════════════════════════
#  Small helpers
# ════════════════════════════════════════════════════════════════

def D(v, default="0") -> Decimal:
    """Decimal from anything (None/'' → default). Never goes through float."""
    if v is None or v == "":
        return Decimal(default)
    if isinstance(v, Decimal):
        return v
    try:
        return Decimal(str(v))
    except Exception:
        return Decimal(default)


def r3(v) -> Decimal:
    return D(v).quantize(Q3, rounding=ROUND_HALF_UP)


def _rows(rows):
    if rows is None:
        return []
    return [rows] if isinstance(rows, dict) else list(rows)


def _user_nom(user):
    return f"{user.get('prenom', '')} {user.get('nom', '')}".strip()


@contextmanager
def tx(db):
    """One real transaction, yielding a RealDictCursor. SOFEM's exe() commits after
    every statement, so multi-step stock postings use this cursor. Delegates to
    database.transaction(), so it also nests safely inside an @atomic route
    (joins the outer transaction instead of committing it early)."""
    cur = db.cursor(cursor_factory=RealDictCursor)
    try:
        with transaction(db):
            yield cur
    finally:
        cur.close()


def company_rates(cfg: dict):
    """(default VAT %, FODEC %, timbre amount) as Decimals, from Paramètres."""
    tva = D(cfg.get("tva_rate", cfg.get("tva_pourcentage", 19)), "19")
    fodec = D(cfg.get("fodec_rate", 1), "1")
    timbre = D(cfg.get("timbre_montant", 1), "1")
    return tva, fodec, timbre


def line_amounts(qte, pu, remise_pct, taux_tva, soumis_fodec, fodec_rate):
    """HT, FODEC, TVA, TTC of one line. TVA is on HT + FODEC (Tunisian rule)."""
    ht = r3(D(qte) * D(pu) * (Decimal(1) - D(remise_pct) / 100))
    fodec = r3(ht * D(fodec_rate) / 100) if soumis_fodec else Decimal("0.000")
    tva = r3((ht + fodec) * D(taux_tva) / 100)
    return {"montant_ht": ht, "montant_fodec": fodec, "montant_tva": tva,
            "montant_ttc": ht + fodec + tva}


# ════════════════════════════════════════════════════════════════
#  Stock by lot (FEFO)
# ════════════════════════════════════════════════════════════════

def lots_on_hand(cur_or_db, materiau_id: int, on_day: Optional[date] = None):
    """Lots with stock for one article, FEFO order, plus the no-lot bucket.

    Returns {"stock_actuel", "lots": [{lot_numero, quantite, date_expiration,
    unit_cost, expire}], "sans_lot", "disponible", "expire_qte"}.
    `cur_or_db` is a cursor inside a transaction, or a db connection (read-only)."""
    on_day = on_day or date.today()

    def run(sql, params, one=False):
        if hasattr(cur_or_db, "execute"):
            cur_or_db.execute(sql, params)
            return cur_or_db.fetchone() if one else cur_or_db.fetchall()
        return q(cur_or_db, sql, params, fetch_one=one)

    mat = run("SELECT id, stock_actuel, COALESCE(prix_wac, prix_unitaire, 0) AS wac "
              "FROM materiaux WHERE id=%s", (materiau_id,), one=True)
    if not mat:
        raise HTTPException(404, f"Article de stock {materiau_id} introuvable")
    stock = D(mat["stock_actuel"])
    wac = D(mat["wac"])

    lots = _rows(run("""
        WITH mv AS (
            SELECT NULLIF(TRIM(COALESCE(lot_numero, lot_number)), '') AS lot,
                   CASE WHEN type = 'ENTREE' THEN quantite
                        WHEN type = 'SORTIE' THEN -quantite ELSE 0 END AS qs,
                   date_expiration, unit_cost, created_at
            FROM mouvements_stock WHERE materiau_id = %s
        )
        SELECT lot AS lot_numero,
               SUM(qs) AS quantite,
               MAX(date_expiration) AS date_expiration,
               SUM(unit_cost * qs) FILTER (WHERE qs > 0 AND unit_cost IS NOT NULL)
                 / NULLIF(SUM(qs) FILTER (WHERE qs > 0 AND unit_cost IS NOT NULL), 0) AS unit_cost,
               MIN(created_at) AS premiere_entree
        FROM mv WHERE lot IS NOT NULL
        GROUP BY lot HAVING SUM(qs) > 0.0005
    """, (materiau_id,)))

    # Expiry typed on a receipt line but not on the movement (older receipts)
    missing = [l["lot_numero"] for l in lots if not l.get("date_expiration")]
    if missing:
        exp_rows = _rows(run("""
            SELECT brl.lot_numero, MAX(brl.date_expiration) AS d
            FROM br_lignes brl
            LEFT JOIN bc_lignes bcl ON bcl.id = brl.bc_ligne_id
            WHERE COALESCE(brl.materiau_id, bcl.materiau_id) = %s
              AND brl.lot_numero = ANY(%s) AND brl.date_expiration IS NOT NULL
            GROUP BY brl.lot_numero
        """, (materiau_id, missing)))
        exp_map = {r["lot_numero"]: r["d"] for r in exp_rows}
        for l in lots:
            if not l.get("date_expiration"):
                l["date_expiration"] = exp_map.get(l["lot_numero"])

    out, lots_total, expired_qty = [], Decimal(0), Decimal(0)
    for l in lots:
        qte = D(l["quantite"])
        exp = l.get("date_expiration")
        is_expired = bool(exp and exp < on_day)
        lots_total += qte
        if is_expired:
            expired_qty += qte
        out.append({
            "lot_numero": l["lot_numero"],
            "quantite": qte,
            "date_expiration": exp,
            "unit_cost": D(l["unit_cost"]) if l.get("unit_cost") is not None else wac,
            "expire": is_expired,
            "premiere_entree": l.get("premiere_entree"),
        })
    # FEFO: earliest expiry first, lots without expiry after, then oldest receipt
    out.sort(key=lambda l: (l["date_expiration"] is None,
                            l["date_expiration"] or date.max,
                            l["premiere_entree"] or datetime.max))
    sans_lot = max(Decimal(0), stock - lots_total)
    # Never promise more than the article's book stock
    disponible = min(max(Decimal(0), stock - expired_qty),
                     sans_lot + sum((l["quantite"] for l in out if not l["expire"]), Decimal(0)))
    return {"stock_actuel": stock, "wac": wac, "lots": out, "sans_lot": sans_lot,
            "disponible": max(Decimal(0), disponible), "expire_qte": expired_qty}


def _qfr(v) -> str:
    """Quantity for a message: 5.000 -> "5", 2.5 -> "2,5"."""
    d = D(v).normalize()
    txt = f"{d:f}"
    return txt.replace(".", ",")


def allocate(stock_info: dict, qte: Decimal, lots_choisis: Optional[list] = None, article: Optional[str] = None):
    """Pick lots for `qte`. Default FEFO; or the lots the user chose.
    Returns [{lot_numero, quantite, unit_cost, date_expiration}] or raises 409."""
    quoi = f"« {article} » : " if article else ""
    by_lot = {l["lot_numero"]: l for l in stock_info["lots"]}
    picks, reste = [], D(qte)
    if lots_choisis:
        for ch in lots_choisis:
            want = D(ch.get("quantite"))
            if want <= 0:
                continue
            lot_no = ch.get("lot_numero") or None
            if lot_no is None:
                avail, cost, exp = stock_info["sans_lot"], stock_info["wac"], None
            else:
                l = by_lot.get(lot_no)
                if not l:
                    raise HTTPException(409, f"{quoi}le lot {lot_no} n'a plus de stock")
                if l["expire"]:
                    raise HTTPException(409, f"{quoi}le lot {lot_no} est expiré depuis le {l['date_expiration']} : vente interdite")
                avail, cost, exp = l["quantite"], l["unit_cost"], l["date_expiration"]
            if want > avail + EPS:
                raise HTTPException(409, f"{quoi}stock insuffisant dans le lot {lot_no or '(sans lot)'} — "
                                         f"{_qfr(avail)} disponible(s), {_qfr(want)} demandé(s)")
            picks.append({"lot_numero": lot_no, "quantite": want, "unit_cost": cost, "date_expiration": exp})
            reste -= want
        if abs(reste) > EPS:
            raise HTTPException(400, "La somme des lots choisis ne fait pas la quantité livrée")
        return picks

    if qte > stock_info["disponible"] + EPS:
        raise HTTPException(409, f"{quoi}stock insuffisant — {_qfr(stock_info['disponible'])} disponible(s) "
                                 f"(hors lots expirés), {_qfr(qte)} demandé(s). Réduisez la quantité livrée "
                                 f"ou réceptionnez du stock d'abord.")
    for l in stock_info["lots"]:
        if reste <= EPS:
            break
        if l["expire"]:
            continue
        take = min(l["quantite"], reste)
        picks.append({"lot_numero": l["lot_numero"], "quantite": take,
                      "unit_cost": l["unit_cost"], "date_expiration": l["date_expiration"]})
        reste -= take
    if reste > EPS:
        take = min(stock_info["sans_lot"], reste)
        if take > EPS:
            picks.append({"lot_numero": None, "quantite": take,
                          "unit_cost": stock_info["wac"], "date_expiration": None})
            reste -= take
    if reste > EPS:
        raise HTTPException(409, f"Stock insuffisant: il manque {reste}")
    return picks


@router.get("/stock/disponible", dependencies=[Depends(require_any_role)])
def stock_disponible(produit_id: Optional[int] = None, materiau_id: Optional[int] = None,
                     db=Depends(get_db)):
    """Stock of the article behind a product (or an article), by lot, FEFO order."""
    if not materiau_id and produit_id:
        p = q(db, "SELECT materiau_id FROM produits WHERE id=%s", (produit_id,), fetch_one=True)
        if not p:
            raise HTTPException(404, "Produit introuvable")
        materiau_id = p.get("materiau_id")
    if not materiau_id:
        return {"materiau_id": None, "stocke": False, "disponible": 0, "lots": []}
    info = lots_on_hand(db, materiau_id)
    return serialize({
        "materiau_id": materiau_id, "stocke": True,
        "stock_actuel": float(info["stock_actuel"]), "disponible": float(info["disponible"]),
        "sans_lot": float(info["sans_lot"]), "expire_qte": float(info["expire_qte"]),
        "lots": [{**l, "quantite": float(l["quantite"]), "unit_cost": float(l["unit_cost"])}
                 for l in info["lots"]],
    })


# ════════════════════════════════════════════════════════════════
#  Lines: normalise what the screen sends
# ════════════════════════════════════════════════════════════════

class BLLigneIn(BaseModel):
    produit_id: Optional[int] = None
    materiau_id: Optional[int] = None
    commande_ligne_id: Optional[int] = None
    designation: Optional[str] = None
    quantite: float
    prix_unitaire_ht: Optional[float] = None
    remise_pct: Optional[float] = 0
    taux_tva: Optional[float] = None
    soumis_fodec: Optional[bool] = None


class BLStockCreate(BaseModel):
    client_id: int
    commande_id: Optional[int] = None
    date_livraison: Optional[date] = None
    destinataire: Optional[str] = None
    adresse: Optional[str] = None
    notes: Optional[str] = None
    lignes: List[BLLigneIn]


class BLLignesUpdate(BaseModel):
    date_livraison: Optional[date] = None
    destinataire: Optional[str] = None
    adresse: Optional[str] = None
    notes: Optional[str] = None
    lignes: List[BLLigneIn]


class LotChoisi(BaseModel):
    lot_numero: Optional[str] = None
    quantite: float


class LigneLivree(BaseModel):
    id: int
    quantite_livree: float
    lots: Optional[List[LotChoisi]] = None


class BLValider(BaseModel):
    date_livraison: Optional[date] = None
    # ADMIN/MANAGER only: deliver even above the customer's credit limit
    forcer: bool = False
    # Omitted ⇒ every line delivered in full (its BL quantity)
    lignes: Optional[List[LigneLivree]] = None


class BLAnnuler(BaseModel):
    reason: str


def _resolve_lignes(cur, raw: List[BLLigneIn], client_id: Optional[int], cfg: dict, allow_service: bool = False,
                    order_services: bool = False):
    """Validate lines and fill product defaults: article, unit, price, VAT, FODEC.
    allow_service: a line with no stock article (transport, assembly, a service sold on the
    order) is kept as a *service line*: priced and invoiced with the BL, no stock movement.
    order_services: only the service lines of an order (they carry their commande_ligne_id)."""
    from routes.pricing import compute_price
    tva_def, fodec_rate, _ = company_rates(cfg)
    # The customer's own VAT rate (Clients › fiscal) comes before the product's and the company's.
    tva_client = None
    if client_id:
        cur.execute("SELECT tva_defaut FROM clients WHERE id=%s", (client_id,))
        row = cur.fetchone()
        if row and row.get("tva_defaut") is not None:
            tva_client = D(row["tva_defaut"])
    out = []
    for i, l in enumerate(raw, 1):
        qte = D(l.quantite)
        if qte <= 0:
            continue
        prod = None
        if l.produit_id:
            cur.execute("""SELECT id, nom, unite, prix_vente_ht, materiau_id, taux_tva, soumis_fodec, est_service
                           FROM produits WHERE id=%s""", (l.produit_id,))
            prod = cur.fetchone()
            if not prod:
                raise HTTPException(404, f"Ligne {i}: produit {l.produit_id} introuvable")
        materiau_id = l.materiau_id or (prod or {}).get("materiau_id")
        mat = None
        if materiau_id:
            cur.execute("SELECT id, nom, unite FROM materiaux WHERE id=%s", (materiau_id,))
            mat = cur.fetchone()
            if not mat:
                raise HTTPException(404, f"Ligne {i}: article de stock {materiau_id} introuvable")
        elif not (allow_service or (order_services and l.commande_ligne_id and (not prod or prod.get("est_service")))):
            raise HTTPException(400, f"Ligne {i}: « {(prod or {}).get('nom') or l.designation} » "
                                     "n'est lié à aucun article de stock (Produits › article de stock)")
        elif not (l.designation or (prod or {}).get("nom")):
            raise HTTPException(400, f"Ligne {i}: désignation manquante")

        if l.prix_unitaire_ht is not None:
            pu = D(l.prix_unitaire_ht)
        elif mat is None:
            pu = D((prod or {}).get("prix_vente_ht"))
        else:
            base = (prod or {}).get("prix_vente_ht")
            try:
                pu = D(compute_price(cur.connection, produit_id=l.produit_id, materiau_id=materiau_id,
                                     client_id=client_id, quantity=float(qte),
                                     base_price=base)["unit_price"])
            except Exception:
                pu = D(base)
        if l.taux_tva is not None:
            taux = D(l.taux_tva)
        elif tva_client is not None:
            taux = tva_client
        elif prod and prod.get("taux_tva") is not None:
            taux = D(prod["taux_tva"])
        else:
            taux = tva_def
        if l.soumis_fodec is not None:
            fodec_flag = bool(l.soumis_fodec)
        elif prod is not None:
            fodec_flag = bool(prod.get("soumis_fodec", True))
        elif mat is None:
            fodec_flag = False  # a service line (transport, assembly): FODEC is on manufactured goods only
        else:
            fodec_flag = False  # a raw stock article sold as is
        remise = D(l.remise_pct or 0)
        if remise < 0 or remise > 100:
            raise HTTPException(400, f"Ligne {i}: remise invalide")
        if pu < 0 or taux < 0:
            raise HTTPException(400, f"Ligne {i}: prix ou TVA négatif")
        out.append({
            "produit_id": l.produit_id, "materiau_id": materiau_id,
            "commande_ligne_id": l.commande_ligne_id,
            "designation": (l.designation or (prod or {}).get("nom") or (mat or {}).get("nom") or "").strip(),
            "unite": (prod or {}).get("unite") or (mat or {}).get("unite"),
            "quantite": qte, "prix_unitaire_ht": pu, "remise_pct": remise,
            "taux_tva": taux, "soumis_fodec": fodec_flag,
            "montant_ht": line_amounts(qte, pu, remise, taux, fodec_flag, fodec_rate)["montant_ht"],
        })
    if not out:
        raise HTTPException(400, "Le BL n'a aucune ligne avec une quantité")
    return out


def _insert_lignes(cur, bl_id, lignes):
    for l in lignes:
        cur.execute("""
            INSERT INTO bl_lignes (bl_id, commande_ligne_id, produit_id, materiau_id, designation, unite,
                                   quantite, prix_unitaire_ht, remise_pct, taux_tva, soumis_fodec, montant_ht)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        """, (bl_id, l["commande_ligne_id"], l["produit_id"], l["materiau_id"], l["designation"][:500],
              l["unite"], l["quantite"], l["prix_unitaire_ht"], l["remise_pct"], l["taux_tva"],
              l["soumis_fodec"], l["montant_ht"]))


def _recompute_bl_totals(cur, bl_id, cfg, delivered: bool):
    """BL totals (estimate of the invoice, without timbre) from its lines."""
    _, fodec_rate, _ = company_rates(cfg)
    cur.execute("SELECT * FROM bl_lignes WHERE bl_id=%s", (bl_id,))
    ht = tva = ttc = cout = Decimal(0)
    for l in cur.fetchall():
        qte = D(l["quantite_livree"]) if delivered else D(l["quantite"])
        a = line_amounts(qte, l["prix_unitaire_ht"], l["remise_pct"], l["taux_tva"],
                         l["soumis_fodec"], fodec_rate)
        ht += a["montant_ht"]
        tva += a["montant_tva"]
        ttc += a["montant_ttc"]
        cout += D(l["cout_total"])
    cur.execute("""UPDATE bons_livraison SET montant_ht=%s, montant_tva=%s, montant_ttc=%s, cout_total=%s
                   WHERE id=%s""", (ht, tva, ttc, cout if delivered else None, bl_id))


def _client_addr(cur, client_id):
    cur.execute("SELECT id, nom, adresse, ville FROM clients WHERE id=%s", (client_id,))
    c = cur.fetchone()
    if not c:
        raise HTTPException(404, "Client introuvable")
    adresse = ", ".join(p for p in [c.get("adresse"), c.get("ville")] if p)
    return c, adresse


# ════════════════════════════════════════════════════════════════
#  Create / edit a stock BL
# ════════════════════════════════════════════════════════════════

def _new_bl(cur, db, client_id, commande_id, date_liv, destinataire, adresse, notes, lignes, cfg):
    numero = temp_numero("BL", db)
    cur.execute("""
        INSERT INTO bons_livraison (numero, type_bl, client_id, commande_id, date_livraison,
                                    destinataire, adresse, notes, statut)
        VALUES (%s, 'STOCK', %s, %s, %s, %s, %s, %s, 'DRAFT') RETURNING id
    """, (numero, client_id, commande_id, date_liv or date.today(), destinataire, adresse, notes))
    bl_id = cur.fetchone()["id"]
    _insert_lignes(cur, bl_id, lignes)
    _recompute_bl_totals(cur, bl_id, cfg, delivered=False)
    return bl_id, numero


@router.post("/stock", status_code=201, dependencies=[Depends(require_roles_decorator(BL_WRITE_ROLES))])
def create_bl_stock(data: BLStockCreate, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """A draft BL sold from stock (direct sale, or a commande's lines picked by hand)."""
    cfg = get_all_settings(db)
    with tx(db) as cur:
        client, adresse = _client_addr(cur, data.client_id)
        if data.commande_id:
            # Locked: two people delivering the same order see each other's delivery notes
            cur.execute("SELECT id, client_id, statut FROM commandes_client WHERE id=%s FOR UPDATE", (data.commande_id,))
            cmd = cur.fetchone()
            if not cmd:
                raise HTTPException(404, "Commande introuvable")
            if (cmd.get("statut") or "").upper() == "ANNULEE":
                raise HTTPException(400, "Commande annulée")
            if cmd.get("client_id") and int(cmd["client_id"]) != int(data.client_id):
                raise HTTPException(400, "Le client du BL n'est pas celui de la commande")
        else:
            for l in data.lignes:
                l.commande_ligne_id = None   # a direct sale delivers no order
        lignes = _resolve_lignes(cur, data.lignes, data.client_id, cfg, order_services=True)
        if data.commande_id:
            _check_order_rest(cur, {"id": None, "commande_id": data.commande_id}, lignes)
        bl_id, numero = _new_bl(cur, db, data.client_id, data.commande_id, data.date_livraison,
                                data.destinataire or client["nom"], data.adresse or adresse,
                                data.notes, lignes, cfg)
    _log(db, user, request, "CREATE", bl_id, numero, f"BL stock {numero} créé — {len(lignes)} ligne(s)")
    return {"id": bl_id, "numero": numero, "bl_numero": numero, "message": "BL créé (brouillon)"}


def commande_restes(db_or_cur, commande_id: int):
    """Per commande line: ordered, delivered (validated BL), planned (draft BL), rest."""
    sql = """
        SELECT cl.id, cl.produit_id, cl.designation, cl.quantite, cl.prix_unitaire_ht,
               (SELECT est_service FROM produits p WHERE p.id = cl.produit_id) AS est_service,
               COALESCE(SUM(CASE WHEN bl.statut IN ('LIVRE','LIVRE_PARTIEL') THEN bll.quantite_livree END), 0) AS livre,
               COALESCE(SUM(CASE WHEN bl.statut = 'DRAFT' THEN bll.quantite END), 0) AS prevu,
               -- made by a work order of this order: it leaves with that OF's BL, even if the product is now sold from stock
               EXISTS (SELECT 1 FROM ordres_fabrication o WHERE o.commande_id = cl.commande_id
                       AND o.produit_id = cl.produit_id AND o.statut <> 'CANCELLED') AS avec_of
        FROM commande_client_lignes cl
        LEFT JOIN bl_lignes bll ON bll.commande_ligne_id = cl.id
        LEFT JOIN bons_livraison bl ON bl.id = bll.bl_id AND bl.type_bl = 'STOCK'
        WHERE cl.commande_id = %s
        GROUP BY cl.id ORDER BY cl.id
    """
    if hasattr(db_or_cur, "execute"):
        db_or_cur.execute(sql, (commande_id,))
        rows = db_or_cur.fetchall()
    else:
        rows = _rows(q(db_or_cur, sql, (commande_id,)))
    for r in rows:
        r["reste"] = max(Decimal(0), D(r["quantite"]) - D(r["livre"]) - D(r["prevu"]))
    return rows


@router.get("/commande/{commande_id}/restes", dependencies=[Depends(require_roles_decorator(BL_READ_ROLES))])
def get_commande_restes(commande_id: int, db=Depends(get_db)):
    rows = commande_restes(db, commande_id)
    return serialize([{**r, "quantite": float(r["quantite"]), "livre": float(r["livre"]),
                       "prevu": float(r["prevu"]), "reste": float(r["reste"])} for r in rows])


@router.post("/from-commande/{commande_id}", status_code=201,
             dependencies=[Depends(require_roles_decorator(BL_WRITE_ROLES))])
def create_bl_from_commande(commande_id: int, request: Request, data: dict = None,
                            user=Depends(get_current_user), db=Depends(get_db)):
    """Draft BL with what is left to deliver on each commande line (price kept)."""
    data = data or {}
    cfg = get_all_settings(db)
    with tx(db) as cur:
        cur.execute("SELECT * FROM commandes_client WHERE id=%s FOR UPDATE", (commande_id,))
        cmd = cur.fetchone()
        if not cmd:
            raise HTTPException(404, "Commande introuvable")
        if (cmd.get("statut") or "").upper() == "ANNULEE":
            raise HTTPException(400, "Commande annulée")
        if not cmd.get("client_id"):
            raise HTTPException(400, "La commande n'a pas de client enregistré")
        raw, via_of = [], []
        for r in commande_restes(cur, commande_id):
            if r["reste"] <= EPS:
                continue
            cur.execute("""SELECT 1 FROM facture_lignes fl JOIN factures f ON f.id = fl.facture_id
                           WHERE fl.commande_ligne_id = %s AND f.statut <> 'ANNULEE' LIMIT 1""", (r["id"],))
            if cur.fetchone():
                continue  # a service line already invoiced with the order: no BL to invoice it again
            if r["produit_id"]:
                cur.execute("SELECT materiau_id, est_service FROM produits WHERE id=%s", (r["produit_id"],))
                pr = cur.fetchone()
                if pr and not pr.get("est_service") and (r["avec_of"] or not pr.get("materiau_id")):
                    # a catalogue product with no stock article is made to order: it leaves
                    # through its work order's BL, never as a stock (or service) line here; so does
                    # a line already launched in production before the product was put in stock
                    via_of.append(r["designation"])
                    continue
            # lines with no product at all (transport, assembly…) become service lines
            raw.append(BLLigneIn(produit_id=r["produit_id"], commande_ligne_id=r["id"],
                                 designation=r["designation"], quantite=float(r["reste"]),
                                 prix_unitaire_ht=float(r["prix_unitaire_ht"] or 0)))
        if not raw:
            if via_of:
                raise HTTPException(400, "Ces lignes se livrent avec leur ordre de fabrication : "
                                         f"{', '.join(via_of)}. Utilisez « Lancer la production », ou mettez le "
                                         "produit en stock pour le vendre sans OF.")
            raise HTTPException(400, "Rien à livrer: toutes les lignes sont livrées ou déjà sur un BL brouillon")
        lignes = _resolve_lignes(cur, raw, cmd["client_id"], cfg, allow_service=True)
        client, adresse = _client_addr(cur, cmd["client_id"])
        bl_id, numero = _new_bl(cur, db, cmd["client_id"], commande_id, data.get("date_livraison"),
                                client["nom"], adresse, data.get("notes") or f"Commande {cmd['numero']}",
                                lignes, cfg)
    _log(db, user, request, "CREATE", bl_id, numero, f"BL {numero} créé depuis la commande {cmd['numero']}")
    msg = f"BL {numero} créé (brouillon)"
    if via_of:
        msg += f" — non inclus (à livrer avec leur ordre de fabrication) : {', '.join(via_of)}"
    return {"id": bl_id, "numero": numero, "bl_numero": numero, "message": msg, "non_inclus": via_of}


def _get_bl_for_update(cur, bl_id):
    # The order first, as everywhere: deliveries of one order go one after the other
    cur.execute("SELECT id FROM commandes_client WHERE id = (SELECT commande_id FROM bons_livraison WHERE id=%s) FOR UPDATE", (bl_id,))
    cur.fetchone()
    cur.execute("SELECT * FROM bons_livraison WHERE id=%s FOR UPDATE", (bl_id,))
    bl = cur.fetchone()
    if not bl:
        raise HTTPException(404, "BL introuvable")
    if bl.get("type_bl") != "STOCK":
        raise HTTPException(400, "Ce BL est lié à un OF: utilisez la livraison d'OF")
    return bl


def _check_order_rest(cur, bl, lignes):
    """A draft BL of an order never carries more of a line than is left to deliver on it."""
    cur.execute("""SELECT commande_ligne_id, SUM(quantite) AS q FROM bl_lignes
                   WHERE bl_id=%s AND commande_ligne_id IS NOT NULL GROUP BY commande_ligne_id""", (bl["id"],))
    here = {r["commande_ligne_id"]: D(r["q"]) for r in cur.fetchall()}
    rows = commande_restes(cur, bl["commande_id"])
    restes = {r["id"]: r for r in rows}
    # a line added in the editor for an article of the order counts against that order line
    cur.execute("SELECT id, materiau_id FROM produits WHERE id = ANY(%s)",
                ([r["produit_id"] for r in rows if r.get("produit_id")],))
    prod_mat = {r["id"]: r["materiau_id"] for r in cur.fetchall()}

    def left(r):
        return D(r["quantite"]) - D(r["livre"]) - (D(r["prevu"]) - here.get(r["id"], Decimal(0)))
    for l in lignes:
        if l.get("commande_ligne_id"):
            continue
        same = [r for r in rows if r.get("produit_id") and (
            l.get("produit_id") == r["produit_id"] or
            (l.get("materiau_id") and l.get("materiau_id") == prod_mat.get(r["produit_id"])))]
        if same:
            # the same article on two order lines: the one that still has room for it
            room = [r for r in same if left(r) - sum((D(x["quantite"]) for x in lignes if x.get("commande_ligne_id") == r["id"]),
                                                     Decimal(0)) >= D(l["quantite"]) - EPS]
            l["commande_ligne_id"] = (room or same)[0]["id"]
    asked = {}
    for l in lignes:
        cl = l.get("commande_ligne_id")
        if cl:
            asked[cl] = asked.get(cl, Decimal(0)) + D(l["quantite"])
    for cl, qte in asked.items():
        r = restes.get(cl)
        if not r:
            if cl in here:
                continue
            raise HTTPException(400, "Une ligne de ce BL vient d'une autre commande : choisissez à nouveau la commande")
        if cl not in here:
            if r["avec_of"]:
                raise HTTPException(409, f"« {r['designation']} » est en production pour cette commande : "
                                         "il se livre avec le BL de son ordre de fabrication")
            cur.execute("""SELECT f.numero FROM facture_lignes fl JOIN factures f ON f.id = fl.facture_id
                           WHERE fl.commande_ligne_id = %s AND f.statut <> 'ANNULEE' LIMIT 1""", (cl,))
            f = cur.fetchone()
            if f:
                raise HTTPException(409, f"« {r['designation']} » est déjà facturé avec la commande ({f['numero']})")
        if qte > left(r) + EPS:
            raise HTTPException(400, f"« {r['designation']} » : {qte.normalize():f} sur ce BL, "
                                     f"il reste {max(left(r), Decimal(0)).normalize():f} à livrer sur la commande")


def _check_not_over_delivered(cur, bl, livres):
    """At delivery: what has left for the order plus this BL never exceeds the order (drafts made before this rule)."""
    par_ligne = {}
    for cl, qte in livres:
        if cl:
            par_ligne[cl] = par_ligne.get(cl, Decimal(0)) + qte
    for r in commande_restes(cur, bl["commande_id"]) if par_ligne else []:
        qte = par_ligne.get(r["id"], Decimal(0))
        reste = max(Decimal(0), D(r["quantite"]) - D(r["livre"]))
        if qte > reste + EPS:
            raise HTTPException(409, f"« {r['designation']} » : {qte.normalize():f} sur ce BL, il reste {reste.normalize():f} à livrer "
                                     "sur la commande (déjà livré par un autre BL). Corrigez ou annulez ce BL")


@router.put("/{bl_id}/lignes/{ligne_id}/prix", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE"]))])
def set_prix_ligne(bl_id: int, ligne_id: int, data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """New price of a line, delivered or not, until it is invoiced; carried to the order and the draft invoice
    (routes/prix_vente.py)."""
    from routes.prix_vente import demande_prix
    with transaction(db):
        l = q(db, "SELECT produit_id FROM bl_lignes WHERE id=%s AND bl_id=%s", (ligne_id, bl_id), fetch_one=True)
        if not l:
            raise HTTPException(404, "Ligne de BL introuvable")
        return demande_prix(db, "bl", ligne_id, data, user, request, l["produit_id"])


@router.put("/{bl_id}/lignes", dependencies=[Depends(require_roles_decorator(BL_WRITE_ROLES))])
def update_bl_lignes(bl_id: int, data: BLLignesUpdate, request: Request,
                     user=Depends(get_current_user), db=Depends(get_db)):
    """Replace the lines of a draft BL."""
    cfg = get_all_settings(db)
    with tx(db) as cur:
        bl = _get_bl_for_update(cur, bl_id)
        if bl["statut"] != "DRAFT":
            raise HTTPException(409, "Seul un BL brouillon peut être modifié")
        # service lines (no stock article) that came from the order stay on the edited BL
        lignes = _resolve_lignes(cur, data.lignes, bl["client_id"], cfg, allow_service=True)
        if bl.get("commande_id"):
            _check_order_rest(cur, bl, lignes)
        cur.execute("DELETE FROM bl_lignes WHERE bl_id=%s", (bl_id,))
        _insert_lignes(cur, bl_id, lignes)
        cur.execute("""UPDATE bons_livraison SET date_livraison=COALESCE(%s, date_livraison),
                           destinataire=COALESCE(%s, destinataire), adresse=COALESCE(%s, adresse),
                           notes=COALESCE(%s, notes) WHERE id=%s""",
                    (data.date_livraison, data.destinataire, data.adresse, data.notes, bl_id))
        _recompute_bl_totals(cur, bl_id, cfg, delivered=False)
        if bl.get("commande_id") and user.get("role") in ("ADMIN", "MANAGER", "FINANCE"):
            # A price changed here is the new price of the sale: the order follows (unless part of it is invoiced)
            from routes.prix_vente import changer_prix
            cur.execute("""SELECT bll.id, bll.prix_unitaire_ht FROM bl_lignes bll JOIN commande_client_lignes cl ON cl.id = bll.commande_ligne_id
                           WHERE bll.bl_id=%s AND bll.prix_unitaire_ht <> cl.prix_unitaire_ht AND bll.prix_unitaire_ht > 0""", (bl_id,))
            for l in cur.fetchall():
                changer_prix(db, "bl", l["id"], l["prix_unitaire_ht"], user, request.client.host if request.client else None)
    _log(db, user, request, "UPDATE", bl_id, bl["numero"], f"Lignes du BL {bl['numero']} modifiées")
    return {"ok": True, "message": "BL mis à jour"}


# ════════════════════════════════════════════════════════════════
#  Detail
# ════════════════════════════════════════════════════════════════

def bl_detail(db, bl_id: int):
    bl = q(db, """
        SELECT bl.*, bl.numero AS bl_numero, c.nom AS client_nom, c.matricule_fiscal AS client_mf,
               c.adresse AS client_adresse, c.ville AS client_ville, c.telephone AS client_tel,
               c.email AS client_email, cc.numero AS commande_numero, cc.reference_client, f.numero AS facture_numero,
               f.statut AS facture_statut, o.numero AS of_numero, p.nom AS produit_nom, p.code AS produit_code
        FROM bons_livraison bl
        LEFT JOIN ordres_fabrication o ON o.id = bl.of_id
        LEFT JOIN produits p ON p.id = o.produit_id
        LEFT JOIN clients c ON c.id = bl.client_id
        LEFT JOIN commandes_client cc ON cc.id = bl.commande_id
        LEFT JOIN factures f ON f.id = bl.facture_id
        WHERE bl.id = %s
    """, (bl_id,), fetch_one=True)
    if not bl:
        raise HTTPException(404, "BL introuvable")
    bl = serialize(bl)
    lignes = serialize(_rows(q(db, """
        SELECT bll.*, m.code AS materiau_code, m.nom AS materiau_nom
        FROM bl_lignes bll LEFT JOIN materiaux m ON m.id = bll.materiau_id
        WHERE bll.bl_id = %s ORDER BY bll.id
    """, (bl_id,))))
    lots = serialize(_rows(q(db, """
        SELECT ll.* FROM bl_ligne_lots ll JOIN bl_lignes bll ON bll.id = ll.bl_ligne_id
        WHERE bll.bl_id = %s ORDER BY ll.id
    """, (bl_id,))))
    for l in lignes:
        l["lots"] = [x for x in lots if x["bl_ligne_id"] == l["id"]]
        if bl["statut"] in DELIVERED and l.get("cout_total") is not None:
            l["marge"] = round(float(l["montant_ht"] or 0) - float(l["cout_total"] or 0), 3)
    bl["lignes"] = lignes
    if bl["statut"] in DELIVERED and bl.get("cout_total") is not None:
        bl["marge"] = round(float(bl.get("montant_ht") or 0) - float(bl["cout_total"] or 0), 3)
    return bl


@router.get("/{bl_id}/detail", dependencies=[Depends(require_roles_decorator(BL_READ_ROLES))])
def get_bl_detail(bl_id: int, db=Depends(get_db)):
    return bl_detail(db, bl_id)


# ════════════════════════════════════════════════════════════════
#  Validate = deliver: stock out by lot, in one transaction
# ════════════════════════════════════════════════════════════════

def _post_movement(cur, materiau_id, sens, qte, lot, exp, cost, motif, doc_id, numero, doc_type="BL"):
    """Change the article's book stock and write the ledger line. Caller holds the row lock."""
    cur.execute("SELECT stock_actuel FROM materiaux WHERE id=%s", (materiau_id,))
    avant = D(cur.fetchone()["stock_actuel"])
    apres = avant + qte if sens == "ENTREE" else avant - qte
    if apres < -EPS:
        raise HTTPException(409, f"Stock insuffisant pour l'article {materiau_id}")
    cur.execute("UPDATE materiaux SET stock_actuel=%s WHERE id=%s", (apres, materiau_id))
    cur.execute("""
        INSERT INTO mouvements_stock (materiau_id, type, quantite, stock_avant, stock_apres, motif,
                                      document_type, document_id, reference, unit_cost, lot_numero,
                                      date_expiration)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, (materiau_id, sens, qte, avant, apres, motif, doc_type, doc_id, numero, cost, lot, exp))


@router.post("/{bl_id}/valider", dependencies=[Depends(require_roles_decorator(BL_WRITE_ROLES))])
def valider_bl(bl_id: int, data: BLValider, request: Request,
               user=Depends(get_current_user), db=Depends(get_db)):
    """Deliver a draft stock BL: quantities delivered per line, lots FEFO (or chosen),
    stock out, cost per line. Delivered less than the BL on any line ⇒ LIVRE_PARTIEL
    (the rest stays to deliver on the commande)."""
    cfg = get_all_settings(db)
    day = data.date_livraison or date.today()
    from routes.tresorerie_comptes import check_periode
    check_periode(db, day, "La livraison")
    with tx(db) as cur:
        bl = _get_bl_for_update(cur, bl_id)
        if bl["statut"] != "DRAFT":
            raise HTTPException(409, f"BL déjà traité (statut {bl['statut']})")
        cur.execute("SELECT * FROM bl_lignes WHERE bl_id=%s ORDER BY id", (bl_id,))
        lignes = cur.fetchall()
        if not lignes:
            raise HTTPException(400, "BL sans lignes")
        asked = {x.id: x for x in (data.lignes or [])}
        unknown = set(asked) - {l["id"] for l in lignes}
        if unknown:
            raise HTTPException(400, f"Lignes inconnues pour ce BL: {sorted(unknown)}")
        if bl.get("commande_id"):
            # (more than the BL itself says is refused line by line below)
            _check_not_over_delivered(cur, bl, [
                (l.get("commande_ligne_id"), min(D(asked[l["id"]].quantite_livree), D(l["quantite"])) if l["id"] in asked
                 else D(l["quantite"])) for l in lignes])

        # Lock every article touched, in id order (no deadlock between two deliveries)
        mat_ids = sorted({int(l["materiau_id"]) for l in lignes if l.get("materiau_id")})
        for mid in mat_ids:
            cur.execute("SELECT id FROM materiaux WHERE id=%s FOR UPDATE", (mid,))

        # Credit limit, checked on the server before any goods leave
        _, fodec_rate0, _ = company_rates(cfg)
        projected = sum((line_amounts(D(asked[l["id"]].quantite_livree) if l["id"] in asked else D(l["quantite"]),
                                      l["prix_unitaire_ht"], l["remise_pct"], l["taux_tva"], l["soumis_fodec"],
                                      fodec_rate0)["montant_ttc"] for l in lignes), Decimal(0))
        from routes.creances_ext import check_plafond
        plafond_msg = check_plafond(cur, bl["client_id"], projected, data.forcer, user)

        partiel, total_livre = False, Decimal(0)
        for l in lignes:
            prevu = D(l["quantite"])
            a = asked.get(l["id"])
            livre = D(a.quantite_livree) if a else prevu
            if livre < 0:
                raise HTTPException(400, f"Quantité livrée négative ({l['designation']})")
            if livre > prevu + EPS:
                # More than the BL (and so than the order) says: invoicing would follow it.
                raise HTTPException(400, f"« {l['designation']} » : {livre.normalize():f} livré(s) pour "
                                         f"{prevu.normalize():f} prévu(s) sur le BL — modifiez d'abord le BL "
                                         "(ou la commande) si le client prend davantage")
            if livre < prevu - EPS:
                partiel = True
            picks = []
            if livre > EPS and l.get("materiau_id"):   # service lines (no stock article) move no stock
                info = lots_on_hand(cur, int(l["materiau_id"]), day)
                picks = allocate(info, livre, [c.dict() for c in (a.lots or [])] if a and a.lots else None,
                                 article=l.get("designation"))
            cout = Decimal(0)
            for p in picks:
                cout += p["quantite"] * D(p["unit_cost"])
                _post_movement(cur, int(l["materiau_id"]), "SORTIE", p["quantite"], p["lot_numero"],
                               p["date_expiration"], D(p["unit_cost"]).quantize(Q4),
                               f"Livraison {bl['numero']}", bl_id, bl["numero"])
                cur.execute("""INSERT INTO bl_ligne_lots (bl_ligne_id, materiau_id, lot_numero, date_expiration,
                                                          quantite, unit_cost)
                               VALUES (%s,%s,%s,%s,%s,%s)""",
                            (l["id"], l["materiau_id"], p["lot_numero"], p["date_expiration"],
                             p["quantite"], D(p["unit_cost"]).quantize(Q4)))
            _, fodec_rate, _ = company_rates(cfg)
            ht = line_amounts(livre, l["prix_unitaire_ht"], l["remise_pct"], l["taux_tva"],
                              l["soumis_fodec"], fodec_rate)["montant_ht"]
            cur.execute("""UPDATE bl_lignes SET quantite_livree=%s, montant_ht=%s, cout_unitaire=%s, cout_total=%s
                           WHERE id=%s""",
                        (livre, ht, (cout / livre).quantize(Q4) if livre > 0 else None, r3(cout), l["id"]))
            total_livre += livre
        if total_livre <= EPS:
            raise HTTPException(400, "Rien n'est livré: utilisez « Annuler » pour un BL non livré")
        statut = "LIVRE_PARTIEL" if partiel else "LIVRE"
        cur.execute("""UPDATE bons_livraison SET statut=%s, date_livraison=%s, valide_le=CURRENT_TIMESTAMP,
                           valide_par=%s, quantite=NULL, quantite_livree=%s WHERE id=%s""",
                    (statut, day, user.get("id"), total_livre, bl_id))
        _recompute_bl_totals(cur, bl_id, cfg, delivered=True)
    _log(db, user, request, "LIVRER", bl_id, bl["numero"],
         f"BL {bl['numero']} livré ({'partiel' if partiel else 'complet'}) — sortie de stock par lot"
         + (f" — PLAFOND FORCÉ: {plafond_msg}" if plafond_msg else ""))
    return {"ok": True, "statut": statut, "message": f"BL {bl['numero']} validé — stock mis à jour",
            "bl": bl_detail(db, bl_id)}


def cancel_stock_bl(db, bl_id: int, reason: str, user: dict):
    """Draft → ANNULE. Delivered → lots put back (ENTREE movements), then ANNULE.
    Refused while the BL is on an active invoice."""
    if not (reason or "").strip():
        raise HTTPException(400, "Motif d'annulation obligatoire")
    with tx(db) as cur:
        bl = _get_bl_for_update(cur, bl_id)
        if bl["statut"] == "ANNULE":
            raise HTTPException(400, "BL déjà annulé")
        if bl.get("facture_id"):
            cur.execute("SELECT numero, statut FROM factures WHERE id=%s", (bl["facture_id"],))
            f = cur.fetchone()
            if f and f["statut"] != "ANNULEE":
                raise HTTPException(409, f"BL facturé ({f['numero']}): annulez d'abord la facture ou faites un avoir")
        if bl["statut"] in DELIVERED:
            cur.execute("""SELECT ll.* FROM bl_ligne_lots ll JOIN bl_lignes bll ON bll.id = ll.bl_ligne_id
                           WHERE bll.bl_id=%s ORDER BY ll.materiau_id, ll.id""", (bl_id,))
            picks = cur.fetchall()
            for mid in sorted({int(p["materiau_id"]) for p in picks}):
                cur.execute("SELECT id FROM materiaux WHERE id=%s FOR UPDATE", (mid,))
            for p in picks:
                _post_movement(cur, int(p["materiau_id"]), "ENTREE", D(p["quantite"]), p["lot_numero"],
                               p["date_expiration"], D(p["unit_cost"]),
                               f"Annulation {bl['numero']}: {reason[:120]}", bl_id, bl["numero"])
        notes = ((bl.get("notes") or "") + f"\n[ANNULÉ] {reason}").strip()
        cur.execute("UPDATE bons_livraison SET statut='ANNULE', notes=%s WHERE id=%s", (notes, bl_id))
    return bl


@router.post("/{bl_id}/annuler-stock", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE"]))])
def annuler_bl_stock(bl_id: int, data: BLAnnuler, request: Request,
                     user=Depends(get_current_user), db=Depends(get_db)):
    bl = cancel_stock_bl(db, bl_id, data.reason, user)
    was_delivered = bl["statut"] in DELIVERED
    _log(db, user, request, "CANCEL", bl_id, bl["numero"],
         f"BL {bl['numero']} annulé{' — stock remis par lot' if was_delivered else ''}: {data.reason}")
    return {"ok": True, "message": f"BL {bl['numero']} annulé" + (" — stock remis" if was_delivered else "")}


def _log(db, user, request, action, bl_id, numero, summary):
    try:
        log_activity(db, action=f"BL_{action}", entity_type="BL", entity_id=bl_id, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None,
                     changes_summary=summary)
    except Exception as e:  # logging must never break a posted delivery
        logger.warning(f"log_activity failed for BL {numero}: {e}")


# ════════════════════════════════════════════════════════════════
#  PDF of a stock BL (lines, lots, optional prices)
# ════════════════════════════════════════════════════════════════

def build_bl_stock_pdf(db, bl_id: int, avec_prix: bool = False) -> bytes:
    from routes.devis import _load_cfg, _pdf_colors, _draw_client_block, _draw_notes, _draw_signature
    from routes.facture import draw_header, draw_footer
    bl = bl_detail(db, bl_id)
    cfg, s = _load_cfg(db)
    co = _pdf_colors(cfg)
    W, H = A4
    buf = io.BytesIO()
    numero = bl["numero"]
    from routes.devis import _fr_date
    now = _fr_date(bl.get("date_livraison")) if bl.get("date_livraison") else datetime.now().strftime("%d/%m/%Y")
    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"BL {numero}")
    SAFE_Y = 44 * mm

    def footer():
        draw_footer(c, W, colors, numero, now, s["nom"], s["tag"], s["addr"], s["ville"], s["web"], s["mf"], s["pied"], cfg=cfg)

    def new_page():
        footer(); c.showPage()
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9)
        c.drawString(15 * mm, H - 12 * mm, f"{s['nom']}  ·  BON DE LIVRAISON {numero}  (suite)")
        return H - 20 * mm

    draw_header(c, W, H, colors, "BON DE LIVRAISON", numero, now, cfg=cfg)
    y = H - 63 * mm
    _draw_client_block(c, W, y, {"nom": bl.get("client_nom") or bl.get("destinataire"),
                                 "adresse": bl.get("adresse") or bl.get("client_adresse"),
                                 "ville": None if bl.get("adresse") else bl.get("client_ville"),
                                 "telephone": bl.get("client_tel"), "matricule_fiscal": bl.get("client_mf")}, co)
    y_cur = y - 8 * mm
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
    infos = [f"Date: {_fr_date(bl.get('date_livraison'))}"]
    if bl.get("commande_numero"):
        infos.append(f"Commande: {bl['commande_numero']}")
    if bl.get("reference_client"):
        infos.append(f"Votre commande: {bl['reference_client']}")
    if bl["statut"] == "DRAFT":
        infos.append("PROVISOIRE (non validé)")
    c.drawString(15 * mm, y_cur, "   ·   ".join(infos))
    y_cur -= 10 * mm

    from pdf_facture import _n as _fr_num, _q as _fr_q
    delivered = bl["statut"] in DELIVERED
    cols = [15 * mm, 95 * mm, 118 * mm, 141 * mm] + ([158 * mm, 178 * mm] if avec_prix else [])
    hdrs = ["DÉSIGNATION / LOTS", "UNITÉ", "COMMANDÉ", "LIVRÉ"] + (["P.U. HT", "TOTAL HT"] if avec_prix else [])

    def head(yc):
        c.setFillColor(co["HEAD"]); c.rect(15 * mm, yc - 6 * mm, W - 30 * mm, 8 * mm, fill=1, stroke=0)
        c.setFillColor(co["WHITE"]); c.setFont("Helvetica-Bold", 7)
        for i, h in enumerate(hdrs):
            c.drawString(cols[i] + 1.5 * mm, yc - 3 * mm, h)
        return yc - 6 * mm

    y_cur = head(y_cur)
    for l in bl["lignes"]:
        lots_txt = ", ".join(f"{x.get('lot_numero') or 'sans lot'} ({float(x['quantite']):g}"
                             + (f", DLC {str(x['date_expiration'])[:10]}" if x.get('date_expiration') else "") + ")"
                             for x in l.get("lots", []))
        from reportlab.lib.utils import simpleSplit
        des_lines = simpleSplit(str(l["designation"] or ""), "Helvetica", 8, cols[1] - cols[0] - 3 * mm)[:4] or [""]
        rh = (11 * mm if lots_txt else 8 * mm) + (len(des_lines) - 1) * 3.4 * mm
        if y_cur - rh < SAFE_Y:
            y_cur = head(new_page())
        y_cur -= rh
        c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.3); c.line(15 * mm, y_cur, W - 15 * mm, y_cur)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
        for i, ln in enumerate(des_lines):
            c.drawString(cols[0] + 1.5 * mm, y_cur + rh - 5 * mm - i * 3.4 * mm, ln)
        if lots_txt:
            c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 6.5)
            c.drawString(cols[0] + 1.5 * mm, y_cur + 2 * mm, ("Lots: " + lots_txt)[:95])
            c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
        c.drawString(cols[1] + 1.5 * mm, y_cur + rh - 5 * mm, str(l.get("unite") or ""))
        c.drawString(cols[2] + 1.5 * mm, y_cur + rh - 5 * mm, _fr_q(l["quantite"]))
        c.drawString(cols[3] + 1.5 * mm, y_cur + rh - 5 * mm,
                     _fr_q(l["quantite_livree"]) if delivered and l.get("quantite_livree") is not None else "")
        if avec_prix:
            c.drawString(cols[4] + 1.5 * mm, y_cur + rh - 5 * mm, _fr_num(l["prix_unitaire_ht"]))
            c.drawString(cols[5] + 1.5 * mm, y_cur + rh - 5 * mm, _fr_num(l["montant_ht"]))

    if avec_prix:
        if y_cur < SAFE_Y + 30 * mm:
            y_cur = new_page()
        y_cur -= 8 * mm
        c.setFont("Helvetica-Bold", 9); c.setFillColor(co["DARK"])
        for lbl, key in [("Total HT", "montant_ht"), ("TVA", "montant_tva"), ("Total TTC (hors timbre)", "montant_ttc")]:
            c.drawString(W - 85 * mm, y_cur, lbl)
            c.drawRightString(W - 17 * mm, y_cur, f"{_fr_num(bl.get(key))} TND")
            y_cur -= 6 * mm
    y_cur = _draw_notes(c, y_cur, bl.get("notes"), co)
    _draw_signature(c, W, y_cur, co)
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8)
    c.drawString(15 * mm, y_cur - 20 * mm, "Reçu par (nom, signature):")
    footer()
    c.save()
    return buf.getvalue()


@router.get("/{bl_id}/pdf-stock")
def get_bl_stock_pdf(bl_id: int, avec_prix: int = 0, user=Depends(require_pdf_roles(BL_READ_ROLES)), db=Depends(get_db)):
    pdf = build_bl_stock_pdf(db, bl_id, bool(avec_prix))
    num = q(db, "SELECT numero FROM bons_livraison WHERE id=%s", (bl_id,), fetch_one=True) or {}
    return StreamingResponse(io.BytesIO(pdf), media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="{num.get("numero", "BL")}.pdf"'})


@router.post("/stock/preview/pdf", dependencies=[Depends(require_roles_decorator(BL_WRITE_ROLES))])
def preview_bl_stock_pdf(data: BLStockCreate, request: Request, avec_prix: int = 0,
                         user=Depends(get_current_user), db=Depends(get_db)):
    """The delivery note being typed, rendered as it will print. Nothing is saved."""
    def run():
        r = create_bl_stock(data, request, user=user, db=db)
        exe(db, "UPDATE bons_livraison SET numero=%s WHERE id=%s", ("APERÇU", r["id"]))
        return StreamingResponse(io.BytesIO(build_bl_stock_pdf(db, r["id"], bool(avec_prix))),
                                 media_type="application/pdf",
                                 headers={"Content-Disposition": 'inline; filename="apercu-bl.pdf"'})
    return preview_rollback(db, run)
