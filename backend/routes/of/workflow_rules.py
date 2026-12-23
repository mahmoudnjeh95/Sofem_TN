"""Production automation settings ("Automatismes de production"), in one place.

Each rule here is called from every path that changes a work order (OF) status:
the status update (PUT /api/of/{id}), the completion route and the operation sync
that moves the OF when its operations start or finish. Before this module each path
had its own copy, and most of them ignored the settings.

Settings saved from the settings page are stored as text ('true' / 'false'), so a
value is read with setting_on(), never with a plain truth test: the string 'false'
is truthy.
"""
import logging
from datetime import date, datetime

from database import q, exe, temp_numero, finalize_number, log_activity

logger = logging.getLogger("sofem-of-rules")

# Value used when the setting row does not exist. They keep the behaviour the app had
# before the settings were wired, and match the defaults shown on the settings page.
BOOL_DEFAULTS = {
    "bl_auto_creation": True,
    "stock_deduction_auto": True,
    "stock_negatif_autorise": True,
    "cq_avant_completed": False,
    "cq_auto_creation": False,
    "stock_alerte_auto": True,
}

_TRUE = {"true", "1", "yes", "on", "oui"}


def setting_on(settings: dict, key: str, default: bool = None) -> bool:
    if default is None:
        default = BOOL_DEFAULTS.get(key, False)
    v = (settings or {}).get(key)
    if v is None or (isinstance(v, str) and not v.strip()):
        return default
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        return v != 0
    return str(v).strip().lower() in _TRUE


def load_settings(db) -> dict:
    from routes.settings import get_all_settings
    try:
        return get_all_settings(db) or {}
    except Exception as e:  # a missing settings table must not stop production
        logger.warning(f"settings unavailable, using defaults: {e}")
        return {}


# ── Delivery note (BL) ─────────────────────────────────────────────────────

def _join_addr(*parts):
    return ", ".join(p.strip() for p in parts if p and str(p).strip()) or None


def create_auto_bl(db, of_id, quantite, destinataire=None, adresse=None,
                   notes=None, date_livraison=None, settings=None):
    """Create the OF's draft delivery note when bl_auto_creation is on.

    Addressed to the OF's customer (address and city); without a customer, to the
    company itself (its configured address). Never an address written in the code.
    Never creates a second BL for the same OF. Returns the BL number, or None.
    """
    settings = load_settings(db) if settings is None else settings
    if not setting_on(settings, "bl_auto_creation"):
        return None
    if not of_id or of_id <= 0:
        raise ValueError(f"Invalid OF ID: {of_id}")
    if q(db, "SELECT 1 FROM bons_livraison WHERE of_id=%s LIMIT 1", (of_id,), fetch_one=True):
        return None
    # An OF made for a decimal order quantity (13 made for 12,5 m) delivers what was ordered
    qf = q(db, "SELECT quantite_facturee FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
    if qf and qf.get("quantite_facturee") is not None:
        quantite = qf["quantite_facturee"]
    if not destinataire:
        cl = q(db, """SELECT c.nom, c.adresse, c.ville, cc.numero commande_numero
                      FROM ordres_fabrication o
                      LEFT JOIN clients c ON c.id = o.client_id
                      LEFT JOIN commandes_client cc ON cc.id = o.commande_id
                      WHERE o.id=%s""", (of_id,), fetch_one=True) or {}
        if cl.get("nom"):
            destinataire = cl["nom"]
            adresse = adresse or _join_addr(cl.get("adresse"), cl.get("ville"))
        else:
            destinataire = settings.get("societe_nom") or "SOFEM"
            adresse = adresse or _join_addr(settings.get("societe_adresse"), settings.get("societe_ville"))
        if cl.get("commande_numero"):
            ref = f"Commande client {cl['commande_numero']}"
            notes = f"{ref} — {notes}" if notes else ref
    row = q(db, """
        INSERT INTO bons_livraison (numero, of_id, quantite, date_livraison, destinataire, adresse, notes, statut)
        VALUES (%s,%s,%s,%s,%s,%s,%s,'DRAFT')
        RETURNING id
    """, (temp_numero("BL", db), of_id, quantite, date_livraison, destinataire, adresse, notes), fetch_one=True)
    if not row:
        raise ValueError("Failed to create BL record")
    numero = finalize_number(db, "bons_livraison", "numero", row["id"], "BL", datetime.now().year)
    logger.info(f"Auto-created BL {numero} for OF {of_id}")
    return numero


# ── Stock ──────────────────────────────────────────────────────────────────

def pending_da_block(db, of_id, settings=None):
    """Why production cannot start yet, or None. Only when negative stock is not allowed (then a shortage never
    blocks): the OF waits for its purchase requests. Same answer from the OF and from its first operation."""
    settings = load_settings(db) if settings is None else settings
    if setting_on(settings, "stock_negatif_autorise"):
        return None
    n = q(db, "SELECT COUNT(*) n FROM demandes_achat WHERE of_id = %s AND statut IN ('PENDING', 'ORDERED')",
          (of_id,), fetch_one=True)["n"]
    if not n:
        return None
    return {"message": f"Démarrage bloqué — {n} DA(s) en attente de réception", "pending_das": n, "statut": "APPROVED"}


def deduct_stock_at_start(db, of, user=None, settings=None):
    """Take the OF's materials out of stock when production starts.

    Called when an OF goes IN_PROGRESS (or straight to COMPLETED) by any path.
    Does nothing when stock_deduction_auto is off, and never takes the same
    material out twice for one OF. Run it inside the caller's transaction.
    Returns the list of materials taken out.
    """
    settings = load_settings(db) if settings is None else settings
    if not setting_on(settings, "stock_deduction_auto"):
        return []
    user = user or {}
    of_id, numero = of["id"], of.get("numero")
    bom = q(db, """
        SELECT ob.materiau_id, ob.quantite_planifiee AS quantite_requise,
               m.nom, m.code, m.unite, m.stock_actuel
        FROM of_bom ob JOIN materiaux m ON m.id = ob.materiau_id
        WHERE ob.of_id = %s
        FOR UPDATE OF m
    """, (of_id,)) or []
    done = []
    for b in bom:
        mid = b["materiau_id"]
        try:
            avant = float(b.get("stock_actuel") or 0)
            qte = float(b.get("quantite_requise") or 0)
        except (ValueError, TypeError) as e:
            logger.warning(f"Stock deduction skipped for materiau {mid} in OF {of_id}: {e}")
            continue
        if qte <= 0:
            continue
        if q(db, "SELECT 1 FROM mouvements_stock WHERE of_id=%s AND materiau_id=%s AND type='SORTIE' LIMIT 1",
             (of_id, mid), fetch_one=True):
            continue
        # Without negative stock only what is there leaves; the movement says that quantity, so that
        # cancelling the OF puts back exactly what was taken.
        requis = qte
        if not setting_on(settings, "stock_negatif_autorise"):
            qte = min(requis, max(0.0, avant))
        apres = avant - qte
        motif = f"Sortie stock — OF {numero} démarré" + (f" (requis {requis:g}, stock insuffisant)" if qte < requis else "")
        exe(db, "UPDATE materiaux SET stock_actuel=%s WHERE id=%s", (apres, mid))
        exe(db, """
            INSERT INTO mouvements_stock (materiau_id, of_id, type, quantite, stock_avant, stock_apres, motif)
            VALUES (%s, %s, 'SORTIE', %s, %s, %s, %s)
        """, (mid, of_id, qte, avant, apres, motif))
        done.append({"materiau_nom": b.get("nom") or "Matériau", "quantite": qte,
                     "unite": b.get("unite") or "pcs", "stock_avant": avant, "stock_apres": apres})
    if done:
        summary = "; ".join(f"{m['materiau_nom']} -{m['quantite']}{m['unite']}" for m in done)
        log_activity(db, action="OF_STARTED_STOCK_DEDUCTED", entity_type="OF", entity_id=of_id,
                     entity_numero=numero, user_id=user.get("id"), user_email=user.get("email"),
                     user_role=user.get("role"), new_value={"stock_deducted": done},
                     changes_summary=f"Production démarrée: {len(done)} matériau(x) sorti(s) du stock — {summary}"[:500],
                     reason="OF started - materials removed from stock", application_module="stock_management")
    return done


# ── Quality control ────────────────────────────────────────────────────────

def _next_cq_numero(db):
    year = date.today().year
    last = q(db, """
        SELECT COALESCE(MAX(CAST(SPLIT_PART(cq_numero, '-', 3) AS INTEGER)), 0) AS n
        FROM controles_qualite
        WHERE cq_numero ~ %s
    """, (f"^CQ-{year}-[0-9]+$",), fetch_one=True)
    return f"CQ-{year}-{int((last or {}).get('n') or 0) + 1:04d}"


def create_cq_if_missing(db, of_id, quantite):
    """Create one pending final quality control for the OF. Returns its number, or None if one exists."""
    if q(db, "SELECT 1 FROM controles_qualite WHERE of_id=%s LIMIT 1", (of_id,), fetch_one=True):
        return None
    numero = _next_cq_numero(db)
    exe(db, """
        INSERT INTO controles_qualite (cq_numero, of_id, type_controle, date_control, statut, quantite_controlée)
        VALUES (%s, %s, 'FINAL', %s, 'EN_ATTENTE', %s)
    """, (numero, of_id, date.today(), quantite))
    logger.info(f"Quality control {numero} created for OF {of_id}")
    return numero


def on_completed(db, of, settings=None):
    """After an OF is COMPLETED: create its quality control when cq_auto_creation is on."""
    settings = load_settings(db) if settings is None else settings
    if setting_on(settings, "cq_auto_creation"):
        return create_cq_if_missing(db, of["id"], of.get("quantite"))
    return None


def quality_block(db, of, settings=None):
    """Return why the OF cannot be completed yet, or None.

    With cq_avant_completed on, an OF is completed only once one of its quality
    controls is CONFORME. When cq_auto_creation is also on and the OF has no
    control yet, a pending one is created so the quality team has it to do.
    The caller commits before refusing, so that control is kept.
    """
    settings = load_settings(db) if settings is None else settings
    if not setting_on(settings, "cq_avant_completed"):
        return None
    if q(db, "SELECT 1 FROM controles_qualite WHERE of_id=%s AND statut='CONFORME' LIMIT 1",
         (of["id"],), fetch_one=True):
        return None
    created = None
    if setting_on(settings, "cq_auto_creation"):
        created = create_cq_if_missing(db, of["id"], of.get("quantite"))
    pending = q(db, "SELECT cq_numero, statut FROM controles_qualite WHERE of_id=%s ORDER BY id DESC LIMIT 1",
                (of["id"],), fetch_one=True)
    msg = f"OF {of.get('numero') or of['id']}: un contrôle qualité conforme est exigé avant de terminer l'OF."
    if pending:
        msg += f" Contrôle {pending['cq_numero']} : {pending['statut'] or 'EN_ATTENTE'}."
    else:
        msg += " Créez un contrôle qualité dans Qualité."
    return {"message": msg, "cq_numero": (pending or {}).get("cq_numero"), "cq_cree": created,
            "code": "CQ_REQUIRED"}
