-- =====================================================
-- INCOMPLETE RECEPTIONS: Partial BR Management Queries
-- =====================================================
-- Track and manage partial deliveries (Quantité reçue < Quantité commandée)
-- Date: April 12, 2026
-- =====================================================

-- ═══════════════════════════════════════════════════════
-- 1. VIEW: Find all incomplete deliveries (RECU_PARTIEL)
-- ═══════════════════════════════════════════════════════
SELECT 
    bc.id as bc_id,
    bc.numero as bc_numero,
    bc.statut,
    bc.fournisseur,
    COUNT(br.id) as br_count,
    SUM(CASE WHEN br.statut = 'COMPLET' THEN 1 ELSE 0 END) as br_complet_count,
    SUM(CASE WHEN br.statut = 'PARTIEL' THEN 1 ELSE 0 END) as br_partiel_count,
    SUM(CASE WHEN br.statut = 'EN_ATTENTE' THEN 1 ELSE 0 END) as br_en_attente_count,
    STRING_AGG(DISTINCT br.numero, ', ') as br_numbers,
    MAX(br.date_reception) as last_reception_date
FROM bons_commande bc
LEFT JOIN bons_reception br ON br.bc_id = bc.id
WHERE bc.statut = 'RECU_PARTIEL'
GROUP BY bc.id, bc.numero, bc.statut, bc.fournisseur
ORDER BY MAX(br.date_reception) DESC;

-- ═══════════════════════════════════════════════════════
-- 2. VIEW: Compare Ordered vs Received quantities
-- ═══════════════════════════════════════════════════════
SELECT 
    bc.numero as bc_numero,
    bcl.id as bc_ligne_id,
    m.nom as materiau,
    bcl.quantite as quantite_commandee,
    COALESCE(SUM(CASE WHEN br.statut IN ('COMPLET', 'PARTIEL') THEN brl.quantite_recue ELSE 0 END), 0) as quantite_reçue_partiel_ou_complet,
    COALESCE(SUM(CASE WHEN br.statut = 'COMPLET' THEN brl.quantite_recue ELSE 0 END), 0) as quantite_reçue_complet,
    COALESCE(SUM(CASE WHEN br.statut = 'PARTIEL' THEN brl.quantite_recue ELSE 0 END), 0) as quantite_partiel,
    bcl.quantite - COALESCE(SUM(CASE WHEN br.statut IN ('COMPLET', 'PARTIEL') THEN brl.quantite_recue ELSE 0 END), 0) as quantite_restante,
    bcl.unite,
    bc.statut as bc_statut
FROM bons_commande bc
JOIN bc_lignes bcl ON bcl.bc_id = bc.id
LEFT JOIN materiaux m ON m.id = bcl.materiau_id
LEFT JOIN br_lignes brl ON brl.bc_ligne_id = bcl.id
LEFT JOIN bons_reception br ON br.id = brl.br_id
WHERE bc.statut = 'RECU_PARTIEL'
GROUP BY bc.id, bc.numero, bcl.id, m.nom, bcl.quantite, bcl.unite, bcl.quantite_commandee, bc.statut
ORDER BY bc.numero, bcl.id;

-- ═══════════════════════════════════════════════════════
-- 3. VIEW: Pending BRs waiting for completion
-- ═══════════════════════════════════════════════════════
SELECT 
    br.id as br_id,
    br.numero as br_numero,
    br.statut,
    bc.numero as bc_numero,
    bc.fournisseur,
    da.numero as da_numero,
    brl.quantite_recue as quantite_actuelle,
    bcl.quantite as quantite_commandee,
    bcl.quantite - COALESCE(brl.quantite_recue, 0) as quantite_restante,
    m.nom as materiau,
    br.date_reception,
    br.notes
FROM bons_reception br
JOIN bons_commande bc ON bc.id = br.bc_id
LEFT JOIN demandes_achat da ON da.id = bc.da_id
LEFT JOIN br_lignes brl ON brl.br_id = br.id
LEFT JOIN bc_lignes bcl ON bcl.id = brl.bc_ligne_id
LEFT JOIN materiaux m ON m.id = bcl.materiau_id
WHERE br.statut IN ('EN_ATTENTE', 'PARTIEL')
  AND bc.statut IN ('RECU_PARTIEL', 'EN_ATTENTE')
ORDER BY br.date_reception DESC;

-- ═══════════════════════════════════════════════════════
-- 4. VIEW: Timeline of partial receptions for a BC
-- ═══════════════════════════════════════════════════════
-- Example: Find history of partial receptions for BC-2026-00042
SELECT 
    br.numero as br_numero,
    br.statut,
    br.date_reception,
    brl.quantite_recue,
    bcl.quantite as quantite_commandee,
    brl.prix_unitaire,
    br.notes,
    br.receptionnaire_id,
    CONCAT(u.prenom, ' ', u.nom) as receptionnaire_nom
FROM bons_reception br
LEFT JOIN br_lignes brl ON brl.br_id = br.id
LEFT JOIN bc_lignes bcl ON bcl.id = brl.bc_ligne_id
LEFT JOIN users u ON u.id = br.receptionnaire_id
WHERE br.bc_id = (SELECT id FROM bons_commande WHERE numero = 'BC-2026-00042')
ORDER BY br.created_at ASC;

-- ═══════════════════════════════════════════════════════
-- 5. STATS: Summary of partial receptions by supplier
-- ═══════════════════════════════════════════════════════
SELECT 
    bc.fournisseur,
    COUNT(DISTINCT bc.id) as total_bc,
    COUNT(DISTINCT CASE WHEN bc.statut = 'RECU_PARTIEL' THEN bc.id END) as bc_partial_count,
    ROUND(100.0 * COUNT(DISTINCT CASE WHEN bc.statut = 'RECU_PARTIEL' THEN bc.id END) / 
          NULLIF(COUNT(DISTINCT bc.id), 0), 1) as partial_percentage,
    COUNT(DISTINCT br.id) as total_br,
    COUNT(DISTINCT CASE WHEN br.statut = 'PARTIEL' THEN br.id END) as br_partiel_count,
    COUNT(DISTINCT CASE WHEN br.statut = 'EN_ATTENTE' THEN br.id END) as br_waiting_count,
    COUNT(DISTINCT CASE WHEN br.statut = 'COMPLET' THEN br.id END) as br_complet_count
FROM bons_commande bc
LEFT JOIN bons_reception br ON br.bc_id = bc.id
WHERE bc.date_commande > CURRENT_DATE - INTERVAL '90 days'
GROUP BY bc.fournisseur
ORDER BY partial_percentage DESC;

-- ═══════════════════════════════════════════════════════
-- 6. ACTION: Mark all old EN_ATTENTE BRs as abandoned
-- ═══════════════════════════════════════════════════════
-- WARNING: Only run if you want to mark old pending BRs as status override
-- Step 1: List BRs waiting >30 days
SELECT 
    br.id, br.numero, br.date_reception, 
    CURRENT_DATE - br.date_reception as days_waiting
FROM bons_reception br
WHERE br.statut = 'EN_ATTENTE'
  AND br.date_reception < CURRENT_DATE - INTERVAL '30 days';

-- Step 2: If needed, mark as cancelled (uncomment to execute)
-- UPDATE bons_reception 
-- SET statut = 'CANCELLED'
-- WHERE statut = 'EN_ATTENTE' 
--   AND date_reception < CURRENT_DATE - INTERVAL '30 days';

-- ═══════════════════════════════════════════════════════
-- 7. AUDIT: Trace all partial receptions via activity log
-- ═══════════════════════════════════════════════════════
SELECT 
    al.id as log_id,
    al.action,
    al.entity_type,
    al.document_numero,
    al.user_nom,
    al.created_at,
    al.changes_summary
FROM activity_log al
WHERE al.entity_type = 'BR'
  AND (al.action = 'UPDATE' OR al.changes_summary ILIKE '%partiel%')
  AND al.created_at > CURRENT_DATE - INTERVAL '30 days'
ORDER BY al.created_at DESC;

-- ═══════════════════════════════════════════════════════
-- 8. MATERIAL STOCK: Verify stock consistency for partial receptions
-- ═══════════════════════════════════════════════════════
-- Find materials received via partial reception
SELECT 
    m.id,
    m.nom,
    m.stock_actuel,
    COUNT(DISTINCT br.id) as br_count_partial,
    SUM(CASE WHEN br.statut = 'PARTIEL' THEN brl.quantite_recue ELSE 0 END) as qty_received_partial,
    SUM(CASE WHEN br.statut = 'EN_ATTENTE' THEN brl.quantite_recue ELSE 0 END) as qty_pending,
    m.stock_minimum,
    CASE 
        WHEN m.stock_actuel < m.stock_minimum THEN 'LOW'
        WHEN m.stock_actuel < m.stock_minimum * 1.5 THEN 'CAUTION'
        ELSE 'OK'
    END as stock_status
FROM materiaux m
LEFT JOIN br_lignes brl ON brl.materiau_id = m.id
LEFT JOIN bons_reception br ON br.id = brl.br_id
WHERE br.statut IN ('PARTIEL', 'EN_ATTENTE')
GROUP BY m.id, m.nom, m.stock_actuel, m.stock_minimum
ORDER BY stock_status DESC, m.nom;

-- ═══════════════════════════════════════════════════════
-- 9. QUERY: Find BR pairs (PARTIEL + EN_ATTENTE) for same BC
-- ═══════════════════════════════════════════════════════
SELECT 
    bc.numero as bc_numero,
    br_partiel.numero as br_partiel_numero,
    br_attente.numero as br_en_attente_numero,
    brl_p.quantite_recue as qty_partiel,
    brl_a.quantite_recue as qty_en_attente,
    bcl.quantite as qty_commandee,
    brl_p.quantite_recue + brl_a.quantite_recue as total_qty_reçue,
    bcl.quantite - (brl_p.quantite_recue + brl_a.quantite_recue) as remaining
FROM bons_commande bc
JOIN bons_reception br_partiel ON br_partiel.bc_id = bc.id AND br_partiel.statut = 'PARTIEL'
JOIN bons_reception br_attente ON br_attente.bc_id = bc.id AND br_attente.statut = 'EN_ATTENTE'
LEFT JOIN bc_lignes bcl ON bcl.bc_id = bc.id
LEFT JOIN br_lignes brl_p ON brl_p.br_id = br_partiel.id AND brl_p.bc_ligne_id = bcl.id
LEFT JOIN br_lignes brl_a ON brl_a.br_id = br_attente.id AND brl_a.bc_ligne_id = bcl.id
ORDER BY bc.numero;
