-- ============================================================
-- SOFEM MES v9.0 — OF COMPLETED SNAPSHOT (PostgreSQL 14)
-- Captures complete OF state at completion time for invoice/fiche printing
-- PostgreSQL 14 syntax (for Neon)
-- SMARTMOVE · Mahmoud Njeh
-- ============================================================

-- ────────────────────────────────────────────────────────────
-- OF_COMPLETED: Complete snapshot when OF transitions to COMPLETED
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS of_completed (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_id                   INT NOT NULL UNIQUE,
    of_numero               VARCHAR(50) NOT NULL,
    
    -- ── CLIENT INFO (frozen at completion) ──────────────────
    client_id               INT NOT NULL,
    client_nom              VARCHAR(200) NOT NULL,
    client_matricule_fiscal VARCHAR(50),
    client_adresse          VARCHAR(500),
    client_ville            VARCHAR(100),
    client_telephone        VARCHAR(20),
    
    -- ── PRODUCT INFO (frozen at completion) ────────────────
    produit_id              INT NOT NULL,
    produit_nom             VARCHAR(200) NOT NULL,
    produit_code            VARCHAR(50),
    
    -- ── QUANTITIES ─────────────────────────────────────────
    quantite_commandee      DECIMAL(10,2) NOT NULL,
    quantite_realisee       DECIMAL(10,2) NOT NULL,
    quantite_rebutee        DECIMAL(10,2) DEFAULT 0,
    
    -- ── PRICING (frozen at completion) ─────────────────────
    prix_unitaire_vente_ht  DECIMAL(10,3) NOT NULL,
    montant_vente_ht        DECIMAL(12,2) NOT NULL,
    tva_pourcentage         DECIMAL(5,2) DEFAULT 19,
    tva_montant             DECIMAL(12,2) NOT NULL,
    montant_vente_ttc       DECIMAL(12,2) NOT NULL,
    
    -- ── MATERIAL COSTS (frozen at completion) ──────────────
    cost_materiau_total_ht  DECIMAL(12,2) DEFAULT 0,
    cost_materiau_tva       DECIMAL(12,2) DEFAULT 0,
    cost_materiau_ttc       DECIMAL(12,2) DEFAULT 0,
    
    -- ── LABOR COSTS (frozen at completion) ─────────────────
    cost_main_oeuvre_total  DECIMAL(12,2) DEFAULT 0,
    cost_operations         DECIMAL(12,2) DEFAULT 0,
    
    -- ── OVERHEAD (frozen at completion) ────────────────────
    cost_overhead_total     DECIMAL(12,2) DEFAULT 0,
    
    -- ── TOTAL COSTS & MARGINS ──────────────────────────────
    cost_production_total   DECIMAL(12,2) DEFAULT 0,
    marge_brute_montant     DECIMAL(12,2),
    marge_brute_pourcentage DECIMAL(5,2),
    
    -- ── SUBCONTRACTED ITEMS (if any) ──────────────────────
    cost_sous_traitance     DECIMAL(12,2) DEFAULT 0,
    
    -- ── AUDIT TRAIL ────────────────────────────────────────
    created_by              INT,
    completed_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    snapshot_data_json      TEXT,
    
    -- ── FOREIGN KEYS ───────────────────────────────────────
    CONSTRAINT fk_ofc_of_id 
        FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    CONSTRAINT fk_ofc_client_id 
        FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
    CONSTRAINT fk_ofc_produit_id 
        FOREIGN KEY (produit_id) REFERENCES produits(id) ON DELETE RESTRICT,
    CONSTRAINT fk_ofc_created_by 
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

-- ────────────────────────────────────────────────────────────
-- OF_COMPLETED_MATERIALS: Detail table (actual materials consumed)
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS of_completed_materials (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_completed_id         BIGINT NOT NULL,
    materiel_id             INT,
    materiel_nom            VARCHAR(200) NOT NULL,
    materiel_code           VARCHAR(50),
    quantite_planifiee      DECIMAL(10,2),
    quantite_consommee      DECIMAL(10,2) NOT NULL,
    prix_unitaire           DECIMAL(10,3) NOT NULL,
    montant_total           DECIMAL(12,2),
    
    CONSTRAINT fk_of_completed_id 
        FOREIGN KEY (of_completed_id) REFERENCES of_completed(id) ON DELETE CASCADE
);

-- ────────────────────────────────────────────────────────────
-- OF_COMPLETED_OPERATIONS: Detail table (actual operations/labor)
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS of_completed_operations (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_completed_id         BIGINT NOT NULL,
    operation_id            INT,
    operation_nom           VARCHAR(200) NOT NULL,
    machine_id              INT,
    operateur_id            INT,
    duree_heures            DECIMAL(8,2) NOT NULL,
    taux_horaire            DECIMAL(10,3) NOT NULL,
    montant_total           DECIMAL(12,2),
    
    CONSTRAINT fk_of_completed_op 
        FOREIGN KEY (of_completed_id) REFERENCES of_completed(id) ON DELETE CASCADE
);

-- ────────────────────────────────────────────────────────────
-- PERFORMANCE INDEXES
-- ────────────────────────────────────────────────────────────
CREATE INDEX idx_ofc_of_id ON of_completed(of_id);
CREATE INDEX idx_ofc_numero ON of_completed(of_numero);
CREATE INDEX idx_ofc_client ON of_completed(client_id);
CREATE INDEX idx_ofc_produit ON of_completed(produit_id);
CREATE INDEX idx_ofc_completed_at ON of_completed(completed_at);
CREATE INDEX idx_ofcm_of_completed ON of_completed_materials(of_completed_id);
CREATE INDEX idx_ofco_of_completed ON of_completed_operations(of_completed_id);

-- ────────────────────────────────────────────────────────────
-- VIEW: Summary for dashboards
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW v_of_completed_summary AS
SELECT 
    ofc.id,
    ofc.of_id,
    ofc.of_numero,
    ofc.client_nom,
    ofc.produit_nom,
    ofc.quantite_realisee,
    ofc.montant_vente_ttc,
    ofc.cost_production_total,
    ofc.marge_brute_montant,
    ofc.marge_brute_pourcentage,
    ofc.completed_at,
    COUNT(DISTINCT ofcm.id) as num_materials,
    COUNT(DISTINCT ofco.id) as num_operations
FROM of_completed ofc
LEFT JOIN of_completed_materials ofcm ON ofc.id = ofcm.of_completed_id
LEFT JOIN of_completed_operations ofco ON ofc.id = ofco.of_completed_id
GROUP BY ofc.id, ofc.of_id, ofc.of_numero, ofc.client_nom, ofc.produit_nom, 
         ofc.quantite_realisee, ofc.montant_vente_ttc, ofc.cost_production_total,
         ofc.marge_brute_montant, ofc.marge_brute_pourcentage, ofc.completed_at;

-- ════════════════════════════════════════════════════════════
-- VERIFICATION QUERIES
-- ════════════════════════════════════════════════════════════
-- Run these after import to verify:

-- Check tables created:
-- SELECT table_name FROM information_schema.tables 
-- WHERE table_schema = 'public' AND table_name LIKE 'of_%'
-- ORDER BY table_name;

-- Should return 4 tables:
-- of_completed
-- of_completed_materials
-- of_completed_operations
-- (plus the view v_of_completed_summary)

-- ════════════════════════════════════════════════════════════
