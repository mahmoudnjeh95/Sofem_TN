"""
SOFEM v9 — OF Completed Snapshot Creation & Management
Handles immutable snapshots for completed OFs (fiches & factures)
SMARTMOVE · Mahmoud Njeh
"""

from datetime import datetime
from typing import Dict, List, Optional, Any
from decimal import Decimal
import json
import logging

logger = logging.getLogger("sofem-of-completed")


def get_tva_rate(db) -> Decimal:
    """Get TVA percentage from settings or use default 19%."""
    try:
        from database import q
        # Same key order as company_rates(): 'tva_rate' (Paramètres), then the legacy key
        setting = q(db, """SELECT valeur FROM settings WHERE cle IN ('tva_rate','tva_pourcentage')
                           AND COALESCE(valeur,'') <> '' ORDER BY (cle='tva_rate') DESC LIMIT 1""",
                    fetch_one=True)
        if setting:
            return Decimal(str(setting.get('valeur') or 19))
    except Exception as e:
        logger.warning(f"Error fetching TVA setting: {e}")
    return Decimal('19')


def create_of_completed_snapshot(db, of_id: int, created_by: int = None) -> bool:
    """
    Create an immutable snapshot when OF transitions to COMPLETED.
    
    Captures:
    - Client info (frozen)
    - Product & pricing (frozen)
    - Materials consumed (with actual prices)
    - Operations performed (with actual durations & costs)
    - Total costs & margins (frozen)
    
    Args:
        db: Database connection
        of_id: OF ID to snapshot
        created_by: User ID creating snapshot
    
    Returns:
        bool: True if successful, False if snapshot already exists
    
    Raises:
        ValueError: If OF not found or not COMPLETED
    """
    from database import q, exe, begin, commit, rollback
    
    # Get TVA rate from settings at the start
    tva_rate_decimal = get_tva_rate(db)
    tva_rate_int = int(float(tva_rate_decimal))
    
    try:
        begin(db)
        
        # 1. Check if snapshot already exists in of_invoice_snapshot
        existing = q(db, 
            "SELECT id FROM of_invoice_snapshot WHERE of_id=%s", 
            (of_id,), one=True
        )
        if existing:
            logger.warning(f"Snapshot already exists for OF {of_id}")
            rollback(db)
            return False
        
        # 2. Fetch complete OF data
        of = q(db, """
            SELECT 
                o.id, o.numero, o.statut, o.quantite quantite_commandee,
                o.quantite_realisee, o.quantite_rebutee,
                o.client_id, o.produit_id,
                
                -- Client data
                c.nom client_nom, c.matricule_fiscal client_mf,
                c.adresse client_adresse, c.ville client_ville,
                c.telephone client_tel,
                
                -- Product data
                p.nom produit_nom, p.code produit_code,
                
                -- Pricing - GET FROM OF TABLE, NOT CURRENT PRODUCT
                o.montant_vente_ht, o.tva_pourcentage,
                o.tva_montant, o.montant_vente_ttc,
                -- Calculate unit price from stored total (not current product price)
                CASE 
                    WHEN COALESCE(o.quantite, 0) > 0 
                    THEN o.montant_vente_ht / o.quantite 
                    ELSE COALESCE(o.produit_prix_snapshot, p.prix_vente_ht, 0) 
                END AS prix_unitaire_vente_ht
            FROM ordres_fabrication o
            LEFT JOIN clients c ON c.id = o.client_id
            LEFT JOIN produits p ON p.id = o.produit_id
            WHERE o.id = %s
        """, (of_id,), fetch_one=True)
        
        if not of:
            raise ValueError(f"OF {of_id} not found")
        
        if of['statut'] not in ('COMPLETED', 'IN_PROGRESS'):
            logger.warning(f"OF {of_id} status is {of['statut']}, snapshot may not reflect final state")
        
        # 3. Calculate material costs (actual consumed from of_completed_materials, or estimate from BOM)
        materials = q(db, """
            SELECT 
                ob.materiau_id,
                m.nom materiau_nom, m.code materiau_code, m.unite,
                ob.quantite_requise,
                COALESCE(ms.quantite_consommee, 0) quantite_consommee,
                COALESCE(ms.quantite_dechets, 0) quantite_dechets,
                COALESCE(ms.prix_unitaire_achat_ht, m.prix_achat_moyen) prix_unitaire_ht,
                COALESCE(ms.tva_pourcentage, %s) tva_pourcentage
            FROM of_bom ob
            LEFT JOIN materiaux m ON m.id = ob.materiau_id
            LEFT JOIN mouvements_stock ms ON ms.of_id = %s AND ms.materiau_id = ob.materiau_id
            WHERE ob.of_id = %s
        """, (tva_rate_int, of_id, of_id))
        
        # Normalize materials to always be a list of dicts
        if materials is None:
            materials = []
        elif isinstance(materials, dict):
            materials = [materials]
        elif not isinstance(materials, list):
            materials = []
        
        cost_materiau_total_ht = Decimal(0)
        cost_materiau_tva = Decimal(0)
        
        for mat in materials:
            if not isinstance(mat, dict):
                continue
            qty_consumed = Decimal(str(mat.get('quantite_consommee', 0)))
            prix_ht = Decimal(str(mat.get('prix_unitaire_ht', 0)))
            tva_pct = Decimal(str(mat.get('tva_pourcentage', tva_rate_int)))
            
            mat_cost_ht = qty_consumed * prix_ht
            mat_tva = mat_cost_ht * tva_pct / 100
            
            cost_materiau_total_ht += mat_cost_ht
            cost_materiau_tva += mat_tva
        
        cost_materiau_ttc = cost_materiau_total_ht + cost_materiau_tva
        
        # 4. Calculate labor costs (from of_operations)
        operations = q(db, """
            SELECT 
                op.machine_id,
                m.taux_horaire_atelier,
                op.duree_reelle,
                op.statut
            FROM of_operations op
            LEFT JOIN machines m ON m.id = op.machine_id
            WHERE op.of_id = %s
        """, (of_id,))
        
        cost_main_oeuvre_total = Decimal(0)
        cost_operations = Decimal(0)
        
        for op in operations:
            if op['statut'] not in ('COMPLETED', 'IN_PROGRESS'):
                continue
            
            duree = Decimal(str(op.get('duree_reelle', 0)))
            taux = Decimal(str(op.get('taux_horaire_atelier', 0)))
            op_cost = duree * taux
            
            cost_operations += op_cost
            cost_main_oeuvre_total += op_cost
        
        # 5. Calculate totals & margin
        montant_vente_ht = Decimal(str(of.get('montant_vente_ht', 0)))
        cost_production_total = cost_materiau_total_ht + cost_main_oeuvre_total
        marge_brute_montant = montant_vente_ht - cost_production_total
        
        marge_pourcentage = Decimal(0)
        if montant_vente_ht > 0:
            marge_pourcentage = (marge_brute_montant / montant_vente_ht) * 100
        
        # 6. Insert of_completed record
        ofc_id = q(db, """
            INSERT INTO of_completed (
                of_id, of_numero,
                client_id, client_nom, client_matricule_fiscal,
                client_adresse, client_ville, client_telephone,
                produit_id, produit_nom, produit_code,
                quantite_commandee, quantite_realisee, quantite_rebutee,
                prix_unitaire_vente_ht, montant_vente_ht,
                tva_pourcentage, tva_montant, montant_vente_ttc,
                cost_materiau_total_ht, cost_materiau_tva, cost_materiau_ttc,
                cost_main_oeuvre_total, cost_operations,
                cost_production_total,
                marge_brute_montant, marge_brute_pourcentage,
                created_by, completed_at, snapshot_data_json
            ) VALUES (
                %s, %s,
                %s, %s, %s,
                %s, %s, %s,
                %s, %s, %s,
                %s, %s, %s,
                %s, %s,
                %s, %s, %s,
                %s, %s, %s,
                %s, %s,
                %s,
                %s, %s,
                %s, NOW(), %s
            ) RETURNING id
        """, (
            of_id, of.get('numero'),
            of.get('client_id'), of.get('client_nom'), of.get('client_mf'),
            of.get('client_adresse'), of.get('client_ville'), of.get('client_tel'),
            of.get('produit_id'), of.get('produit_nom'), of.get('produit_code'),
            of.get('quantite_commandee'), of.get('quantite_realisee'), of.get('quantite_rebutee', 0),
            str(of.get('prix_unitaire_vente_ht', 0)), str(montant_vente_ht),
            of.get('tva_pourcentage', 19), str(of.get('tva_montant', 0)), str(of.get('montant_vente_ttc', 0)),
            str(cost_materiau_total_ht), str(cost_materiau_tva), str(cost_materiau_ttc),
            str(cost_main_oeuvre_total), str(cost_operations),
            str(cost_production_total),
            str(marge_brute_montant), str(marge_pourcentage),
            created_by, json.dumps({"version": "v9"}, default=str)
        ), fetch_one=True)["id"]   # exe() returns the row count, not the new id
        
        # 7. Insert material details into of_completed_materials
        for mat in materials:
            qty_consumed = Decimal(str(mat.get('quantite_consommee', 0)))
            if qty_consumed == 0:
                continue
            
            prix_ht = Decimal(str(mat.get('prix_unitaire_ht', 0)))
            tva_pct = Decimal(str(mat.get('tva_pourcentage', tva_rate_int)))
            
            mat_cost_ht = qty_consumed * prix_ht
            mat_tva = mat_cost_ht * tva_pct / 100
            
            yield_pct = Decimal(100)
            try:
                quantite_requise = float(mat.get('quantite_requise') or 0)
                if quantite_requise > 0:
                    yield_pct = (qty_consumed / Decimal(str(quantite_requise))) * 100
            except (ValueError, TypeError):
                pass  # Keep default 100%
            
            exe(db, """
                INSERT INTO of_completed_materials (
                    of_completed_id, of_id, materiau_id,
                    materiau_nom, materiau_code, unite,
                    quantite_requise_bom, quantite_consommée,
                    prix_unitaire_achat_ht, montant_achat_ht,
                    tva_pourcentage, tva_montant, montant_achat_ttc,
                    quantite_dechets, taux_rendement,
                    date_consommation, created_by
                ) VALUES (
                    %s, %s, %s,
                    %s, %s, %s,
                    %s, %s,
                    %s, %s,
                    %s, %s, %s,
                    %s, %s,
                    NOW(), %s
                )
            """, (
                ofc_id, of_id, mat['materiau_id'],
                mat['materiau_nom'], mat['materiau_code'], mat['unite'],
                str(mat.get('quantite_requise', 0)), str(qty_consumed),
                str(prix_ht), str(mat_cost_ht),
                str(tva_pct), str(mat_tva), str(mat_cost_ht + mat_tva),
                str(mat.get('quantite_dechets', 0)), str(yield_pct),
                created_by
            ))
        
        # 8. Insert operation details into of_completed_operations
        for op in operations:
            if op['statut'] not in ('COMPLETED', 'IN_PROGRESS'):
                continue
            
            duree = Decimal(str(op.get('duree_reelle', 0)))
            taux = Decimal(str(op.get('taux_horaire_atelier', 0)))
            op_cost = duree * taux
            
            exe(db, """
                INSERT INTO of_completed_operations (
                    of_completed_id, of_id, operation_id,
                    machine_id, machine_nom,
                    duree_reelle_heures, taux_horaire_operation,
                    cout_operation_total, created_by
                ) VALUES (
                    %s, %s, %s,
                    %s, %s,
                    %s, %s,
                    %s, %s
                )
            """, (
                ofc_id, of_id, op.get('id'),
                op.get('machine_id'), op.get('machine_nom'),
                str(duree), str(taux),
                str(op_cost), created_by
            ))
        
        commit(db)
        logger.info(f"✅ Snapshot created for OF {of_id} (snapshot_id={ofc_id})")
        return True
        
    except Exception as e:
        rollback(db)
        logger.error(f"❌ Failed to create snapshot for OF {of_id}: {e}")
        raise


def get_of_completed(db, of_id: int) -> Optional[Dict[str, Any]]:
    """Retrieve immutable snapshot data for an OF from of_invoice_snapshot table"""
    from database import q
    
    # Get the main snapshot data
    snapshot = q(db, """
        SELECT * FROM of_invoice_snapshot WHERE of_id=%s
    """, (of_id,), fetch_one=True)
    if not snapshot:
        return None
    
    # Get materials & operations from of_completed tables (if they exist)
    snapshot['materials'] = q(db, 
        "SELECT * FROM of_completed_materials WHERE of_id=%s",
        (of_id,)
    ) or []
    snapshot['operations'] = q(db,
        "SELECT * FROM of_completed_operations WHERE of_id=%s",
        (of_id,)
    ) or []
    
    return snapshot


def get_facture_data_from_snapshot(db, of_id: int) -> Optional[Dict[str, Any]]:
    """
    Get all data needed to print a sales facture from immutable of_invoice_snapshot
    (instead of recalculating from current product prices)
    """
    from database import q
    
    # Get frozen snapshot data from of_invoice_snapshot
    snapshot = q(db, """
        SELECT os.*, o.numero as of_numero, 
               c.nom as client_nom, c.adresse as client_adresse, c.ville as client_ville, c.telephone as client_tel,
               os.created_by as created_by_user,
               u.prenom, u.nom as user_nom
        FROM of_invoice_snapshot os
        JOIN ordres_fabrication o ON os.of_id = o.id
        LEFT JOIN clients c ON o.client_id = c.id
        LEFT JOIN users u ON os.created_by = u.id
        WHERE os.of_id = %s
    """, (of_id,), fetch_one=True)
    
    if not snapshot:
        return None
    
    # Calculate TVA using setting
    tva_rate = get_tva_rate(db) / 100  # Convert percentage to decimal
    montant_ht = Decimal(str(snapshot.get("montant_vente_ht", 0)))
    tva_montant = montant_ht * tva_rate
    montant_ttc = montant_ht + tva_montant
    
    created_by_name = ""
    if snapshot.get("prenom") or snapshot.get("user_nom"):
        created_by_name = f"{snapshot.get('prenom', '')} {snapshot.get('user_nom', '')}".strip()
    
    return {
        "of_numero": snapshot.get("of_numero"),
        "client_nom": snapshot.get("client_nom"),
        "client_adresse": snapshot.get("client_adresse"),
        "client_ville": snapshot.get("client_ville"),
        "client_tel": snapshot.get("client_tel"),
        "produit_nom": snapshot.get("produit_nom"),
        "produit_code": snapshot.get("produit_code"),
        "quantite": snapshot.get("quantite_of"),
        "prix_unitaire_ht": snapshot.get("produit_prix_unitaire"),  # FROZEN price
        "montant_ht": montant_ht,
        "tva_pourcentage": 19,  # Standard TVA
        "tva_montant": tva_montant,
        "montant_ttc": montant_ttc,
        "cost_materiel_reel": snapshot.get("cost_materiel_reel"),
        "cost_main_oeuvre_reel": snapshot.get("cost_main_oeuvre_reel"),
        "cost_total_reel": snapshot.get("cost_total_reel"),
        "marge_brute_reel": snapshot.get("marge_brute_reel"),
        "marge_pourcentage_reel": snapshot.get("marge_pourcentage_reel"),
        "created_by": created_by_name,  # User who created the OF
    }


def get_fiche_data_from_snapshot(db, of_id: int) -> Optional[Dict[str, Any]]:
    """
    Get all data needed to print a fiche (worksheet) from immutable of_invoice_snapshot
    Includes both frozen pricing and actual consumed materials/operations
    Fallback to OF creator if snapshot created_by is NULL
    """
    from database import q
    
    # Get frozen snapshot data (pricing, quantities, costs)
    # Include OF creator info to handle NULL created_by in snapshot
    snapshot = q(db, """
        SELECT os.*, 
               o.numero as of_numero,
               os.created_by as created_by_user,
               u.prenom, u.nom as user_nom
        FROM of_invoice_snapshot os
        JOIN ordres_fabrication o ON os.of_id = o.id
        LEFT JOIN users u ON os.created_by = u.id
        WHERE os.of_id = %s
    """, (of_id,), fetch_one=True)
    
    if not snapshot:
        return None
    
    # Get actual consumed materials and operations
    materials = q(db, "SELECT * FROM of_completed_materials WHERE of_id=%s", (of_id,)) or []
    operations = q(db, "SELECT * FROM of_completed_operations WHERE of_id=%s", (of_id,)) or []
    
    created_by_name = ""
    if snapshot.get("prenom") or snapshot.get("user_nom"):
        created_by_name = f"{snapshot.get('prenom', '')} {snapshot.get('user_nom', '')}".strip()
    
    return {
        "of_numero": snapshot.get("of_numero"),
        "of_id": of_id,
        "produit_nom": snapshot.get("produit_nom"),
        "produit_code": snapshot.get("produit_code"),
        "quantite": snapshot.get("quantite_of"),
        "prix_unitaire_vente_ht": snapshot.get("produit_prix_unitaire"),  # FROZEN price
        "montant_vente_ht": snapshot.get("montant_vente_ht"),  # FROZEN total
        "materials": materials,  # Actual consumed
        "operations": operations,  # Actual performed
        "cost_materiel_reel": snapshot.get("cost_materiel_reel"),
        "cost_main_oeuvre_reel": snapshot.get("cost_main_oeuvre_reel"),
        "cost_total_reel": snapshot.get("cost_total_reel"),
        "marge_brute_reel": snapshot.get("marge_brute_reel"),
        "marge_pourcentage_reel": snapshot.get("marge_pourcentage_reel"),
        "snapshot_at_completion": snapshot.get("snapshot_at_completion"),
        "created_by": created_by_name,
    }
