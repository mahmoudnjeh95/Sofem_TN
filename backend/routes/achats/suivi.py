"""Where a purchase stands: request (DA) → order (BC) → receipts (BR).

One place decides whether goods are in stock, what is still expected, and the statuses that follow,
so that approving, receiving and cancelling always agree.

Lock order, everywhere: DA, then BC, then BR, then materials (by id).
"""
from datetime import datetime

from database import exe, finalize_number, q, temp_numero

ANNULES = ("ANNULE", "CANCELLED", "ARCHIVED")
_RECUS = ("COMPLET", "PARTIEL", "RECU", "RECU_PARTIEL", "FACTURE")

# SQL on an alias `br` of bons_reception
BR_ACTIF = f"COALESCE(br.statut,'') NOT IN {ANNULES}"
BR_EN_STOCK = f"({BR_ACTIF} AND (COALESCE(br.posted_to_stock, FALSE) OR br.statut IN {_RECUS}))"
BR_EN_ATTENTE = f"({BR_ACTIF} AND NOT (COALESCE(br.posted_to_stock, FALSE) OR COALESCE(br.statut,'') IN {_RECUS}))"

# Still expected from suppliers for the material `m`: the whole line of an order not received yet; for a partly
# received order, only what a pending receipt still waits for (a closed remainder is no longer coming).
SQL_INCOMING = f"""
           COALESCE((SELECT SUM(bl.quantite) FROM bc_lignes bl
                     JOIN bons_commande bc ON bc.id = bl.bc_id
                     WHERE bl.materiau_id = m.id AND bc.statut IN ('DRAFT', 'ENVOYE')), 0)
         + COALESCE((SELECT SUM(brl.quantite_commandee) FROM br_lignes brl
                     JOIN bons_reception br ON br.id = brl.br_id
                     JOIN bc_lignes bl ON bl.id = brl.bc_ligne_id
                     JOIN bons_commande bc ON bc.id = bl.bc_id
                     WHERE bl.materiau_id = m.id AND bc.statut = 'RECU_PARTIEL' AND {BR_EN_ATTENTE}), 0)"""


def est_en_stock(br: dict) -> bool:
    """The goods of this receipt entered stock (and it was not cancelled since)."""
    statut = br.get("statut")
    return statut not in ANNULES and (bool(br.get("posted_to_stock")) or statut in _RECUS)


def lock_bc(db, bc_id):
    """Lock an order with its requests and receipts. Returns the order, freshly read, or None."""
    q(db, """SELECT id FROM demandes_achat
             WHERE id = (SELECT da_id FROM bons_commande WHERE id=%s)
                OR id IN (SELECT da_id FROM bc_lignes WHERE bc_id=%s)
             ORDER BY id FOR UPDATE""", (bc_id, bc_id))
    bc = q(db, "SELECT * FROM bons_commande WHERE id=%s FOR UPDATE", (bc_id,), fetch_one=True)
    q(db, "SELECT id FROM bons_reception WHERE bc_id=%s ORDER BY id FOR UPDATE", (bc_id,))
    return bc


def lock_materials(db, ids):
    ids = sorted({i for i in ids if i})
    if ids:
        q(db, "SELECT id FROM materiaux WHERE id = ANY(%s) ORDER BY id FOR UPDATE", (ids,))


def bcs_actifs(db, da_id):
    """Orders not cancelled that answer this request. `partage`: they also hold lines of other needs."""
    return q(db, f"""
        SELECT bc.id, bc.numero AS bc_numero, bc.statut, bc.fournisseur,
               EXISTS (SELECT 1 FROM bc_lignes l WHERE l.bc_id = bc.id
                       AND COALESCE(l.da_id, bc.da_id) IS DISTINCT FROM %s) AS partage
        FROM bons_commande bc
        WHERE COALESCE(bc.statut,'') NOT IN {ANNULES}
          AND (bc.da_id = %s OR EXISTS (SELECT 1 FROM bc_lignes l WHERE l.bc_id = bc.id AND l.da_id = %s))
        ORDER BY bc.id
    """, (da_id, da_id, da_id)) or []


def das_du_bc(db, bc_id):
    return [r["id"] for r in q(db, """
        SELECT id FROM demandes_achat
        WHERE id = (SELECT da_id FROM bons_commande WHERE id=%s) OR id IN (SELECT da_id FROM bc_lignes WHERE bc_id=%s)
        ORDER BY id""", (bc_id, bc_id)) or []]


def set_da_statut(db, da_id, statut):
    """Follow the order. A cancelled or rejected request stays so."""
    exe(db, """UPDATE demandes_achat SET statut=%s
               WHERE id=%s AND COALESCE(statut,'') NOT IN ('CANCELLED','ANNULE','REJECTED') AND statut IS DISTINCT FROM %s""",
        (statut, da_id, statut))


def create_pending_br(db, bc_id, notes, lignes):
    """One pending receipt for [(bc_ligne_id, quantity, price)]. Returns (id, numero)."""
    row = q(db, """INSERT INTO bons_reception (numero, bc_id, date_reception, statut, notes)
                   VALUES (%s, %s, NULL, 'EN_ATTENTE', %s) RETURNING id""",
            (temp_numero("BR", db), bc_id, notes), fetch_one=True)
    numero = finalize_number(db, "bons_reception", "numero", row["id"], "BR", datetime.now().year)
    for bc_ligne_id, qte, prix in lignes:
        exe(db, """INSERT INTO br_lignes (br_id, bc_ligne_id, quantite_commandee, quantite_recue, prix_unitaire, prix_unitaire_snapshot)
                   VALUES (%s,%s,%s,0,%s,%s)""", (row["id"], bc_ligne_id, qte, prix, prix))
    return row["id"], numero


def sync_bc(db, bc_id):
    """Set the statuses of an order and of its requests from its receipts. Returns the order's status.

    received + still pending → RECU_PARTIEL;  received, nothing pending → RECU (closed);
    nothing received, a receipt pending → as it was;  no receipt left → DRAFT: sending it creates one again.
    A request is RECEIVED once its own lines wait for nothing more; a request whose order was closed without
    delivering it is open again (PENDING)."""
    bc = q(db, "SELECT statut FROM bons_commande WHERE id=%s", (bc_id,), fetch_one=True) or {}
    statut = bc.get("statut")
    if statut in ANNULES:
        return statut
    n = q(db, f"""SELECT COUNT(*) FILTER (WHERE {BR_EN_STOCK}) AS recus, COUNT(*) FILTER (WHERE {BR_EN_ATTENTE}) AS attente
                  FROM bons_reception br WHERE br.bc_id=%s""", (bc_id,), fetch_one=True)
    if n["recus"]:
        new = "RECU_PARTIEL" if n["attente"] else "RECU"
    elif n["attente"]:
        new = "ENVOYE" if statut in ("RECU", "RECU_PARTIEL") else statut
    else:
        new = "DRAFT"
    if new != statut:
        exe(db, "UPDATE bons_commande SET statut=%s WHERE id=%s", (new, bc_id))
    for da_id in das_du_bc(db, bc_id):
        r = q(db, f"""
            SELECT COALESCE(SUM(brl.quantite_recue) FILTER (WHERE {BR_EN_STOCK}), 0) AS recu,
                   COUNT(*) FILTER (WHERE {BR_EN_ATTENTE}) AS attente
            FROM br_lignes brl
            JOIN bons_reception br ON br.id = brl.br_id
            JOIN bc_lignes l ON l.id = brl.bc_ligne_id
            JOIN bons_commande bc ON bc.id = l.bc_id
            WHERE bc.id=%s AND COALESCE(l.da_id, bc.da_id) = %s
        """, (bc_id, da_id), fetch_one=True)
        if r["attente"]:
            da_statut = "ORDERED"
        elif float(r["recu"]) > 0:
            da_statut = "RECEIVED"
        else:
            da_statut = "PENDING" if new == "RECU" else "ORDERED"
        set_da_statut(db, da_id, da_statut)
    return new
