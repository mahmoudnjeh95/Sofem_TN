"""SOFEM MES - Simple list endpoints for calendar view
Provides shortcuts to achats module routes
"""
from fastapi import APIRouter, Depends
from database import get_db, serialize, q
from auth import require_roles_decorator

logger_da = __import__('logging').getLogger("sofem-achats-list")

router = APIRouter(tags=["achats-list"])


# ── DA (Demandes d'Achat) List ────────────────────────────
@router.get("/api/da", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "FINANCE", "QUALITY_MANAGER"]))])
def list_da_shortcut(limit: int = 300, db=Depends(get_db)):
    """List all Demandes d'Achat for calendar view"""
    das = serialize(q(db, f"""
        SELECT da.id, da.numero, da.description, da.statut, 
               da.date_besoin, da.date_demande, da.of_id,
               m.nom materiau_nom,
               o.numero of_numero
        FROM demandes_achat da
        LEFT JOIN materiaux m ON da.materiau_id = m.id
        LEFT JOIN ordres_fabrication o ON da.of_id = o.id
        ORDER BY da.date_besoin DESC
        LIMIT {min(limit, 500)}
    """))
    return das if isinstance(das, list) else [das] if das else []


# ── BC (Bons de Commande) List ─────────────────────────────
@router.get("/api/bc", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER", "FINANCE"]))])
def list_bc_shortcut(limit: int = 300, db=Depends(get_db)):
    """List all Bons de Commande for calendar view"""
    bcs = serialize(q(db, f"""
        SELECT bc.id, bc.numero, bc.statut, 
               bc.date_livraison_prevue, bc.date_commande,
               bc.fournisseur,
               da.id da_id, da.numero da_numero
        FROM bons_commande bc
        LEFT JOIN demandes_achat da ON da.id = bc.da_id
        ORDER BY bc.date_livraison_prevue DESC
        LIMIT {min(limit, 500)}
    """))
    return bcs if isinstance(bcs, list) else [bcs] if bcs else []


# ── BR (Bons de Réception) List ────────────────────────────
@router.get("/api/br", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "FINANCE"]))])
def list_br_shortcut(limit: int = 300, db=Depends(get_db)):
    """List all Bons de Réception for calendar view"""
    brs = serialize(q(db, f"""
        SELECT br.id, br.numero, br.statut, 
               br.date_reception, br.receptionnaire_id,
               bc.id bc_id, bc.numero bc_numero,
               da.id da_id, da.numero da_numero
        FROM bons_reception br
        LEFT JOIN bons_commande bc ON bc.id = br.bc_id
        LEFT JOIN demandes_achat da ON da.id = bc.da_id
        ORDER BY br.date_reception DESC
        LIMIT {min(limit, 500)}
    """))
    return brs if isinstance(brs, list) else [brs] if brs else []
