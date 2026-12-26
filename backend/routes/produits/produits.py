"""SOFEM MES v10.0 — Produits CRUD with ISO 9001 Logging"""

from fastapi import APIRouter, Depends, HTTPException, Request
from datetime import datetime
import json
import logging
from typing import List, Literal, Optional

from pydantic import BaseModel, Field
from database import get_db, q, exe, serialize, log_activity, log_price_change, log_change, atomic, in_transaction
from validation import num
from auth import require_any_role, require_manager_or_admin, get_current_user
from models import ProduitCreate, ProduitUpdate, DeactivateRequest

logger = logging.getLogger("sofem-mes")

router = APIRouter(prefix="/api/produits", tags=["produits"])


def _migrate(db):
    """No-op: this schema is created by backend/migrations (see migrate.py). Kept so existing callers still work."""
    return None


def next_code(db) -> str:
    rows = q(db, "SELECT code FROM produits WHERE code LIKE 'SOFEM-%' ORDER BY id DESC LIMIT 1")
    last = 0
    if rows:
        try:
            last = int(rows[0]["code"].split("-")[-1])
        except (ValueError, IndexError) as e:
            logger.warning(f"Failed to parse product code: {e}")
    return f"SOFEM-{str(last+1).zfill(3)}"


def _code_mode(db) -> str:
    """Return 'AUTO' or 'MANUAL' from settings table."""
    row = q(db, "SELECT valeur FROM settings WHERE cle='produit_code_mode'", fetch_one=True)
    return (row.get("valeur") or "AUTO").upper() if row else "AUTO"


@router.get("", dependencies=[Depends(require_any_role)])
def list_produits(db=Depends(get_db)):
    _migrate(db)
    prods = q(db, "SELECT * FROM produits ORDER BY nom")
    for p in prods:
        p["bom"] = q(db, """
            SELECT b.*, m.nom materiau_nom, m.code materiau_code, m.unite
            FROM bom b JOIN materiaux m ON m.id = b.materiau_id
            WHERE b.produit_id = %s ORDER BY m.nom
        """, (p["id"],))
    return serialize(prods)


@router.get("/{pid}", dependencies=[Depends(require_any_role)])
def get_produit(pid: int, db=Depends(get_db)):
    p = q(db, "SELECT * FROM produits WHERE id=%s", (pid,), fetch_one=True)
    if not p: raise HTTPException(404, "Produit introuvable")
    p["bom"] = q(db, """
        SELECT b.*, m.nom materiau_nom, m.code materiau_code,
               m.unite, m.stock_actuel, m.stock_minimum
        FROM bom b JOIN materiaux m ON m.id = b.materiau_id
        WHERE b.produit_id = %s ORDER BY m.nom
    """, (pid,))
    return serialize(p)


@router.get("/a-completer/count", dependencies=[Depends(require_manager_or_admin)])
def count_produits_a_completer(db=Depends(get_db)):
    """Products created automatically from a quote or an order whose sheet a manager
    has not completed yet (menu badge)."""
    row = q(db, "SELECT COUNT(*) AS n FROM produits WHERE a_completer", fetch_one=True)
    return {"count": int((row or {}).get("n") or 0)}


@router.post("", status_code=201, dependencies=[Depends(require_manager_or_admin)])
@atomic
def create_produit(data: ProduitCreate, request: Request = None, user=Depends(get_current_user), db=Depends(get_db)):
    res = insert_produit(db, data)
    if data.stock_initial is not None:
        mettre_en_stock(db, res["id"], data.stock_initial, data.cout_unitaire, user, request)
    return res


class StockDirectIn(BaseModel):
    quantite: float = Field(gt=0, allow_inf_nan=False)
    cout_unitaire: Optional[float] = Field(None, ge=0, allow_inf_nan=False)


@router.post("/{pid}/stock-direct", dependencies=[Depends(require_manager_or_admin)])
@atomic
def stock_direct(pid: int, data: StockDirectIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Sell a product without a work order: put `quantite` of it in stock, from the product sheet or a sales line."""
    return mettre_en_stock(db, pid, data.quantite, data.cout_unitaire, user, request)


def mettre_en_stock(db, pid: int, quantite: float, cout, user, request=None):
    """Add `quantite` to the product's stock. A product with no stock article yet gets its own one (same code and
    name): from then on it is delivered from stock, and "launch production" leaves it out. Call in a transaction."""
    from routes.ventes_stock import D, Q4, tx, _post_movement
    qte = D(quantite).quantize(D("0.01"))   # stock is kept to 2 decimals
    if qte <= 0:
        raise HTTPException(400, "La quantité doit être supérieure à 0")
    p = q(db, "SELECT id, code, nom, unite, materiau_id, est_service FROM produits WHERE id=%s FOR UPDATE", (pid,), fetch_one=True)
    if not p:
        raise HTTPException(404, "Produit introuvable")
    if p.get("est_service"):
        raise HTTPException(400, "Une prestation n'a pas de stock")
    mid = p.get("materiau_id")
    with tx(db) as cur:
        if not mid:
            code = p["code"]
            cur.execute("SELECT 1 FROM materiaux WHERE code=%s", (code,))
            if cur.fetchone():
                code = f"PF-{pid}"
            cur.execute("INSERT INTO materiaux (code, nom, unite, stock_actuel, prix_unitaire) VALUES (%s,%s,%s,0,%s) RETURNING id",
                        (code, p["nom"], p.get("unite") or "pcs", D(cout)))
            mid = cur.fetchone()["id"]
            cur.execute("UPDATE produits SET materiau_id=%s WHERE id=%s", (mid, pid))
        cur.execute("SELECT stock_actuel, COALESCE(prix_wac, prix_unitaire, 0) AS wac FROM materiaux WHERE id=%s FOR UPDATE", (mid,))
        m = cur.fetchone()
        avant, wac = max(D(0), D(m["stock_actuel"])), D(m["wac"])
        unit = D(cout) if cout is not None else wac
        _post_movement(cur, mid, "ENTREE", qte, None, None, unit, "Mise en stock du produit (vente sans OF)", pid, p["code"], doc_type="PRODUIT")
        cur.execute("UPDATE materiaux SET prix_wac=%s WHERE id=%s", (((avant * wac + qte * unit) / (avant + qte)).quantize(Q4), mid))
        cur.execute("SELECT stock_actuel FROM materiaux WHERE id=%s", (mid,))
        stock = float(cur.fetchone()["stock_actuel"])
    log_activity(db, action="STOCK_MOVEMENT", entity_type="PRODUIT", entity_id=pid, entity_numero=p["code"],
                 user_id=user.get("id"), user_nom=f"{user.get('prenom', '')} {user.get('nom', '')}".strip(), user_role=user.get("role"),
                 ip_address=request.client.host if request and request.client else None,
                 changes_summary=f"Mise en stock pour vente sans OF : +{qte} — {p['nom']}")
    return {"id": pid, "materiau_id": mid, "stock_actuel": stock}


def insert_produit(db, data: ProduitCreate, *, a_completer: bool = False):
    """Create a catalogue product. `a_completer`: created automatically from a sales
    line (name, unit and price only): it gets a code even when codes are typed by
    hand (MANUAL mode) and is listed "to complete" until a manager saves its sheet."""
    _migrate(db)
    mode = _code_mode(db)
    if mode == "MANUAL" and not (a_completer and not (data.code_manuel or "").strip()):
        code = (data.code_manuel or "").strip()
        if not code:
            raise HTTPException(400, "Code produit requis en mode Manuel")
        existing = q(db, "SELECT id FROM produits WHERE code=%s", (code,), fetch_one=True)
        if existing:
            raise HTTPException(400, f"Code {code} déjà utilisé")
    else:
        code = next_code(db)
    _check_sale_fields(db, data.materiau_id, data.taux_tva, bool(data.est_service))
    service = bool(data.est_service)
    fodec = (not service) if data.soumis_fodec is None else data.soumis_fodec   # FODEC is on goods
    row = q(db,
        """INSERT INTO produits (code,nom,description,prix_vente_ht,famille,unite,materiau_id,taux_tva,soumis_fodec,
                                 a_completer,est_service)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (code, data.nom, data.description, data.prix_vente_ht, data.famille, data.unite or 'pcs',
         data.materiau_id, data.taux_tva, fodec, bool(a_completer), service),
        fetch_one=True)
    if not in_transaction(db):      # also called from inside a quote conversion (one transaction)
        db.commit()
    return {"id": row["id"] if row else None, "code": code, "message": f"Produit créé — {code}"}


def _check_sale_fields(db, materiau_id, taux_tva, est_service=False):
    if est_service and materiau_id is not None:
        raise HTTPException(400, "Une prestation ne sort pas du stock : retirez l'article de stock")
    if materiau_id is not None and not q(db, "SELECT 1 FROM materiaux WHERE id=%s", (materiau_id,), fetch_one=True):
        raise HTTPException(400, "Article de stock introuvable")
    if taux_tva is not None and not (0 <= float(taux_tva) <= 100):
        raise HTTPException(400, "Taux de TVA invalide")


@router.put("/{pid}", dependencies=[Depends(require_manager_or_admin)])
def update_produit(pid: int, data: ProduitUpdate, request: Request = None,
                   user=Depends(get_current_user), db=Depends(get_db)):
    _migrate(db)
    before = q(db, "SELECT * FROM produits WHERE id=%s", (pid,), fetch_one=True)
    if not before:
        raise HTTPException(404, "Produit introuvable")
    before = serialize(before)

    changes = data.dict(exclude_none=True)
    # These two may be cleared on purpose (null = no stock article / company VAT)
    for k in ("materiau_id", "taux_tva"):
        if k in data.__fields_set__:
            changes[k] = getattr(data, k)
    service = changes.get("est_service", before.get("est_service"))
    _check_sale_fields(db, changes.get("materiau_id", before.get("materiau_id") if service else None),
                       changes.get("taux_tva"), bool(service))
    fields, vals = [], []
    for f, v in changes.items():
        fields.append(f"{f}=%s"); vals.append(v)
    if not fields: raise HTTPException(400, "Aucune donnée")
    # A manager saving the sheet is what completes a product created from a sales line.
    fields.append("a_completer=FALSE")
    vals.append(pid)
    exe(db, f"UPDATE produits SET {','.join(fields)} WHERE id=%s", vals)

    # ── Audit trail: keep history of every product modification ─────────────
    try:
        log_change(
            db, user=user or {}, entity_type="PRODUIT", entity_id=pid,
            entity_numero=before.get("code"),
            before={k: before.get(k) for k in changes},
            after=changes,
            action="UPDATE", module="PRODUITS", request=request,
        )
    except Exception as e:
        logger.warning(f"Failed to log product update {pid}: {e}")

    return {"message": "Produit mis à jour"}


@router.delete("/{pid}", dependencies=[Depends(require_manager_or_admin)])
@atomic
def delete_produit(pid: int, force: bool = False, data: DeactivateRequest = None,
                   request: Request = None, user=Depends(get_current_user),
                   db=Depends(get_db)):
    prod = q(db, "SELECT * FROM produits WHERE id=%s FOR UPDATE", (pid,), fetch_one=True)
    if not prod:
        raise HTTPException(404, "Produit introuvable")

    # Without its product a sales line reads as a service: invoiced without delivery, or twice. Never, even forced.
    used = q(db, """
        SELECT d.numero FROM (
            SELECT c.numero, 1 AS o, c.id FROM commande_client_lignes l JOIN commandes_client c ON c.id = l.commande_id
             WHERE l.produit_id = %(p)s AND COALESCE(c.statut,'') <> 'ANNULEE'
            UNION SELECT b.numero, 2, b.id FROM bl_lignes l JOIN bons_livraison b ON b.id = l.bl_id
             WHERE l.produit_id = %(p)s AND COALESCE(b.statut,'') <> 'ANNULE'
            UNION SELECT f.numero, 3, f.id FROM facture_lignes l JOIN factures f ON f.id = l.facture_id
             WHERE l.produit_id = %(p)s AND f.statut <> 'ANNULEE'
            UNION SELECT v.numero, 4, v.id FROM devis_lignes l JOIN devis v ON v.id = l.devis_id
             WHERE l.produit_id = %(p)s AND v.statut IN ('BROUILLON','ENVOYE','ACCEPTE')
        ) d ORDER BY d.o, d.id""", {"p": pid}) or []
    if used:
        noms = ", ".join(u["numero"] for u in used[:5]) + (f" et {len(used) - 5} autre(s)" if len(used) > 5 else "")
        raise HTTPException(409, {"code": "PRODUIT_UTILISE",
                                  "error": f"Ce produit est sur des documents de vente ({noms}) : il ne peut pas être supprimé"})

    of_count = q(db,
        "SELECT COUNT(*) AS n FROM ordres_fabrication WHERE produit_id=%s", (pid,),
        fetch_one=True)
    of_count = int((of_count or {}).get("n", 0))

    if of_count > 0 and not force:
        raise HTTPException(
            409,
            f"Ce produit est lié à {of_count} ordre(s) de fabrication. "
            f"La suppression forcée est possible mais les OFs existants ne seront plus accessibles "
            f"dans la liste. Les factures PDF des OFs terminés avec snapshot restent générables."
        )

    reason_text = data.reason if data else None
    summary = f"PRODUIT supprimé · {prod.get('code')} · {prod.get('nom')}"
    if reason_text:
        summary += f" - {reason_text}"

    # Clear all FK references before deleting the product
    if of_count > 0:
        exe(db, "UPDATE ordres_fabrication SET produit_id = NULL WHERE produit_id = %s", (pid,))
        exe(db, "UPDATE of_invoice_snapshot SET produit_id = NULL WHERE produit_id = %s", (pid,))
    # BOM entries belong to this product — always remove them before deletion
    exe(db, "DELETE FROM bom WHERE produit_id = %s", (pid,))

    exe(db, "DELETE FROM produits WHERE id=%s", (pid,))

    log_activity(
        db,
        action="DELETE",
        entity_type="PRODUIT",
        entity_id=pid,
        entity_numero=prod.get("code"),
        user_id=user.get("id"),
        user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        reason=reason_text,
        changes_summary=summary,
        ip_address=request.client.host if request and request.client else None,
        application_module="produits"
    )

    return {"message": f"Produit {prod.get('code')} supprimé"}


class LigneOuverte(BaseModel):
    type: Literal["DEVIS", "COMMANDE", "BL"]
    ligne_id: int


@router.get("/{pid}/prix/documents", dependencies=[Depends(require_manager_or_admin)])
def documents_prix(pid: int, db=Depends(get_db)):
    """Open sales lines that a new catalogue price can be carried to."""
    from routes.prix_vente import documents_ouverts
    return serialize(documents_ouverts(db, pid))


@router.post("/{pid}/prix/appliquer", dependencies=[Depends(require_manager_or_admin)])
@atomic
def appliquer_prix(pid: int, lignes: List[LigneOuverte], request: Request = None, user=Depends(get_current_user), db=Depends(get_db)):
    """Give the chosen open lines the current catalogue price, all or none."""
    from routes.prix_vente import appliquer_prix_catalogue
    return appliquer_prix_catalogue(db, pid, [l.dict() for l in lignes], user, request.client.host if request and request.client else None)


@router.put("/{pid}/prix", dependencies=[Depends(require_manager_or_admin)])
@atomic
def update_produit_price(pid: int, new_price: float = 0, reason: str = "",
                         request: Request = None, user=Depends(get_current_user),
                         db=Depends(get_db)):
    """
    Update product selling price with ISO 9001 compliant logging.
    
    Tracks:
    - Old → New price
    - User who made the change
    - Reason for change
    - IP address and timestamp
    - Affected documents (invoices and work orders)
    """
    prod = q(db, "SELECT * FROM produits WHERE id=%s", (pid,), fetch_one=True)
    if not prod:
        raise HTTPException(404, "Produit non trouvé")
    
    old_price = float(prod.get("prix_vente_ht") or 0)
    new_price = num(new_price, "Prix de vente", min_value=0)
    variation = f" ({(new_price - old_price) / old_price * 100:+.1f}%)" if old_price > 0 else ""
    
    if old_price == new_price:
        return {"message": "Prix identique — aucune mise à jour"}
    
    # Get user details
    user_nom = f"{user.get('prenom','')} {user.get('nom','')}".strip()
    user_email = user.get('email', '')
    user_role = user.get('role', '')
    ip_address = request.client.host if request and request.client else None
    
    # ─ Update product price ──────────────────────────────────────────────
    exe(db, "UPDATE produits SET prix_vente_ht=%s WHERE id=%s", (new_price, pid))

    
    # ─ Log price change with full traceability ───────────────────────────
    log_price_change(
        db,
        entity_type='PRODUIT',
        entity_id=pid,
        entity_code=prod.get("code"),
        entity_nom=prod.get("nom"),
        price_ancien=old_price,
        price_nouveau=new_price,
        user_id=user.get("id"),
        user_nom=user_nom,
        reason=reason or "Changement tarifaire"
    )
    
    # ─ Log to audit trail ────────────────────────────────────────────────
    log_activity(
        db,
        action='PRICE_UPDATE',
        entity_type='PRODUIT',
        entity_id=pid,
        entity_numero=prod.get("code"),
        user_id=user.get("id"),
        user_nom=user_nom,
        user_email=user_email,
        user_role=user_role,
        ip_address=ip_address,
        old_value={"prix_vente_ht": old_price},
        new_value={"prix_vente_ht": new_price},
        changes_summary=f"Prix change: {old_price} → {new_price} TND{variation}",
        reason=reason or "Changement tarifaire",
        application_module='PRODUITS.PRIX'
    )
    
    return {
        "message": f"Prix mis à jour: {old_price} → {new_price} TND",
        "prix_ancien": old_price,
        "prix_nouveau": new_price,
        "pourcentage_change": ((new_price - old_price) / old_price * 100) if old_price > 0 else 0
    }



@router.get("/{pid}/prix-historique", dependencies=[Depends(require_any_role)])
def get_prix_historique_produit(pid: int, db=Depends(get_db)):
    """Get price change history for a product."""
    prod = q(db, "SELECT * FROM produits WHERE id=%s", (pid,), fetch_one=True)
    if not prod:
        raise HTTPException(404, "Produit non trouvé")
    
    history = serialize(q(db, """
        SELECT ph.*, 
               (u.prenom||' '||u.nom) changed_by_nom
        FROM prix_historique ph
        LEFT JOIN users u ON ph.changed_by = u.id
        WHERE ph.entity_type='PRODUIT' AND ph.entity_id = %s
        ORDER BY ph.date_changement DESC, ph.id DESC
    """, (pid,)))
    
    return history
