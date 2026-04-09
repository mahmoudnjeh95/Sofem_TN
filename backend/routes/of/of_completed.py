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
    
    try:
        begin(db)
        
        # 1. Check if snapshot already exists
        existing = q(db, 
            "SELECT id FROM of_completed WHERE of_id=%s", 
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
                p.prix_vente_ht prix_unitaire_vente_ht,
                
                -- Pricing
                o.montant_vente_ht, o.tva_pourcentage,
                tva_montant, o.montant_vente_ttc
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
                COALESCE(ms.tva_pourcentage, 19) tva_pourcentage
            FROM of_bom ob
            LEFT JOIN materiaux m ON m.id = ob.materiau_id
            LEFT JOIN mouvements_stock ms ON ms.of_id = %s AND ms.materiau_id = ob.materiau_id
            WHERE ob.of_id = %s
        """, (of_id, of_id))
        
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
            tva_pct = Decimal(str(mat.get('tva_pourcentage', 19)))
            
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
        ofc_id = exe(db, """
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
            )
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
        ))
        
        # 7. Insert material details into of_completed_materials
        for mat in materials:
            qty_consumed = Decimal(str(mat.get('quantite_consommee', 0)))
            if qty_consumed == 0:
                continue
            
            prix_ht = Decimal(str(mat.get('prix_unitaire_ht', 0)))
            tva_pct = Decimal(str(mat.get('tva_pourcentage', 19)))
            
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
    """Retrieve immutable snapshot data for an OF"""
    from database import q
    
    snapshot = q(db, "SELECT * FROM of_completed WHERE of_id=%s", (of_id,), fetch_one=True)
    if not snapshot:
        return None
    
    # Fetch materials & operations
    snapshot['materials'] = q(db, 
        "SELECT * FROM of_completed_materials WHERE of_completed_id=%s",
        (snapshot['id'],)
    )
    snapshot['operations'] = q(db,
        "SELECT * FROM of_completed_operations WHERE of_completed_id=%s",
        (snapshot['id'],)
    )
    
    return snapshot


def get_facture_data_from_snapshot(db, of_id: int) -> Optional[Dict[str, Any]]:
    """
    Get all data needed to print a facture from immutable snapshot
    (instead of recalculating from current product prices)
    """
    snapshot = get_of_completed(db, of_id)
    if not snapshot:
        return None
    
    return {
        "client_nom": snapshot['client_nom'],
        "client_adresse": snapshot['client_adresse'],
        "client_ville": snapshot['client_ville'],
        "client_tel": snapshot['client_telephone'],
        "produit_nom": snapshot['produit_nom'],
        "produit_code": snapshot['produit_code'],
        "quantite": snapshot['quantite_realisee'],
        "prix_unitaire_ht": snapshot['prix_unitaire_vente_ht'],
        "montant_ht": snapshot['montant_vente_ht'],
        "tva_pourcentage": snapshot['tva_pourcentage'],
        "tva_montant": snapshot['tva_montant'],
        "montant_ttc": snapshot['montant_vente_ttc'],
        "cost_production": snapshot['cost_production_total'],
        "margin_percent": snapshot['marge_brute_pourcentage'],
        "materials": snapshot['materials'],
        "operations": snapshot['operations'],
    }


def get_fiche_data_from_snapshot(db, of_id: int) -> Optional[Dict[str, Any]]:
    """
    Get all data needed to print a fiche (worksheet) from immutable snapshot
    """
    snapshot = get_of_completed(db, of_id)
    if not snapshot:
        return None
    
    return {
        "of_numero": snapshot['of_numero'],
        "produit_nom": snapshot['produit_nom'],
        "produit_code": snapshot['produit_code'],
        "client_nom": snapshot['client_nom'],
        "quantite": snapshot['quantite_realisee'],
        "materials": snapshot['materials'],  # Actual consumed
        "operations": snapshot['operations'],  # Actual performed
        "prix_unitaire_vente_ht": snapshot['prix_unitaire_vente_ht'],  # FROZEN pricing
        "tva_pourcentage": snapshot['tva_pourcentage'],
        "quality_data": {
            "ok_pieces": sum(op.get('nombre_pieces_ok', 0) for op in (snapshot['operations'] or [])),
            "nok_pieces": sum(op.get('nombre_pieces_nok', 0) for op in (snapshot['operations'] or [])),
        }
    }
