-- ============================================
-- SOFEM MES v9.0 — PostgreSQL 14 Complete Schema
-- ============================================
-- This file includes:
-- 1. Base schema (PostgreSQL 14 conversion)
-- 2. OF Completed snapshot tables
-- 3. All indexes and views
--
-- Run this ENTIRE file in Neon Console → SQL Editor
-- ============================================

-- ════════════════════════════════════════════════════════════
-- PART 1: BASE SCHEMA (PostgreSQL 14)
-- ════════════════════════════════════════════════════════════

-- Opérateurs (Operators/Workers)
CREATE TABLE IF NOT EXISTS operateurs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nom VARCHAR(100) NOT NULL,
    prenom VARCHAR(100) NOT NULL,
    specialite VARCHAR(50) NOT NULL,
    actif BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Produits (Products)
CREATE TABLE IF NOT EXISTS produits (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code VARCHAR(50) UNIQUE NOT NULL,
    nom VARCHAR(200) NOT NULL,
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Matériaux (Materials)
CREATE TABLE IF NOT EXISTS materiaux (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code VARCHAR(50) UNIQUE NOT NULL,
    nom VARCHAR(200) NOT NULL,
    unite VARCHAR(20) NOT NULL,
    fournisseur VARCHAR(200),
    prix_unitaire DECIMAL(10,3) DEFAULT 0,
    prix_achat_moyen DECIMAL(10,3) GENERATED ALWAYS AS (prix_unitaire) STORED,
    stock_actuel DECIMAL(10,2) DEFAULT 0,
    stock_minimum DECIMAL(10,2) DEFAULT 0,
    actif BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Clients
CREATE TABLE IF NOT EXISTS clients (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code VARCHAR(20) UNIQUE,
    nom VARCHAR(200) NOT NULL,
    matricule_fiscal VARCHAR(50),
    adresse VARCHAR(500),
    ville VARCHAR(100),
    telephone VARCHAR(20),
    email VARCHAR(200),
    notes TEXT,
    actif BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Users (for audit trail)
CREATE TABLE IF NOT EXISTS users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username VARCHAR(100) UNIQUE NOT NULL,
    email VARCHAR(200),
    nom VARCHAR(100),
    prenom VARCHAR(100),
    role VARCHAR(50) DEFAULT 'operator',
    actif BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Ordres de Fabrication (Manufacturing Orders)
CREATE TABLE IF NOT EXISTS ordres_fabrication (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    numero VARCHAR(20) UNIQUE NOT NULL,
    produit_id BIGINT NOT NULL,
    quantite INT NOT NULL,
    priorite VARCHAR(20) DEFAULT 'NORMAL',
    statut VARCHAR(50) DEFAULT 'DRAFT',
    operateur_id BIGINT,
    atelier VARCHAR(50) DEFAULT 'Workshop A',
    date_echeance DATE NOT NULL,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_of_produit 
        FOREIGN KEY (produit_id) REFERENCES produits(id),
    CONSTRAINT fk_of_operateur 
        FOREIGN KEY (operateur_id) REFERENCES operateurs(id)
);

-- Étapes de production (Production Steps)
CREATE TABLE IF NOT EXISTS etapes_production (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_id BIGINT NOT NULL,
    etape VARCHAR(50) NOT NULL,
    statut VARCHAR(50) DEFAULT 'PENDING',
    operateur_id BIGINT,
    debut TIMESTAMP NULL,
    fin TIMESTAMP NULL,
    notes TEXT,
    
    CONSTRAINT fk_etape_of 
        FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    CONSTRAINT fk_etape_operateur 
        FOREIGN KEY (operateur_id) REFERENCES operateurs(id),
    CONSTRAINT unique_of_etape UNIQUE(of_id, etape)
);

-- BOM — Matériaux requis par produit (Bill of Materials)
CREATE TABLE IF NOT EXISTS bom (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    produit_id BIGINT NOT NULL,
    materiau_id BIGINT NOT NULL,
    quantite_par_unite DECIMAL(10,3) NOT NULL,
    
    CONSTRAINT fk_bom_produit 
        FOREIGN KEY (produit_id) REFERENCES produits(id),
    CONSTRAINT fk_bom_materiau 
        FOREIGN KEY (materiau_id) REFERENCES materiaux(id),
    CONSTRAINT unique_bom UNIQUE(produit_id, materiau_id)
);

-- Mouvements de stock (Stock Movements)
CREATE TABLE IF NOT EXISTS mouvements_stock (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    materiau_id BIGINT NOT NULL,
    of_id BIGINT,
    type VARCHAR(50) NOT NULL,
    quantite DECIMAL(10,2) NOT NULL,
    quantite_consommee DECIMAL(10,2) GENERATED ALWAYS AS (quantite) STORED,
    quantite_dechets DECIMAL(10,2) DEFAULT 0,
    prix_unitaire_achat_ht DECIMAL(10,3),
    tva_pourcentage DECIMAL(5,2) DEFAULT 19,
    stock_avant DECIMAL(10,2),
    stock_apres DECIMAL(10,2),
    motif VARCHAR(200),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_mouvement_materiau 
        FOREIGN KEY (materiau_id) REFERENCES materiaux(id),
    CONSTRAINT fk_mouvement_of 
        FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id)
);

-- ════════════════════════════════════════════════════════════
-- PART 2: OF COMPLETED SNAPSHOT TABLES (v9.0)
-- ════════════════════════════════════════════════════════════

-- OF_COMPLETED: Complete snapshot when OF transitions to COMPLETED
CREATE TABLE IF NOT EXISTS of_completed (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_id                   BIGINT NOT NULL UNIQUE,
    of_numero               VARCHAR(50) NOT NULL,
    
    -- CLIENT INFO (frozen at completion)
    client_id               BIGINT NOT NULL,
    client_nom              VARCHAR(200) NOT NULL,
    client_matricule_fiscal VARCHAR(50),
    client_adresse          VARCHAR(500),
    client_ville            VARCHAR(100),
    client_telephone        VARCHAR(20),
    
    -- PRODUCT INFO (frozen at completion)
    produit_id              BIGINT NOT NULL,
    produit_nom             VARCHAR(200) NOT NULL,
    produit_code            VARCHAR(50),
    
    -- QUANTITIES
    quantite_commandee      DECIMAL(10,2) NOT NULL,
    quantite_realisee       DECIMAL(10,2) NOT NULL,
    quantite_rebutee        DECIMAL(10,2) DEFAULT 0,
    
    -- PRICING (frozen at completion)
    prix_unitaire_vente_ht  DECIMAL(10,3) NOT NULL,
    montant_vente_ht        DECIMAL(12,2) NOT NULL,
    tva_pourcentage         DECIMAL(5,2) DEFAULT 19,
    tva_montant             DECIMAL(12,2) NOT NULL,
    montant_vente_ttc       DECIMAL(12,2) NOT NULL,
    
    -- MATERIAL COSTS (frozen at completion)
    cost_materiau_total_ht  DECIMAL(12,2) DEFAULT 0,
    cost_materiau_tva       DECIMAL(12,2) DEFAULT 0,
    cost_materiau_ttc       DECIMAL(12,2) DEFAULT 0,
    
    -- LABOR COSTS (frozen at completion)
    cost_main_oeuvre_total  DECIMAL(12,2) DEFAULT 0,
    cost_operations         DECIMAL(12,2) DEFAULT 0,
    
    -- OVERHEAD (frozen at completion)
    cost_overhead_total     DECIMAL(12,2) DEFAULT 0,
    
    -- TOTAL COSTS & MARGINS
    cost_production_total   DECIMAL(12,2) DEFAULT 0,
    marge_brute_montant     DECIMAL(12,2),
    marge_brute_pourcentage DECIMAL(5,2),
    
    -- SUBCONTRACTED ITEMS
    cost_sous_traitance     DECIMAL(12,2) DEFAULT 0,
    
    -- AUDIT TRAIL
    created_by              BIGINT,
    completed_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    snapshot_data_json      TEXT,
    
    -- FOREIGN KEYS
    CONSTRAINT fk_ofc_of_id 
        FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    CONSTRAINT fk_ofc_client_id 
        FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
    CONSTRAINT fk_ofc_produit_id 
        FOREIGN KEY (produit_id) REFERENCES produits(id) ON DELETE RESTRICT,
    CONSTRAINT fk_ofc_created_by 
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

-- OF_COMPLETED_MATERIALS: Detail table (actual materials consumed)
CREATE TABLE IF NOT EXISTS of_completed_materials (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_completed_id         BIGINT NOT NULL,
    of_id                   BIGINT,
    materiel_id             BIGINT,
    materiau_id             BIGINT,
    materiel_nom            VARCHAR(200) NOT NULL,
    materiau_nom            VARCHAR(200),
    materiel_code           VARCHAR(50),
    materiau_code           VARCHAR(50),
    unite                   VARCHAR(20),
    quantite_planifiee      DECIMAL(10,2),
    quantite_requise_bom    DECIMAL(10,2),
    quantite_consommee      DECIMAL(10,2) NOT NULL,
    quantite_consommée      DECIMAL(10,2),
    prix_unitaire           DECIMAL(10,3) NOT NULL,
    prix_unitaire_achat_ht  DECIMAL(10,3),
    montant_total           DECIMAL(12,2),
    montant_achat_ht        DECIMAL(12,2),
    tva_pourcentage         DECIMAL(5,2),
    tva_montant             DECIMAL(12,2),
    montant_achat_ttc       DECIMAL(12,2),
    quantite_dechets        DECIMAL(10,2),
    taux_rendement          DECIMAL(10,2),
    date_consommation       TIMESTAMP,
    created_by              BIGINT,
    
    CONSTRAINT fk_ofcm_of_completed 
        FOREIGN KEY (of_completed_id) REFERENCES of_completed(id) ON DELETE CASCADE
);

-- OF_COMPLETED_OPERATIONS: Detail table (actual operations/labor)
CREATE TABLE IF NOT EXISTS of_completed_operations (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_completed_id         BIGINT NOT NULL,
    of_id                   BIGINT,
    operation_id            BIGINT,
    operation_nom           VARCHAR(200) NOT NULL,
    machine_id              BIGINT,
    machine_nom             VARCHAR(200),
    operateur_id            BIGINT,
    duree_heures            DECIMAL(8,2) NOT NULL,
    duree_reelle_heures     DECIMAL(8,2),
    taux_horaire            DECIMAL(10,3) NOT NULL,
    taux_horaire_operation  DECIMAL(10,3),
    montant_total           DECIMAL(12,2),
    cout_operation_total    DECIMAL(12,2),
    created_by              BIGINT,
    
    CONSTRAINT fk_ofco_of_completed 
        FOREIGN KEY (of_completed_id) REFERENCES of_completed(id) ON DELETE CASCADE
);

-- ════════════════════════════════════════════════════════════
-- PART 3: INDEXES
-- ════════════════════════════════════════════════════════════

-- Base schema indexes
CREATE INDEX idx_of_numero ON ordres_fabrication(numero);
CREATE INDEX idx_of_status ON ordres_fabrication(statut);
CREATE INDEX idx_of_produit ON ordres_fabrication(produit_id);
CREATE INDEX idx_etape_of ON etapes_production(of_id);
CREATE INDEX idx_bom_produit ON bom(produit_id);
CREATE INDEX idx_stock_materiau ON mouvements_stock(materiau_id);

-- OF Completed indexes
CREATE INDEX idx_ofc_of_id ON of_completed(of_id);
CREATE INDEX idx_ofc_numero ON of_completed(of_numero);
CREATE INDEX idx_ofc_client ON of_completed(client_id);
CREATE INDEX idx_ofc_produit ON of_completed(produit_id);
CREATE INDEX idx_ofc_completed_at ON of_completed(completed_at);
CREATE INDEX idx_ofcm_of_completed ON of_completed_materials(of_completed_id);
CREATE INDEX idx_ofco_of_completed ON of_completed_operations(of_completed_id);

-- ════════════════════════════════════════════════════════════
-- PART 4: VIEWS
-- ════════════════════════════════════════════════════════════

-- Summary view for dashboards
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
-- PART 5: INITIAL DATA
-- ════════════════════════════════════════════════════════════

INSERT INTO operateurs (nom, prenom, specialite) VALUES
('Dupont', 'Jean', 'Soudage'),
('Robert', 'Marc', 'Pliage'),
('Lambert', 'Sofia', 'Découpage'),
('Benzara', 'Karim', 'Ponçage')
ON CONFLICT DO NOTHING;

INSERT INTO produits (code, nom) VALUES
('BA-004', 'Bracket Assembly'),
('SC-001', 'Shaft Coupling'),
('GH-002', 'Gear Housing'),
('FP-003', 'Flange Plate'),
('CS-005', 'Cam Shaft')
ON CONFLICT DO NOTHING;

INSERT INTO materiaux (code, nom, unite, stock_actuel, stock_minimum) VALUES
('MAT-001', 'Tôle Acier S235 3mm', 'm²', 3.2, 10.0),
('MAT-002', 'Fil Soudure ER70S', 'kg', 42.0, 50.0),
('MAT-003', 'Profilé Aluminium 40x40', 'm', 25.0, 8.0),
('MAT-004', 'Acier Rond Ø40', 'm', 4.5, 8.0),
('MAT-005', 'Visserie M8', 'pcs', 850, 200)
ON CONFLICT DO NOTHING;

INSERT INTO clients (nom, matricule_fiscal, adresse, ville, telephone) VALUES
('Client A SARL', '1234567890', '123 Rue de la Paix', 'Sfax', '74123456'),
('Client B Industrie', '0987654321', '456 Avenue Commerce', 'Tunis', '71234567'),
('Client C Export', '1122334455', '789 Route Industrie', 'Sousse', '73345678')
ON CONFLICT DO NOTHING;

INSERT INTO users (username, email, nom, prenom, role) VALUES
('admin', 'admin@sofem.local', 'Admin', 'System', 'admin'),
('manager', 'manager@sofem.local', 'Manager', 'Production', 'manager'),
('operator1', 'op1@sofem.local', 'Dupont', 'Jean', 'operator')
ON CONFLICT DO NOTHING;

-- ════════════════════════════════════════════════════════════
-- VERIFICATION QUERIES (Run these separately to verify setup)
-- ════════════════════════════════════════════════════════════

-- List all tables:
-- SELECT table_name FROM information_schema.tables 
-- WHERE table_schema = 'public' 
-- ORDER BY table_name;

-- Expected tables:
-- bom
-- clients
-- etapes_production
-- materiaux
-- mouvements_stock
-- of_completed
-- of_completed_materials
-- of_completed_operations
-- operateurs
-- ordres_fabrication
-- users
-- v_of_completed_summary (view)

-- Check if tables have data:
-- SELECT 'operateurs' as table_name, COUNT(*) as count FROM operateurs
-- UNION ALL SELECT 'produits', COUNT(*) FROM produits
-- UNION ALL SELECT 'clients', COUNT(*) FROM clients
-- UNION ALL SELECT 'users', COUNT(*) FROM users;

-- ════════════════════════════════════════════════════════════
-- SUCCESS! All tables and views created.
-- ════════════════════════════════════════════════════════════
