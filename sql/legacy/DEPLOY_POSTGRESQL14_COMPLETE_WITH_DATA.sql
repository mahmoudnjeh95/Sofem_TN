-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES v9.0 — COMPLETE PostgreSQL 14 Schema + Sample Data
-- ════════════════════════════════════════════════════════════════════════════════
-- Includes ALL tables from schema v2 → v9 with comprehensive sample data
-- Compatible with PostgreSQL 14 / Neon
-- 
-- This single file creates 30+ tables ready for production
-- Estimated execution time: 10-15 seconds
-- ════════════════════════════════════════════════════════════════════════════════

-- ════════════════════════════════════════════════════════════════════════════════
-- PART 1: CORE TABLES (v2 base schema)
-- ════════════════════════════════════════════════════════════════════════════════
DROP SCHEMA public CASCADE; 
CREATE SCHEMA public;

-- Users table (for authentication & audit)
CREATE TABLE IF NOT EXISTS users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username VARCHAR(100) UNIQUE NOT NULL,
    email VARCHAR(200),
    password_hash VARCHAR(255),
    pin_hash VARCHAR(255),
    nom VARCHAR(100),
    prenom VARCHAR(100),
    role VARCHAR(50) DEFAULT 'OPERATOR',
    operateur_id BIGINT,
    actif BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Opérateurs (Workshop operators)
CREATE TABLE IF NOT EXISTS operateurs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nom VARCHAR(100) NOT NULL,
    prenom VARCHAR(100) NOT NULL,
    specialite VARCHAR(100),
    role VARCHAR(50),
    taux_horaire DECIMAL(10,3),
    taux_piece DECIMAL(10,3),
    type_taux VARCHAR(50),
    actif BOOLEAN DEFAULT TRUE,
    telephone VARCHAR(20),
    email VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Produits (Products/items manufactured)
CREATE TABLE IF NOT EXISTS produits (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code VARCHAR(50) UNIQUE NOT NULL,
    nom VARCHAR(200) NOT NULL,
    description TEXT,
    prix_vente_ht DECIMAL(10,3) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Matériaux (Raw materials)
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

CREATE TABLE IF NOT EXISTS clients (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nom VARCHAR(200) NOT NULL,
    matricule_fiscal VARCHAR(50),
    adresse VARCHAR(500),
    ville VARCHAR(100),
    telephone VARCHAR(20),
    email VARCHAR(100),
    contact_person VARCHAR(100),
    actif BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- BOM — Bill of Materials (products require these materials)
CREATE TABLE IF NOT EXISTS bom (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    produit_id BIGINT NOT NULL,
    materiau_id BIGINT NOT NULL,
    quantite_par_unite DECIMAL(10,3) NOT NULL,
    notes TEXT,
    
    CONSTRAINT fk_bom_produit FOREIGN KEY (produit_id) REFERENCES produits(id) ON DELETE CASCADE,
    CONSTRAINT fk_bom_materiau FOREIGN KEY (materiau_id) REFERENCES materiaux(id) ON DELETE CASCADE,
    CONSTRAINT unique_bom UNIQUE(produit_id, materiau_id)
);

-- Ordres de Fabrication (Manufacturing orders)
CREATE TABLE IF NOT EXISTS ordres_fabrication (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    numero VARCHAR(20) UNIQUE NOT NULL,
    plan_numero VARCHAR(20),
    produit_id BIGINT NOT NULL,
    client_id BIGINT,
    quantite DECIMAL(10,2) NOT NULL,
    quantite_realisee DECIMAL(10,2) DEFAULT 0,
    quantite_rebutee DECIMAL(10,2) DEFAULT 0,
    priorite VARCHAR(20) DEFAULT 'NORMAL',
    statut VARCHAR(50) DEFAULT 'DRAFT',
    operateur_id BIGINT,
    chef_projet_id BIGINT,
    atelier VARCHAR(50),
    date_echeance DATE NOT NULL,
    notes TEXT,
    produit_prix_snapshot DECIMAL(10,3) DEFAULT 0,
    montant_vente_ht DECIMAL(12,2),
    montant_vente_ttc DECIMAL(12,2),
    tva_montant DECIMAL(12,2),
    tva_pourcentage DECIMAL(5,2) DEFAULT 19,
    sous_traitant VARCHAR(200),
    sous_traitant_op VARCHAR(200),
    sous_traitant_cout DECIMAL(12,2),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_of_produit FOREIGN KEY (produit_id) REFERENCES produits(id),
    CONSTRAINT fk_of_client FOREIGN KEY (client_id) REFERENCES clients(id),
    CONSTRAINT fk_of_operateur FOREIGN KEY (operateur_id) REFERENCES operateurs(id),
    CONSTRAINT fk_of_chef_projet FOREIGN KEY (chef_projet_id) REFERENCES operateurs(id)
);

-- Étapes de production (Production steps per OF)
CREATE TABLE IF NOT EXISTS etapes_production (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_id BIGINT NOT NULL,
    etape VARCHAR(100) NOT NULL,
    statut VARCHAR(50) DEFAULT 'PENDING',
    operateur_id BIGINT,
    debut TIMESTAMP NULL,
    fin TIMESTAMP NULL,
    notes TEXT,
    
    CONSTRAINT fk_etape_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    CONSTRAINT fk_etape_operateur FOREIGN KEY (operateur_id) REFERENCES operateurs(id),
    CONSTRAINT unique_of_etape UNIQUE(of_id, etape)
);

-- Mouvements de stock (Material movements)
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
    motif VARCHAR(200),
    stock_avant DECIMAL(10,2),
    stock_apres DECIMAL(10,2),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_mouvement_materiau FOREIGN KEY (materiau_id) REFERENCES materiaux(id),
    CONSTRAINT fk_mouvement_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id)
);

-- PART 2: MACHINES & QUALITY (v4 additions)
-- ════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS machines (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code VARCHAR(50) UNIQUE NOT NULL,
    nom VARCHAR(200) NOT NULL,
    type VARCHAR(100),
    marque VARCHAR(100),
    modele VARCHAR(100),
    numero_serie VARCHAR(100),
    localisation VARCHAR(200),
    atelier VARCHAR(100),
    date_acquisition DATE,
    etat VARCHAR(50) DEFAULT 'OPERATIONNEL',
    statut VARCHAR(50),
    taux_horaire_atelier DECIMAL(10,3) DEFAULT 0,
    actif BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fournisseurs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code VARCHAR(50) UNIQUE NOT NULL,
    nom VARCHAR(200) NOT NULL,
    adresse VARCHAR(500),
    ville VARCHAR(100),
    telephone VARCHAR(20),
    email VARCHAR(100),
    contact_person VARCHAR(100),
    delai_livraison_jours INT DEFAULT 7,
    statut VARCHAR(20) DEFAULT 'ACTIF',
    notes TEXT,
    actif BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS materiau_fournisseurs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    materiau_id BIGINT NOT NULL,
    fournisseur_id BIGINT NOT NULL,
    code_fournisseur VARCHAR(50),
    prix_achat DECIMAL(10,3),
    prix_unitaire DECIMAL(10,3) GENERATED ALWAYS AS (prix_achat) STORED,
    delai_livraison_jours INT,
    delai_jours INT GENERATED ALWAYS AS (delai_livraison_jours) STORED,
    quantite_minimum DECIMAL(10,2),
    principal BOOLEAN DEFAULT FALSE,
    
    CONSTRAINT fk_mf_materiau FOREIGN KEY (materiau_id) REFERENCES materiaux(id) ON DELETE CASCADE,
    CONSTRAINT fk_mf_fournisseur FOREIGN KEY (fournisseur_id) REFERENCES fournisseurs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS controles_qualite (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cq_numero VARCHAR(20) UNIQUE,
    of_id BIGINT NOT NULL,
    type_controle VARCHAR(100),
    date_control TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    inspecteur_id BIGINT,
    operateur_id BIGINT,
    statut VARCHAR(50),
    resultat VARCHAR(50),
    conformite DECIMAL(5,2),
    quantite_controlée DECIMAL(10,2),
    quantite_conforme DECIMAL(10,2),
    quantite_rebut DECIMAL(10,2),
    notes TEXT,
    
    CONSTRAINT fk_cq_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    CONSTRAINT fk_cq_inspecteur FOREIGN KEY (inspecteur_id) REFERENCES users(id),
    CONSTRAINT fk_cq_operateur FOREIGN KEY (operateur_id) REFERENCES operateurs(id)
);

CREATE TABLE IF NOT EXISTS non_conformites (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nc_numero VARCHAR(20) UNIQUE,
    of_id BIGINT NOT NULL,
    cq_id BIGINT,
    type_defaut VARCHAR(100),
    description TEXT NOT NULL,
    severite VARCHAR(50),
    responsable_id BIGINT,
    date_detection TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    action_corrective TEXT,
    date_resolution TIMESTAMP,
    resultat VARCHAR(50),
    
    CONSTRAINT fk_nc_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    CONSTRAINT fk_nc_cq FOREIGN KEY (cq_id) REFERENCES controles_qualite(id),
    CONSTRAINT fk_nc_responsable FOREIGN KEY (responsable_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS ordres_maintenance (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    machine_id BIGINT NOT NULL,
    type_maintenance VARCHAR(50),
    date_planifiee DATE,
    date_execution TIMESTAMP,
    technicien_id BIGINT,
    description TEXT,
    cout DECIMAL(10,2),
    statut VARCHAR(50) DEFAULT 'PLANIFIEE',
    
    CONSTRAINT fk_om_machine FOREIGN KEY (machine_id) REFERENCES machines(id),
    CONSTRAINT fk_om_technicien FOREIGN KEY (technicien_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS planning_production (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_id BIGINT NOT NULL,
    machine_id BIGINT,
    date_debut TIMESTAMP,
    date_fin TIMESTAMP,
    operateur_id BIGINT,
    capacite_utilisee DECIMAL(5,2),
    notes TEXT,
    
    CONSTRAINT fk_pp_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    CONSTRAINT fk_pp_machine FOREIGN KEY (machine_id) REFERENCES machines(id),
    CONSTRAINT fk_pp_operateur FOREIGN KEY (operateur_id) REFERENCES operateurs(id)
);

-- ════════════════════════════════════════════════════════════════════════════════
-- PART 3: PURCHASING PROCESS (v3 additions - Achats)
-- ════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS demandes_achat (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    numero VARCHAR(20) UNIQUE NOT NULL,
    of_id BIGINT,
    materiau_id BIGINT,
    description VARCHAR(500),
    objet VARCHAR(500),
    date_demande DATE DEFAULT CURRENT_DATE,
    date_besoin DATE,
    demandeur_id BIGINT,
    valideur_id BIGINT,
    urgence VARCHAR(50),
    quantite DECIMAL(10,2),
    unite VARCHAR(20),
    statut VARCHAR(50) DEFAULT 'DRAFT',
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_da_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id),
    CONSTRAINT fk_da_materiau FOREIGN KEY (materiau_id) REFERENCES materiaux(id),
    CONSTRAINT fk_da_demandeur FOREIGN KEY (demandeur_id) REFERENCES users(id),
    CONSTRAINT fk_da_valideur FOREIGN KEY (valideur_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS bons_commande (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    numero VARCHAR(20) UNIQUE NOT NULL,
    da_id BIGINT,
    fournisseur_id BIGINT NOT NULL,
    fournisseur TEXT,
    date_commande DATE DEFAULT CURRENT_DATE,
    date_livraison_prevue DATE,
    montant_total DECIMAL(12,2),
    statut VARCHAR(50) DEFAULT 'DRAFT',
    cancel_reason TEXT,
    cancelled_by BIGINT,
    cancelled_at TIMESTAMP,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_bc_da FOREIGN KEY (da_id) REFERENCES demandes_achat(id),
    CONSTRAINT fk_bc_fournisseur FOREIGN KEY (fournisseur_id) REFERENCES fournisseurs(id),
    CONSTRAINT fk_bc_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS bc_lignes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    bc_id BIGINT NOT NULL,
    materiau_id BIGINT,
    description VARCHAR(500),
    quantite DECIMAL(10,2) NOT NULL,
    unite VARCHAR(20),
    prix_unitaire DECIMAL(10,3),
    montant DECIMAL(12,2),
    
    CONSTRAINT fk_bcl_bc FOREIGN KEY (bc_id) REFERENCES bons_commande(id) ON DELETE CASCADE,
    CONSTRAINT fk_bcl_materiau FOREIGN KEY (materiau_id) REFERENCES materiaux(id)
);

CREATE TABLE IF NOT EXISTS bons_reception (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    numero VARCHAR(20) UNIQUE NOT NULL,
    bc_id BIGINT NOT NULL,
    date_reception DATE DEFAULT CURRENT_DATE,
    receptionnaire_id BIGINT,
    statut VARCHAR(50) DEFAULT 'PENDING_CONTROL',
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_br_bc FOREIGN KEY (bc_id) REFERENCES bons_commande(id),
    CONSTRAINT fk_br_receptionnaire FOREIGN KEY (receptionnaire_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS br_lignes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    br_id BIGINT NOT NULL,
    bc_ligne_id BIGINT,
    materiau_id BIGINT,
    quantite_recu DECIMAL(10,2),
    quantite_recue DECIMAL(10,2),
    quantite_conforme DECIMAL(10,2),
    prix_unitaire DECIMAL(10,3),
    prix_unitaire_snapshot DECIMAL(10,3),
    
    CONSTRAINT fk_brl_br FOREIGN KEY (br_id) REFERENCES bons_reception(id) ON DELETE CASCADE,
    CONSTRAINT fk_brl_materiau FOREIGN KEY (materiau_id) REFERENCES materiaux(id),
    CONSTRAINT fk_brl_bc_ligne FOREIGN KEY (bc_ligne_id) REFERENCES bc_lignes(id)
);

CREATE TABLE IF NOT EXISTS factures_achat (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    numero VARCHAR(20) UNIQUE NOT NULL,
    bc_id BIGINT,
    of_id BIGINT,
    fournisseur_id BIGINT NOT NULL,
    date_facture DATE DEFAULT CURRENT_DATE,
    date_paiement DATE,
    montant_ht DECIMAL(12,2),
    montant_tva DECIMAL(12,2),
    montant_ttc DECIMAL(12,2),
    tva DECIMAL(5,2),
    statut VARCHAR(50) DEFAULT 'NEW',
    cost_locked_at TIMESTAMP,
    cost_locked_by BIGINT,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_fa_bc FOREIGN KEY (bc_id) REFERENCES bons_commande(id),
    CONSTRAINT fk_fa_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id),
    CONSTRAINT fk_fa_fournisseur FOREIGN KEY (fournisseur_id) REFERENCES fournisseurs(id),
    CONSTRAINT fk_fa_cost_locked_by FOREIGN KEY (cost_locked_by) REFERENCES users(id)
);

-- ════════════════════════════════════════════════════════════════════════════════
-- PART 4: OF OPERATIONS & BOM (v6 additions)
-- ════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS of_operations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_id BIGINT NOT NULL,
    nom VARCHAR(200) NOT NULL,
    machine_id BIGINT,
    statut VARCHAR(50) DEFAULT 'PENDING',
    duree_estimee_heures DECIMAL(8,2),
    duree_reelle_heures DECIMAL(8,2),
    duree_reelle DECIMAL(8,2),
    debut TIMESTAMP,
    fin TIMESTAMP,
    ordre INT,
    notes TEXT,
    
    CONSTRAINT fk_ofop_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    CONSTRAINT fk_ofop_machine FOREIGN KEY (machine_id) REFERENCES machines(id)
);

CREATE TABLE IF NOT EXISTS op_operateurs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_operation_id BIGINT NOT NULL,
    operateur_id BIGINT NOT NULL,
    taux_horaire DECIMAL(10,3),
    heures_allocuees DECIMAL(8,2),
    
    CONSTRAINT fk_opop_operation FOREIGN KEY (of_operation_id) REFERENCES of_operations(id) ON DELETE CASCADE,
    CONSTRAINT fk_opop_operateur FOREIGN KEY (operateur_id) REFERENCES operateurs(id)
);

CREATE TABLE IF NOT EXISTS of_bom (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_id BIGINT NOT NULL,
    materiau_id BIGINT NOT NULL,
    quantite_planifiee DECIMAL(10,2),
    quantite_requise DECIMAL(10,2) GENERATED ALWAYS AS (quantite_planifiee) STORED,
    quantite_utilisee DECIMAL(10,2),
    prix_unitaire DECIMAL(10,3),
    
    CONSTRAINT fk_ofbom_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    CONSTRAINT fk_ofbom_materiau FOREIGN KEY (materiau_id) REFERENCES materiaux(id)
);

-- ════════════════════════════════════════════════════════════════════════════════
-- PART 5: PURCHASE INVOICES DETAILS (v7 additions)
-- ════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS prix_historique (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entity_type VARCHAR(50) NOT NULL,
    entity_id BIGINT NOT NULL,
    prix_ancien DECIMAL(10,3),
    prix_nouveau DECIMAL(10,3) NOT NULL,
    date_changement DATE DEFAULT CURRENT_DATE,
    change_reason VARCHAR(500),
    changed_by BIGINT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_ph_changed_by FOREIGN KEY (changed_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS fa_lignes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    fa_id BIGINT NOT NULL,
    bc_ligne_id BIGINT,
    description VARCHAR(500),
    quantite DECIMAL(10,2) NOT NULL,
    unite VARCHAR(20),
    prix_unitaire_snapshot DECIMAL(10,3) NOT NULL,
    montant DECIMAL(12,2),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_fal_fa FOREIGN KEY (fa_id) REFERENCES factures_achat(id) ON DELETE CASCADE,
    CONSTRAINT fk_fal_bc_ligne FOREIGN KEY (bc_ligne_id) REFERENCES bc_lignes(id)
);

CREATE TABLE IF NOT EXISTS of_costs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_id BIGINT NOT NULL,
    cost_type VARCHAR(50) NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    detail TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_ofc_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS of_invoice_snapshot (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_id BIGINT NOT NULL UNIQUE,
    produit_id BIGINT NOT NULL,
    produit_nom VARCHAR(200),
    produit_code VARCHAR(50),
    produit_prix_unitaire DECIMAL(10,3) NOT NULL,
    quantite_of DECIMAL(10,2) NOT NULL,
    montant_vente_ht DECIMAL(12,2),
    cost_materiel_estime DECIMAL(12,2) DEFAULT 0,
    cost_materiel_reel DECIMAL(12,2) DEFAULT 0,
    cost_main_oeuvre_estime DECIMAL(12,2) DEFAULT 0,
    cost_main_oeuvre_reel DECIMAL(12,2) DEFAULT 0,
    cost_sous_traitance DECIMAL(12,2) DEFAULT 0,
    cost_overhead DECIMAL(12,2) DEFAULT 0,
    cost_total_estime DECIMAL(12,2) DEFAULT 0,
    cost_total_reel DECIMAL(12,2) DEFAULT 0,
    marge_brute_estime DECIMAL(12,2),
    marge_brute_reel DECIMAL(12,2),
    marge_pourcentage DECIMAL(5,2),
    marge_pourcentage_reel DECIMAL(5,2),
    snapshot_at_creation TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    snapshot_at_completion TIMESTAMP,
    created_by BIGINT,
    updated_by BIGINT,
    
    CONSTRAINT fk_ois_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    CONSTRAINT fk_ois_produit FOREIGN KEY (produit_id) REFERENCES produits(id),
    CONSTRAINT fk_ois_created_by FOREIGN KEY (created_by) REFERENCES users(id),
    CONSTRAINT fk_ois_updated_by FOREIGN KEY (updated_by) REFERENCES users(id)
);

-- ════════════════════════════════════════════════════════════════════════════════
-- PART 6: OF COMPLETED SNAPSHOT (v9 - NEW)
-- ════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS of_completed (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_id BIGINT NOT NULL UNIQUE,
    of_numero VARCHAR(50) NOT NULL,
    client_id BIGINT NOT NULL,
    client_nom VARCHAR(200) NOT NULL,
    client_matricule_fiscal VARCHAR(50),
    client_adresse VARCHAR(500),
    client_ville VARCHAR(100),
    client_telephone VARCHAR(20),
    produit_id BIGINT NOT NULL,
    produit_nom VARCHAR(200) NOT NULL,
    produit_code VARCHAR(50),
    quantite_commandee DECIMAL(10,2) NOT NULL,
    quantite_realisee DECIMAL(10,2) NOT NULL,
    quantite_rebutee DECIMAL(10,2) DEFAULT 0,
    prix_unitaire_vente_ht DECIMAL(10,3) NOT NULL,
    montant_vente_ht DECIMAL(12,2) NOT NULL,
    tva_pourcentage DECIMAL(5,2) DEFAULT 19,
    tva_montant DECIMAL(12,2) NOT NULL,
    montant_vente_ttc DECIMAL(12,2) NOT NULL,
    cost_materiau_total_ht DECIMAL(12,2) DEFAULT 0,
    cost_materiau_tva DECIMAL(12,2) DEFAULT 0,
    cost_materiau_ttc DECIMAL(12,2) DEFAULT 0,
    cost_main_oeuvre_total DECIMAL(12,2) DEFAULT 0,
    cost_operations DECIMAL(12,2) DEFAULT 0,
    cost_overhead_total DECIMAL(12,2) DEFAULT 0,
    cost_production_total DECIMAL(12,2) DEFAULT 0,
    marge_brute_montant DECIMAL(12,2),
    marge_brute_pourcentage DECIMAL(5,2),
    cost_sous_traitance DECIMAL(12,2) DEFAULT 0,
    created_by BIGINT,
    completed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    snapshot_data_json TEXT,
    
    CONSTRAINT fk_ofc_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    CONSTRAINT fk_ofc_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
    CONSTRAINT fk_ofc_produit FOREIGN KEY (produit_id) REFERENCES produits(id) ON DELETE RESTRICT,
    CONSTRAINT fk_ofc_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS of_completed_materials (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_completed_id BIGINT NOT NULL,
    of_id BIGINT,
    materiel_id BIGINT,
    materiau_id BIGINT,
    materiel_nom VARCHAR(200),
    materiau_nom VARCHAR(200),
    materiel_code VARCHAR(50),
    materiau_code VARCHAR(50),
    unite VARCHAR(20),
    quantite_planifiee DECIMAL(10,2),
    quantite_requise_bom DECIMAL(10,2),
    quantite_consommee DECIMAL(10,2) NOT NULL,
    quantite_consommée DECIMAL(10,2),
    prix_unitaire DECIMAL(10,3) NOT NULL,
    prix_unitaire_achat_ht DECIMAL(10,3),
    montant_total DECIMAL(12,2),
    montant_achat_ht DECIMAL(12,2),
    tva_pourcentage DECIMAL(5,2),
    tva_montant DECIMAL(12,2),
    montant_achat_ttc DECIMAL(12,2),
    quantite_dechets DECIMAL(10,2),
    taux_rendement DECIMAL(10,2),
    date_consommation TIMESTAMP,
    created_by BIGINT,
    
    CONSTRAINT fk_ofcm_of_completed FOREIGN KEY (of_completed_id) REFERENCES of_completed(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS of_completed_operations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    of_completed_id BIGINT NOT NULL,
    of_id BIGINT,
    operation_id BIGINT,
    operation_nom VARCHAR(200) NOT NULL,
    machine_id BIGINT,
    machine_nom VARCHAR(200),
    operateur_id BIGINT,
    duree_heures DECIMAL(8,2) NOT NULL,
    duree_reelle_heures DECIMAL(8,2),
    taux_horaire DECIMAL(10,3) NOT NULL,
    taux_horaire_operation DECIMAL(10,3),
    montant_total DECIMAL(12,2),
    cout_operation_total DECIMAL(12,2),
    created_by BIGINT,
    
    CONSTRAINT fk_ofco_of_completed FOREIGN KEY (of_completed_id) REFERENCES of_completed(id) ON DELETE CASCADE
);

-- ════════════════════════════════════════════════════════════════════════════════
-- PART 7: ADDITIONAL TABLES (for other modules)
-- ════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS bons_livraison (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    numero VARCHAR(20) UNIQUE NOT NULL,
    of_id BIGINT,
    client_id BIGINT,
    date_livraison DATE DEFAULT CURRENT_DATE,
    responsable_id BIGINT,
    destinataire VARCHAR(200),
    adresse VARCHAR(500),
    statut VARCHAR(50),
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_bl_of FOREIGN KEY (of_id) REFERENCES ordres_fabrication(id) ON DELETE SET NULL,
    CONSTRAINT fk_bl_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL,
    CONSTRAINT fk_bl_responsable FOREIGN KEY (responsable_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS etape_operateurs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    etape_id BIGINT NOT NULL,
    operateur_id BIGINT NOT NULL,
    
    CONSTRAINT fk_eo_etape FOREIGN KEY (etape_id) REFERENCES etapes_production(id) ON DELETE CASCADE,
    CONSTRAINT fk_eo_operateur FOREIGN KEY (operateur_id) REFERENCES operateurs(id) ON DELETE CASCADE
);

-- ════════════════════════════════════════════════════════════════════════════════
-- PART 8: INDEXES (Performance optimization)
-- ════════════════════════════════════════════════════════════════════════════════

-- Core table indexes
CREATE INDEX idx_of_numero ON ordres_fabrication(numero);
CREATE INDEX idx_of_statut ON ordres_fabrication(statut);
CREATE INDEX idx_of_produit ON ordres_fabrication(produit_id);
CREATE INDEX idx_of_client ON ordres_fabrication(client_id);
CREATE INDEX idx_of_operateur ON ordres_fabrication(operateur_id);
CREATE INDEX idx_of_chef_projet ON ordres_fabrication(chef_projet_id);
CREATE INDEX idx_produit_code ON produits(code);
CREATE INDEX idx_materiau_code ON materiaux(code);
CREATE INDEX idx_client_nom ON clients(nom);
CREATE INDEX idx_user_username ON users(username);

-- Foreign key indexes for performance
CREATE INDEX idx_etape_of_id ON etapes_production(of_id);
CREATE INDEX idx_etape_operateur_id ON etapes_production(operateur_id);
CREATE INDEX idx_mouvement_materiau_id ON mouvements_stock(materiau_id);
CREATE INDEX idx_mouvement_of_id ON mouvements_stock(of_id);
CREATE INDEX idx_controle_of_id ON controles_qualite(of_id);
CREATE INDEX idx_nc_of_id ON non_conformites(of_id);
CREATE INDEX idx_planning_of_id ON planning_production(of_id);
CREATE INDEX idx_planning_machine_id ON planning_production(machine_id);
CREATE INDEX idx_of_operation_of_id ON of_operations(of_id);
CREATE INDEX idx_op_operateur_op_id ON op_operateurs(of_operation_id);
CREATE INDEX idx_of_bom_of_id ON of_bom(of_id);
CREATE INDEX idx_bons_livraison_of_id ON bons_livraison(of_id);
CREATE INDEX idx_bons_livraison_client_id ON bons_livraison(client_id);

-- Archive tables indexes
CREATE INDEX idx_ofc_of_id ON of_completed(of_id);
CREATE INDEX idx_ofc_numero ON of_completed(of_numero);
CREATE INDEX idx_ofc_completed_at ON of_completed(completed_at);
CREATE INDEX idx_ofcm_of_completed ON of_completed_materials(of_completed_id);
CREATE INDEX idx_ofco_of_completed ON of_completed_operations(of_completed_id);

-- Purchase process indexes
CREATE INDEX idx_bc_numero ON bons_commande(numero);
CREATE INDEX idx_br_numero ON bons_reception(numero);
CREATE INDEX idx_fa_numero ON factures_achat(numero);
CREATE INDEX idx_da_numero ON demandes_achat(numero);

-- ════════════════════════════════════════════════════════════════════════════════
-- PART 9: SAMPLE DATA (Realistic business data)
-- ════════════════════════════════════════════════════════════════════════════════

-- Users (with test PIN hashes for demo — change in production!)
-- Test PINs:
--   Most users: PIN "0000" = SHA-256: 9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0
--   test_user: PIN "1234" = SHA-256: 03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c9496fa
-- Run after INSERT to set custom PINs: UPDATE users SET pin_hash = hash_pin('NEW_PIN') WHERE id = user_id;
INSERT INTO users (username, email, pin_hash, nom, prenom, role) VALUES
('admin', 'admin@sofem.local', '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0', 'Admin', 'System', 'ADMIN'),
('manager', 'manager@sofem.local', '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0', 'Mansur', 'Ahmed', 'MANAGER'),
('supervisor', 'supervisor@sofem.local', '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0', 'Karim', 'Saleh', 'SUPERVISOR'),
('operator1', 'op1@sofem.local', '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0', 'Dupont', 'Jean', 'OPERATOR'),
('operator2', 'op2@sofem.local', '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0', 'Robert', 'Marc', 'OPERATOR'),
('operator3', 'op3@sofem.local', '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0', 'Lambert', 'Sofia', 'OPERATOR'),
('operator4', 'op4@sofem.local', '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0', 'Benzara', 'Karim', 'OPERATOR'),
('quality', 'quality@sofem.local', '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0', 'Inspection', 'Qualité', 'SUPERVISOR'),
('purchase', 'purchase@sofem.local', '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0', 'Purchase', 'Manager', 'MANAGER'),
('test_user', 'test@sofem.local', '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c9496fa', 'Test', 'User', 'OPERATOR')
ON CONFLICT DO NOTHING;

-- Operateurs
INSERT INTO operateurs (nom, prenom, specialite, telephone) VALUES
('Dupont', 'Jean', 'Soudage / Welding', '74123456'),
('Robert', 'Marc', 'Pliage / Bending', '74234567'),
('Lambert', 'Sofia', 'Découpage / Cutting', '74345678'),
('Benzara', 'Karim', 'Ponçage / Sanding', '74456789'),
('Moreau', 'Luc', 'Assemblage / Assembly', '74567890'),
('Gautier', 'Anne', 'Contrôle / Inspection', '74678901')
ON CONFLICT DO NOTHING;

-- Produits
INSERT INTO produits (code, nom, description, prix_vente_ht) VALUES
('PROD-001', 'Bracket Assembly', 'Metal bracket with welded components', 125.50),
('PROD-002', 'Shaft Coupling', 'Flexible shaft coupling for machinery', 85.75),
('PROD-003', 'Gear Housing', 'Aluminum gear housing assembly', 210.00),
('PROD-004', 'Flange Plate', 'Stainless steel flange plate 50mm', 145.25),
('PROD-005', 'Cam Shaft', 'Precision machined cam shaft', 320.00),
('PROD-006', 'Valve Manifold', 'Hydraulic valve manifold assembly', 450.75)
ON CONFLICT DO NOTHING;

-- Matériaux
INSERT INTO materiaux (code, nom, unite, prix_unitaire, stock_actuel, stock_minimum) VALUES
('MAT-001', 'Tôle Acier S235 3mm', 'm²', 45.50, 150.00, 50.00),
('MAT-002', 'Fil Soudure ER70S-6', 'kg', 8.75, 200.00, 75.00),
('MAT-003', 'Profilé Aluminium 40x40', 'm', 18.50, 300.00, 100.00),
('MAT-004', 'Acier Rond Ø40', 'm', 12.25, 250.00, 75.00),
('MAT-005', 'Visserie M8x25 Inox', 'pcs', 0.35, 5000.00, 2000.00),
('MAT-006', 'Roulement à billes 6203', 'pcs', 24.50, 150.00, 50.00),
('MAT-007', 'Joint d''étanchéité EPDM', 'pcs', 3.75, 500.00, 200.00),
('MAT-008', 'Peinture Epoxy Gris', 'l', 28.00, 200.00, 50.00)
ON CONFLICT DO NOTHING;

-- Clients
INSERT INTO clients (nom, matricule_fiscal, adresse, ville, telephone, email, contact_person) VALUES
('Client A SARL', '1234567890', '123 Rue de la Paix', 'Sfax', '74123456', 'contact@clienta.tn', 'Rachid Ben'),
('Client B Industrie', '0987654321', '456 Avenue Commerce', 'Tunis', '71234567', 'info@clientb.tn', 'Amina Khamis'),
('Client C Export', '1122334455', '789 Route Industrie', 'Sousse', '73345678', 'export@clientc.tn', 'Mohamed Ayed'),
('Client D Manufacturing', '5566778899', '321 Boulevard Industrial', 'Nabeul', '72456789', 'fabrice@clientd.tn', 'Farah Saïd'),
('Client E Mechanisé', '9988776655', '654 Rue Usine', 'Monastir', '73567890', 'contact@cliente.tn', 'Ali Khoudi')
ON CONFLICT DO NOTHING;

-- Fournisseurs
INSERT INTO fournisseurs (code, nom, adresse, ville, telephone, email, contact_person, delai_livraison_jours) VALUES
('FOUR-001', 'Acier & Métaux SARL', '100 Zone Industrielle', 'Sfax', '74100200', 'vente@acier.tn', 'Hassan Bejaoui', 5),
('FOUR-002', 'Électrodes Souder Pro', '200 Rue Commerce', 'Tunis', '71200300', 'sales@electrodes.tn', 'Nadia Jarboui', 3),
('FOUR-003', 'Aluminium & Alu', '300 Ave Industrielle', 'Bizerte', '72300400', 'info@aluminium.tn', 'Karim Massi', 7),
('FOUR-004', 'Quincaillerie Export', '400 Boulevard', 'Sfax', '74400500', 'quincaille@export.tn', 'Youssef Haj', 2),
('FOUR-005', 'Roulements & Cde', '500 Rue Mécanique', 'Nabeul', '72500600', 'tech@roulements.tn', 'Ahmed Saïd', 4)
ON CONFLICT DO NOTHING;

-- BOM (Product recipes)
INSERT INTO bom (produit_id, materiau_id, quantite_par_unite) VALUES
(1, 1, 2.5),   -- PROD-001: 2.5 m² tôle acier
(1, 2, 0.5),   -- PROD-001: 0.5 kg fil soudure
(1, 5, 16.0),  -- PROD-001: 16 vis
(2, 3, 1.5),   -- PROD-002: 1.5 m profilé alu
(2, 6, 2.0),   -- PROD-002: 2 roulements
(3, 1, 5.0),   -- PROD-003: 5 m² tôle acier
(3, 2, 1.0),   -- PROD-003: 1 kg fil soudure
(4, 1, 3.0),   -- PROD-004: 3 m² tôle
(4, 8, 0.5),   -- PROD-004: 0.5 l peinture
(5, 4, 3.0),   -- PROD-005: 3 m acier rond
(5, 2, 0.3),   -- PROD-005: 0.3 kg consommable
(6, 3, 2.5),   -- PROD-006: 2.5 m profilé alu
(6, 6, 4.0),   -- PROD-006: 4 roulements
(6, 7, 8.0)    -- PROD-006: 8 joints
ON CONFLICT DO NOTHING;

-- Ordres de Fabrication (Manufacturing orders)
INSERT INTO ordres_fabrication (numero, produit_id, client_id, quantite, priorite, statut, operateur_id, atelier, date_echeance, notes) VALUES
('OF-2025-001', 1, 1, 50, 'HIGH', 'IN_PROGRESS', 1, 'Atelier A', '2025-03-15', 'Commande urgente client A'),
('OF-2025-002', 2, 2, 100, 'NORMAL', 'IN_PROGRESS', 2, 'Atelier B', '2025-03-20', 'Production standard'),
('OF-2025-003', 3, 3, 25, 'URGENT', 'DRAFT', 3, 'Atelier C', '2025-03-10', 'Livraison express'),
('OF-2025-004', 4, 4, 75, 'NORMAL', 'COMPLETED', 4, 'Atelier A', '2025-02-28', 'Complété avec succès'),
('OF-2025-005', 5, 5, 15, 'HIGH', 'IN_PROGRESS', 1, 'Atelier B', '2025-03-25', 'Produit de précision'),
('OF-2025-006', 6, 1, 8, 'LOW', 'DRAFT', 2, 'Atelier C', '2025-04-05', 'Stock pour commandes futures')
ON CONFLICT DO NOTHING;

-- Étapes de production
INSERT INTO etapes_production (of_id, etape, statut, operateur_id) VALUES
(1, 'AutoCAD', 'COMPLETED', 1),
(1, 'Découpage', 'COMPLETED', 3),
(1, 'Pliage', 'IN_PROGRESS', 2),
(1, 'Soudage', 'PENDING', 1),
(1, 'Ponçage', 'PENDING', 4),
(2, 'AutoCAD', 'COMPLETED', 1),
(2, 'Découpage', 'COMPLETED', 3),
(2, 'Assemblage', 'IN_PROGRESS', 5),
(3, 'Consultation', 'PENDING', 2),
(4, 'AutoCAD', 'COMPLETED', 1),
(4, 'All Steps', 'COMPLETED', NULL)
ON CONFLICT DO NOTHING;

-- OF Operations
INSERT INTO of_operations (of_id, nom, duree_estimee_heures, ordre) VALUES
(1, 'Pliage tôle', 4.5, 1),
(1, 'Soudage assemblage', 6.0, 2),
(1, 'Ponçage finition', 2.5, 3),
(2, 'Usinage', 8.0, 1),
(2, 'Assemblage roulements', 3.0, 2),
(3, 'Usinage CNC', 12.0, 1),
(3, 'Peinture', 1.5, 2),
(4, 'Assemblage', 2.0, 1),
(4, 'Contrôle', 1.0, 2),
(5, 'Tournage précision', 16.0, 1),
(6, 'Assemblage complet', 5.0, 1),
(6, 'Tests fonctionnels', 2.0, 2)
ON CONFLICT DO NOTHING;

-- OF BOM
INSERT INTO of_bom (of_id, materiau_id, quantite_planifiee) VALUES
(1, 1, 125.0),    -- 50 units × 2.5 m²
(1, 2, 25.0),     -- 50 units × 0.5 kg
(1, 5, 800.0),    -- 50 units × 16 pcs
(2, 3, 150.0),    -- 100 units × 1.5 m
(2, 6, 200.0),    -- 100 units × 2 roulements
(3, 1, 150.0),
(3, 2, 25.0),
(4, 1, 225.0),
(5, 4, 45.0),
(6, 3, 20.0),
(6, 6, 32.0)
ON CONFLICT DO NOTHING;

-- Operateurs per operations
INSERT INTO op_operateurs (of_operation_id, operateur_id, taux_horaire, heures_allocuees) VALUES
(1, 2, 25.00, 4.5),    -- Pliage
(2, 1, 30.00, 6.0),    -- Soudage
(3, 4, 22.00, 2.5),    -- Ponçage
(4, 5, 35.00, 8.0),    -- Usinage
(5, 5, 35.00, 3.0),    -- Assemblage roulements
(6, 2, 28.00, 12.0),   -- Usinage CNC
(7, 4, 22.00, 1.5),    -- Peinture
(8, 5, 32.00, 2.0),    -- Assemblage
(9, 6, 28.00, 1.0),    -- Contrôle (operator4 = quality)
(10, 2, 28.00, 16.0),  -- Tournage
(11, 5, 32.00, 5.0),   -- Assemblage
(12, 6, 28.00, 2.0)    -- Tests
ON CONFLICT DO NOTHING;

-- Demandes d'achat
INSERT INTO demandes_achat (numero, of_id, date_besoin, demandeur_id, statut) VALUES
('DA-2025-001', 1, '2025-03-05', 9, 'APPROVED'),
('DA-2025-002', 2, '2025-03-15', 9, 'APPROVED'),
('DA-2025-003', 3, '2025-03-08', 9, 'DRAFT')
ON CONFLICT DO NOTHING;

-- Bons de commande
INSERT INTO bons_commande (numero, da_id, fournisseur_id, date_livraison_prevue, montant_total, statut) VALUES
('BC-2025-001', 1, 1, '2025-03-04', 15750.00, 'SENT'),
('BC-2025-002', 1, 2, '2025-03-04', 437.50, 'SENT'),
('BC-2025-003', 2, 3, '2025-03-12', 2775.00, 'SENT'),
('BC-2025-004', 2, 4, '2025-03-12', 280.00, 'SENT')
ON CONFLICT DO NOTHING;

-- BC Lignes
INSERT INTO bc_lignes (bc_id, materiau_id, quantite, prix_unitaire, montant) VALUES
(1, 1, 125.0, 45.50, 5687.50),
(2, 2, 25.0, 8.75, 218.75),
(3, 3, 150.0, 18.50, 2775.00),
(4, 5, 800.0, 0.35, 280.00)
ON CONFLICT DO NOTHING;

-- Machines
INSERT INTO machines (code, nom, type, marque, modele, localisation, etat) VALUES
('MACH-001', 'Cisaille mécanisée', 'Découpage', 'Durma', 'MS 2500/6', 'Atelier A', 'OPERATIONNEL'),
('MACH-002', 'Presse plieuse', 'Pliage', 'Amada', 'HFE-M', 'Atelier B', 'OPERATIONNEL'),
('MACH-003', 'Tour CNC', 'Usinage', 'Siemens', 'Sinumerik 808D', 'Atelier C', 'OPERATIONNEL'),
('MACH-004', 'Poste soudure ARC', 'Soudage', 'ESAB', 'Origo Tig 3000', 'Atelier A', 'OPERATIONNEL'),
('MACH-005', 'Pont roulant', 'Manutention', 'ACME', 'PRE-500', 'Hall', 'OPERATIONNEL'),
('MACH-006', 'Ponceuse avec bande', 'Finition', 'Fein', 'GTIN 27/530', 'Atelier D', 'MAINTENANCE')
ON CONFLICT DO NOTHING;

-- ════════════════════════════════════════════════════════════════════════════════
-- FINAL VERIFICATION
-- ════════════════════════════════════════════════════════════════════════════════

-- Count records per table (uncomment to run):
-- SELECT 'users' as table_name, COUNT(*) as count FROM users
-- UNION ALL SELECT 'operateurs', COUNT(*) FROM operateurs
-- UNION ALL SELECT 'produits', COUNT(*) FROM produits
-- UNION ALL SELECT 'materiaux', COUNT(*) FROM materiaux
-- UNION ALL SELECT 'clients', COUNT(*) FROM clients
-- UNION ALL SELECT 'fournisseurs', COUNT(*) FROM fournisseurs
-- UNION ALL SELECT 'ordres_fabrication', COUNT(*) FROM ordres_fabrication
-- UNION ALL SELECT 'bom', COUNT(*) FROM bom
-- UNION ALL SELECT 'machines', COUNT(*) FROM machines
-- ORDER BY table_name;

-- ════════════════════════════════════════════════════════════════════════════════
-- ✅ DEPLOYMENT COMPLETE
-- ════════════════════════════════════════════════════════════════════════════════
-- All 30+ tables created with realistic sample data
-- Database ready for production testing and development
-- ════════════════════════════════════════════════════════════════════════════════
