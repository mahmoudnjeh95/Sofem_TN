-- ============================================
-- SOFEM MES — Schema PostgreSQL 14
-- Converted from MySQL for Neon
-- ============================================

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
    nom VARCHAR(200) NOT NULL,
    matricule_fiscal VARCHAR(50),
    adresse VARCHAR(500),
    ville VARCHAR(100),
    telephone VARCHAR(20),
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

-- ============================================
-- INDEXES
-- ============================================
CREATE INDEX idx_of_numero ON ordres_fabrication(numero);
CREATE INDEX idx_of_status ON ordres_fabrication(statut);
CREATE INDEX idx_of_produit ON ordres_fabrication(produit_id);
CREATE INDEX idx_etape_of ON etapes_production(of_id);
CREATE INDEX idx_bom_produit ON bom(produit_id);
CREATE INDEX idx_stock_materiau ON mouvements_stock(materiau_id);

-- ============================================
-- INITIAL DATA
-- ============================================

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

-- Sample orders (commented out - add as needed)
-- INSERT INTO ordres_fabrication (numero, produit_id, quantite, priorite, statut, operateur_id, date_echeance) VALUES
-- ('OF-2025-042', 1, 50, 'URGENT', 'IN_PROGRESS', 1, '2025-02-28'),
-- ('OF-2025-041', 2, 120, 'NORMAL', 'IN_PROGRESS', 2, '2025-03-05');

-- ════════════════════════════════════════════════════════════
-- VERIFICATION QUERIES
-- ════════════════════════════════════════════════════════════

-- List all tables:
-- SELECT table_name FROM information_schema.tables 
-- WHERE table_schema = 'public' 
-- ORDER BY table_name;

-- Count records in each table:
-- SELECT 'operateurs' as table_name, COUNT(*) as count FROM operateurs
-- UNION ALL SELECT 'produits', COUNT(*) FROM produits
-- UNION ALL SELECT 'materiaux', COUNT(*) FROM materiaux
-- UNION ALL SELECT 'clients', COUNT(*) FROM clients
-- UNION ALL SELECT 'users', COUNT(*) FROM users
-- UNION ALL SELECT 'ordres_fabrication', COUNT(*) FROM ordres_fabrication;

-- ════════════════════════════════════════════════════════════
