"""
SOFEM MES — Devis (quotations) → Commandes Client (sales orders)

Completes the order-to-cash front end that was missing: a customer quotation
with line items and totals, which can be accepted and converted into a sales
order. Totals use the same fiscal math as invoices (HT, FODEC, TVA, timbre).

Two routers are exported:
  • router      → /api/devis             (quotations)
  • router_cmd  → /api/commandes-client  (sales orders)
"""
import logging
from datetime import datetime, timedelta, date

from fastapi import APIRouter, Depends, HTTPException, Request
from database import get_db, q, exe, serialize, temp_numero, log_activity
from auth import require_roles_decorator, get_current_user
from routes.settings import get_all_settings

logger = logging.getLogger("sofem-devis")
router = APIRouter(prefix="/api/devis", tags=["devis"])
router_cmd = APIRouter(prefix="/api/commandes-client", tags=["commandes-client"])

SALES_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
DEVIS_STATUTS = {"BROUILLON", "ENVOYE", "ACCEPTE", "REFUSE", "EXPIRE", "CONVERTI"}
CMD_STATUTS = {"CONFIRMEE", "EN_PRODUCTION", "LIVREE", "FACTUREE", "ANNULEE"}


def _serialize_list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    if isinstance(rows, dict):
        return [rows]
    return rows if isinstance(rows, list) else []


def _rates(cfg):
    def _num(v, d):
        try:
            return float(v)
        except Exception:
            return d
    tva = _num(cfg.get("tva_rate", cfg.get("tva_pourcentage", 19)), 19.0)
    fodec = _num(cfg.get("fodec_rate", 1), 1.0)
    timbre = _num(cfg.get("timbre_montant", 1.0), 1.0)
    return tva, fodec, timbre


def _compute_totals(ht, cfg):
    """Same math as the invoice generator: TVA on (HT + FODEC), plus timbre."""
    tva_rate, fodec_rate, timbre = _rates(cfg)
    ht = round(float(ht or 0), 3)
    fodec = round(ht * (fodec_rate / 100), 3)
    tva = round((ht + fodec) * (tva_rate / 100), 3)
    ttc = round(ht + fodec + tva + timbre, 3)
    return {
        "montant_ht": ht, "montant_fodec": fodec, "taux_tva": tva_rate,
        "montant_tva": tva, "timbre": timbre, "montant_ttc": ttc,
    }


def _clean_lignes(raw):
    """Normalise incoming line items and compute each line's HT."""
    out = []
    total_ht = 0.0
    for l in (raw or []):
        designation = (l.get("designation") or "").strip()
        if not designation:
            continue
        try:
            qte = float(l.get("quantite") or 0)
        except Exception:
            qte = 0.0
        try:
            pu = float(l.get("prix_unitaire_ht") or 0)
        except Exception:
            pu = 0.0
        montant = round(qte * pu, 3)
        total_ht += montant
        out.append({
            "produit_id": l.get("produit_id") or None,
            "designation": designation,
            "quantite": qte,
            "prix_unitaire_ht": pu,
            "montant_ht": montant,
        })
    return out, round(total_ht, 3)


def _user_fields(user):
    return (
        user.get("id"),
        f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        user.get("role"),
    )


# ════════════════════════════════════════════════════════════════
#  DEVIS (quotations)
# ════════════════════════════════════════════════════════════════

@router.get("", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def list_devis(statut: str = None, client_id: int = None, search: str = None, db=Depends(get_db)):
    query = """
        SELECT d.*, COALESCE(c.nom, d.client_nom, 'Inconnu') AS client_name
        FROM devis d LEFT JOIN clients c ON c.id = d.client_id
        WHERE 1=1
    """
    params = []
    if statut:
        query += " AND d.statut=%s"; params.append(statut)
    if client_id:
        query += " AND d.client_id=%s"; params.append(client_id)
    if search:
        query += " AND (d.numero ILIKE %s OR COALESCE(c.nom,d.client_nom) ILIKE %s)"
        params.extend([f"%{search}%", f"%{search}%"])
    query += " ORDER BY d.date_devis DESC, d.id DESC"
    return _serialize_list(q(db, query, params))


@router.get("/{devis_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def get_devis(devis_id: int, db=Depends(get_db)):
    d = q(db, """
        SELECT d.*, COALESCE(c.nom, d.client_nom, 'Inconnu') AS client_name
        FROM devis d LEFT JOIN clients c ON c.id = d.client_id WHERE d.id=%s
    """, (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    d = serialize(d)
    d["lignes"] = _serialize_list(q(db, "SELECT * FROM devis_lignes WHERE devis_id=%s ORDER BY id", (devis_id,)))
    return d


@router.post("", dependencies=[Depends(require_roles_decorator(SALES_ROLES))], status_code=201)
def create_devis(data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    lignes, total_ht = _clean_lignes(data.get("lignes"))
    if not lignes:
        raise HTTPException(400, "Au moins une ligne est requise")
    cfg = get_all_settings(db)
    t = _compute_totals(total_ht, cfg)

    client_id = data.get("client_id") or None
    client_nom = data.get("client_nom")
    if client_id and not client_nom:
        c = q(db, "SELECT nom FROM clients WHERE id=%s", (client_id,), fetch_one=True)
        client_nom = c.get("nom") if c else None

    date_devis = data.get("date_devis") or date.today().isoformat()
    if data.get("date_validite"):
        date_validite = data["date_validite"]
    else:
        try:
            base = datetime.fromisoformat(str(date_devis)).date()
        except Exception:
            base = date.today()
        date_validite = (base + timedelta(days=30)).isoformat()

    numero = temp_numero("DEV", db)
    head = q(db, """
        INSERT INTO devis (numero, client_id, client_nom, date_devis, date_validite,
            montant_ht, montant_fodec, taux_tva, montant_tva, timbre, montant_ttc,
            statut, notes, created_by)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'BROUILLON',%s,%s) RETURNING *
    """, (numero, client_id, client_nom, date_devis, date_validite,
          t["montant_ht"], t["montant_fodec"], t["taux_tva"], t["montant_tva"],
          t["timbre"], t["montant_ttc"], data.get("notes", ""), user.get("id")),
        fetch_one=True)
    devis_id = head["id"]
    for l in lignes:
        exe(db, """INSERT INTO devis_lignes (devis_id, produit_id, designation, quantite, prix_unitaire_ht, montant_ht)
                   VALUES (%s,%s,%s,%s,%s,%s)""",
            (devis_id, l["produit_id"], l["designation"], l["quantite"], l["prix_unitaire_ht"], l["montant_ht"]))

    uid, unom, urole = _user_fields(user)
    log_activity(db, action="DEVIS_CREATE", entity_type="DEVIS", entity_id=devis_id,
                 entity_numero=numero, user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Devis {numero} créé — {t['montant_ttc']:.3f} TND TTC")
    return serialize(head)


@router.put("/{devis_id}/statut", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def update_devis_statut(devis_id: int, data: dict, request: Request,
                        user=Depends(get_current_user), db=Depends(get_db)):
    statut = (data.get("statut") or "").upper()
    if statut not in DEVIS_STATUTS:
        raise HTTPException(400, f"Statut invalide: {', '.join(sorted(DEVIS_STATUTS))}")
    d = q(db, "SELECT numero, statut FROM devis WHERE id=%s", (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    exe(db, "UPDATE devis SET statut=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s", (statut, devis_id))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="DEVIS_STATUT", entity_type="DEVIS", entity_id=devis_id,
                 entity_numero=d["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Statut: {d['statut']} → {statut}")
    return {"ok": True, "statut": statut}


@router.delete("/{devis_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def delete_devis(devis_id: int, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    d = q(db, "SELECT numero FROM devis WHERE id=%s", (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    exe(db, "DELETE FROM devis WHERE id=%s", (devis_id,))  # lignes cascade
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="DEVIS_DELETE", entity_type="DEVIS", entity_id=devis_id,
                 entity_numero=d["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Devis {d['numero']} supprimé")
    return {"ok": True}


@router.post("/{devis_id}/convert", dependencies=[Depends(require_roles_decorator(SALES_ROLES))], status_code=201)
def convert_devis(devis_id: int, request: Request, data: dict = None,
                  user=Depends(get_current_user), db=Depends(get_db)):
    """Convert an accepted quotation into a sales order, copying its lines."""
    data = data or {}
    d = q(db, "SELECT * FROM devis WHERE id=%s", (devis_id,), fetch_one=True)
    if not d:
        raise HTTPException(404, "Devis introuvable")
    if d["statut"] == "CONVERTI":
        raise HTTPException(400, "Ce devis a déjà été converti en commande")
    lignes = q(db, "SELECT * FROM devis_lignes WHERE devis_id=%s ORDER BY id", (devis_id,)) or []

    numero = temp_numero("CMD", db)
    head = q(db, """
        INSERT INTO commandes_client (numero, devis_id, client_id, client_nom, date_commande,
            date_livraison_prevue, montant_ht, montant_fodec, taux_tva, montant_tva, timbre,
            montant_ttc, statut, notes, created_by)
        VALUES (%s,%s,%s,%s,CURRENT_DATE,%s,%s,%s,%s,%s,%s,%s,'CONFIRMEE',%s,%s) RETURNING *
    """, (numero, devis_id, d.get("client_id"), d.get("client_nom"),
          data.get("date_livraison_prevue"), d["montant_ht"], d["montant_fodec"],
          d["taux_tva"], d["montant_tva"], d["timbre"], d["montant_ttc"],
          data.get("notes", d.get("notes", "")), user.get("id")), fetch_one=True)
    cmd_id = head["id"]
    for l in lignes:
        exe(db, """INSERT INTO commande_client_lignes (commande_id, produit_id, designation, quantite, prix_unitaire_ht, montant_ht)
                   VALUES (%s,%s,%s,%s,%s,%s)""",
            (cmd_id, l.get("produit_id"), l["designation"], l["quantite"], l["prix_unitaire_ht"], l["montant_ht"]))

    exe(db, "UPDATE devis SET statut='CONVERTI', updated_at=CURRENT_TIMESTAMP WHERE id=%s", (devis_id,))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="DEVIS_CONVERT", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=numero, user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Commande {numero} créée depuis devis {d['numero']}")
    return serialize(head)


# ════════════════════════════════════════════════════════════════
#  COMMANDES CLIENT (sales orders)
# ════════════════════════════════════════════════════════════════

@router_cmd.get("", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def list_commandes(statut: str = None, client_id: int = None, search: str = None, db=Depends(get_db)):
    query = """
        SELECT cc.*, COALESCE(c.nom, cc.client_nom, 'Inconnu') AS client_name, dv.numero AS devis_numero
        FROM commandes_client cc
        LEFT JOIN clients c ON c.id = cc.client_id
        LEFT JOIN devis dv ON dv.id = cc.devis_id
        WHERE 1=1
    """
    params = []
    if statut:
        query += " AND cc.statut=%s"; params.append(statut)
    if client_id:
        query += " AND cc.client_id=%s"; params.append(client_id)
    if search:
        query += " AND (cc.numero ILIKE %s OR COALESCE(c.nom,cc.client_nom) ILIKE %s)"
        params.extend([f"%{search}%", f"%{search}%"])
    query += " ORDER BY cc.date_commande DESC, cc.id DESC"
    return _serialize_list(q(db, query, params))


@router_cmd.get("/{cmd_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def get_commande(cmd_id: int, db=Depends(get_db)):
    cc = q(db, """
        SELECT cc.*, COALESCE(c.nom, cc.client_nom, 'Inconnu') AS client_name, dv.numero AS devis_numero
        FROM commandes_client cc
        LEFT JOIN clients c ON c.id = cc.client_id
        LEFT JOIN devis dv ON dv.id = cc.devis_id
        WHERE cc.id=%s
    """, (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    cc = serialize(cc)
    cc["lignes"] = _serialize_list(q(db, "SELECT * FROM commande_client_lignes WHERE commande_id=%s ORDER BY id", (cmd_id,)))
    return cc


@router_cmd.post("", dependencies=[Depends(require_roles_decorator(SALES_ROLES))], status_code=201)
def create_commande(data: dict, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    lignes, total_ht = _clean_lignes(data.get("lignes"))
    if not lignes:
        raise HTTPException(400, "Au moins une ligne est requise")
    cfg = get_all_settings(db)
    t = _compute_totals(total_ht, cfg)
    client_id = data.get("client_id") or None
    client_nom = data.get("client_nom")
    if client_id and not client_nom:
        c = q(db, "SELECT nom FROM clients WHERE id=%s", (client_id,), fetch_one=True)
        client_nom = c.get("nom") if c else None

    numero = temp_numero("CMD", db)
    head = q(db, """
        INSERT INTO commandes_client (numero, devis_id, client_id, client_nom, date_commande,
            date_livraison_prevue, montant_ht, montant_fodec, taux_tva, montant_tva, timbre,
            montant_ttc, statut, notes, created_by)
        VALUES (%s,NULL,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'CONFIRMEE',%s,%s) RETURNING *
    """, (numero, client_id, client_nom, data.get("date_commande") or date.today().isoformat(),
          data.get("date_livraison_prevue"), t["montant_ht"], t["montant_fodec"], t["taux_tva"],
          t["montant_tva"], t["timbre"], t["montant_ttc"], data.get("notes", ""), user.get("id")),
        fetch_one=True)
    cmd_id = head["id"]
    for l in lignes:
        exe(db, """INSERT INTO commande_client_lignes (commande_id, produit_id, designation, quantite, prix_unitaire_ht, montant_ht)
                   VALUES (%s,%s,%s,%s,%s,%s)""",
            (cmd_id, l["produit_id"], l["designation"], l["quantite"], l["prix_unitaire_ht"], l["montant_ht"]))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="COMMANDE_CREATE", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=numero, user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Commande {numero} créée — {t['montant_ttc']:.3f} TND TTC")
    return serialize(head)


@router_cmd.put("/{cmd_id}/statut", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def update_commande_statut(cmd_id: int, data: dict, request: Request,
                           user=Depends(get_current_user), db=Depends(get_db)):
    statut = (data.get("statut") or "").upper()
    if statut not in CMD_STATUTS:
        raise HTTPException(400, f"Statut invalide: {', '.join(sorted(CMD_STATUTS))}")
    cc = q(db, "SELECT numero, statut FROM commandes_client WHERE id=%s", (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    exe(db, "UPDATE commandes_client SET statut=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s", (statut, cmd_id))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="COMMANDE_STATUT", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=cc["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Statut: {cc['statut']} → {statut}")
    return {"ok": True, "statut": statut}


@router_cmd.delete("/{cmd_id}", dependencies=[Depends(require_roles_decorator(SALES_ROLES))])
def delete_commande(cmd_id: int, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    cc = q(db, "SELECT numero FROM commandes_client WHERE id=%s", (cmd_id,), fetch_one=True)
    if not cc:
        raise HTTPException(404, "Commande introuvable")
    exe(db, "DELETE FROM commandes_client WHERE id=%s", (cmd_id,))
    uid, unom, urole = _user_fields(user)
    log_activity(db, action="COMMANDE_DELETE", entity_type="COMMANDE_CLIENT", entity_id=cmd_id,
                 entity_numero=cc["numero"], user_id=uid, user_nom=unom, user_role=urole,
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Commande {cc['numero']} supprimée")
    return {"ok": True}
