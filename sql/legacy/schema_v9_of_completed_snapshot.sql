-- ============================================================
-- SOFEM MES v9.0 — OF COMPLETED SNAPSHOT (Full Immutable Archive)
-- Captures complete OF state at completion time for invoice/fiche printing
-- Run AFTER schema_v8_of_invoice_snapshot.sql
-- SMARTMOVE · Mahmoud Njeh
-- ============================================================

USE sofem_mes;

-- ────────────────────────────────────────────────────────────
-- OF_COMPLETED: Complete snapshot when OF transitions to COMPLETED
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS of_completed (
    id                      INT AUTO_INCREMENT PRIMARY KEY,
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
    quantite_commandee      DECIMAL(10,2) NOT NULL COMMENT 'Original qty ordered',
    quantite_realisee       DECIMAL(10,2) NOT NULL COMMENT 'Actual qty completed',
    quantite_rebutee        DECIMAL(10,2) DEFAULT 0 COMMENT 'Qty rejected/scrapped',
    
    -- ── PRICING (frozen at completion) ─────────────────────
    prix_unitaire_vente_ht  DECIMAL(10,3) NOT NULL COMMENT 'Selling price per unit (ex-tax)',
    montant_vente_ht        DECIMAL(12,2) NOT NULL COMMENT 'quantite_realisee × prix_unitaire_ht',
    tva_pourcentage         DECIMAL(5,2) DEFAULT 19 COMMENT 'Tax rate %',
    tva_montant             DECIMAL(12,2) NOT NULL COMMENT 'ht × tva_pourcentage / 100',
    montant_vente_ttc       DECIMAL(12,2) NOT NULL COMMENT 'HT + VAT',
    
    -- ── MATERIAL COSTS (frozen at completion) ──────────────
    cost_materiau_total_ht  DECIMAL(12,2) DEFAULT 0 COMMENT 'Total material cost (ex-tax)',
    cost_materiau_tva       DECIMAL(12,2) DEFAULT 0 COMMENT 'VAT on material cost',
    cost_materiau_ttc       DECIMAL(12,2) DEFAULT 0 COMMENT 'Material cost (inc-tax)',
    
    -- ── LABOR COSTS (frozen at completion) ─────────────────
    cost_main_oeuvre_total  DECIMAL(12,2) DEFAULT 0 COMMENT 'Total labor cost',
    cost_operations         DECIMAL(12,2) DEFAULT 0 COMMENT 'Sum of operation costs (atelier rates)',
    
    -- ── OVERHEAD (frozen at completion) ────────────────────
    cost_overhead_total     DECIMAL(12,2) DEFAULT 0 COMMENT 'Factory overhead allocation',
    
    -- ── TOTAL COSTS & MARGINS ──────────────────────────────
    cost_production_total   DECIMAL(12,2) DEFAULT 0 COMMENT 'material + labor + overhead',
    marge_brute_montant     DECIMAL(12,2) COMMENT 'HT revenue - production cost',
    marge_brute_pourcentage DECIMAL(5,2) COMMENT 'margin % = (marge / HT revenue) × 100',
    
    -- ── SUBCONTRACTED ITEMS (if any) ──────────────────────
    cost_sous_traitance     DECIMAL(12,2) DEFAULT 0 COMMENT 'External subcontracting costs',
    
    -- ── AUDIT TRAIL ────────────────────────────────────────
    created_by              INT,
    completed_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'When OF was completed',
    snapshot_data_json      LONGTEXT COMMENT 'Full JSON backup of all details (optional)',
    
    -- ── INDEXES & CONSTRAINTS ─────────────────────────────
    FOREIGN KEY (of_id)        REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    FOREIGN KEY (client_id)    REFERENCES clients(id) ON DELETE RESTRICT,
    FOREIGN KEY (produit_id)   REFERENCES produits(id) ON DELETE RESTRICT,
    FOREIGN KEY (created_by)   REFERENCES users(id) ON DELETE SET NULL,
    
    INDEX idx_of (of_id),
    INDEX idx_of_numero (of_numero),
    INDEX idx_client (client_id),
    INDEX idx_produit (produit_id),
    INDEX idx_completed_at (completed_at),
    
    UNIQUE KEY uk_of_numero (of_numero)
);

-- ────────────────────────────────────────────────────────────
-- OF_COMPLETED_MATERIALS: Detail of all materials consumed
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS of_completed_materials (
    id                      INT AUTO_INCREMENT PRIMARY KEY,
    of_completed_id         INT NOT NULL,
    of_id                   INT NOT NULL,
    
    -- ── MATERIAL INFO (frozen) ────────────────────────────
    materiau_id             INT NOT NULL,
    materiau_nom            VARCHAR(200) NOT NULL,
    materiau_code           VARCHAR(50),
    unite                   VARCHAR(20) NOT NULL,
    
    -- ── QUANTITIES ────────────────────────────────────────
    quantite_requise_bom    DECIMAL(10,2) COMMENT 'From BOM × OF qty',
    quantite_consommée      DECIMAL(10,2) NOT NULL COMMENT 'Actual consumed',
    quantite_en_attente     DECIMAL(10,2) DEFAULT 0 COMMENT 'Allocated but not yet consumed',
    
    -- ── PRICING (frozen at consumption) ────────────────────
    prix_unitaire_achat_ht  DECIMAL(10,3) NOT NULL COMMENT 'Purchase price (ex-tax) at time of consumption',
    montant_achat_ht        DECIMAL(12,2) NOT NULL COMMENT 'quantite_consommée × prix_achat_ht',
    tva_pourcentage         DECIMAL(5,2) DEFAULT 19 COMMENT 'Tax rate %',
    tva_montant             DECIMAL(12,2) NOT NULL COMMENT 'HT × tva / 100',
    montant_achat_ttc       DECIMAL(12,2) NOT NULL COMMENT 'HT + VAT',
    
    -- ── WASTE / LOSS TRACKING ──────────────────────────────
    quantite_dechets        DECIMAL(10,2) DEFAULT 0 COMMENT 'Material waste/scrap',
    taux_rendement          DECIMAL(5,2) DEFAULT 100 COMMENT 'Yield % = (consumed / allocated) × 100',
    
    -- ── TIMESTAMPS ─────────────────────────────────────────
    date_consommation       DATE,
    created_by              INT,
    created_at              TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    -- ── CONSTRAINTS & INDEXES ──────────────────────────────
    FOREIGN KEY (of_completed_id) REFERENCES of_completed(id) ON DELETE CASCADE,
    FOREIGN KEY (of_id)            REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    FOREIGN KEY (materiau_id)      REFERENCES materiaux(id) ON DELETE RESTRICT,
    FOREIGN KEY (created_by)       REFERENCES users(id) ON DELETE SET NULL,
    
    INDEX idx_of_completed (of_completed_id),
    INDEX idx_materiau (materiau_id),
    INDEX idx_of (of_id)
);

-- ────────────────────────────────────────────────────────────
-- OF_COMPLETED_OPERATIONS: Detail of all operations performed
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS of_completed_operations (
    id                      INT AUTO_INCREMENT PRIMARY KEY,
    of_completed_id         INT NOT NULL,
    of_id                   INT NOT NULL,
    
    -- ── OPERATION INFO (frozen) ───────────────────────────
    operation_id            INT NOT NULL,
    operation_nom           VARCHAR(100) NOT NULL,
    operation_description   TEXT,
    machine_id              INT,
    machine_nom             VARCHAR(100),
    operateur_id            INT,
    operateur_nom           VARCHAR(100),
    
    -- ── TIME TRACKING ──────────────────────────────────────
    duree_estimee_heures    DECIMAL(8,2) COMMENT 'From planning',
    duree_reelle_heures     DECIMAL(8,2) NOT NULL COMMENT 'Actual hours spent',
    date_debut              TIMESTAMP,
    date_fin                TIMESTAMP,
    
    -- ── LABOR COSTS (frozen) ───────────────────────────────
    taux_horaire_operation  DECIMAL(10,2) NOT NULL COMMENT 'Atelier/operation hourly rate',
    cout_operation_total    DECIMAL(10,2) NOT NULL COMMENT 'duree_reelle × taux_horaire',
    
    -- ── QUALITY DATA ───────────────────────────────────────
    nombre_pieces_ok        DECIMAL(10,2) DEFAULT 0,
    nombre_pieces_nok       DECIMAL(10,2) DEFAULT 0 COMMENT 'Defective pieces',
    remarques_qualite       TEXT,
    
    -- ── TIMESTAMPS ─────────────────────────────────────────
    created_by              INT,
    created_at              TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    -- ── CONSTRAINTS & INDEXES ──────────────────────────────
    FOREIGN KEY (of_completed_id)  REFERENCES of_completed(id) ON DELETE CASCADE,
    FOREIGN KEY (of_id)             REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    FOREIGN KEY (operation_id)      REFERENCES of_operations(id) ON DELETE SET NULL,
    FOREIGN KEY (machine_id)        REFERENCES machines(id) ON DELETE SET NULL,
    FOREIGN KEY (operateur_id)      REFERENCES operateurs(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by)        REFERENCES users(id) ON DELETE SET NULL,
    
    INDEX idx_of_completed (of_completed_id),
    INDEX idx_operation (operation_id),
    INDEX idx_of (of_id)
);

-- ────────────────────────────────────────────────────────────
-- FACTURES & FICHES now REFERENCE of_completed (NOT recalculated)
-- ────────────────────────────────────────────────────────────
ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS of_completed_id INT;
ALTER TABLE factures_achat ADD CONSTRAINT fk_fa_of_completed FOREIGN KEY (of_completed_id) REFERENCES of_completed(id) ON DELETE SET NULL;

-- Add index for fast lookup
CREATE INDEX IF NOT EXISTS idx_fa_of_completed ON factures_achat(of_completed_id);

-- Similar for fiches (product worksheets)
-- Ensure fiches table has reference to of_completed
ALTER TABLE fiches ADD COLUMN IF NOT EXISTS of_completed_id INT;
ALTER TABLE fiches ADD CONSTRAINT fk_fiche_of_completed FOREIGN KEY (of_completed_id) REFERENCES of_completed(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_fiche_of_completed ON fiches(of_completed_id);

-- ────────────────────────────────────────────────────────────
-- SUMMARY VIEW: OF Completion Summary (for dashboards)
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
    COUNT(DISTINCT m.id) nb_materials,
    COUNT(DISTINCT op.id) nb_operations,
    SUM(m.quantite_consommée) total_materials_consumed
FROM of_completed ofc
LEFT JOIN of_completed_materials m ON m.of_completed_id = ofc.id
LEFT JOIN of_completed_operations op ON op.of_completed_id = ofc.id
GROUP BY ofc.id, ofc.of_id, ofc.of_numero, ofc.client_nom, ofc.produit_nom,
         ofc.quantite_realisee, ofc.montant_vente_ttc, ofc.cost_production_total,
         ofc.marge_brute_montant, ofc.marge_brute_pourcentage, ofc.completed_at;

-- ────────────────────────────────────────────────────────────
-- PERFORMANCE INDEXES
-- ────────────────────────────────────────────────────────────
CREATE INDEX idx_ofc_client ON of_completed(client_id);
CREATE INDEX idx_ofc_produit ON of_completed(produit_id);
CREATE INDEX idx_ofc_completed_date ON of_completed(completed_at);
CREATE INDEX idx_ocm_materiau ON of_completed_materials(materiau_id);
CREATE INDEX idx_oco_machine ON of_completed_operations(machine_id);
