-- ════════════════════════════════════════════════════════════════════════
-- 0001 baseline: the schema as it existed before schema management moved to
-- backend/migrations. DDL only; the sample/seed data of the old dump was not
-- carried over (see sql/legacy). The only rows inserted are idempotent defaults
-- (settings, operation_types, tresorerie_config: ON CONFLICT DO NOTHING).
-- Every statement is idempotent (IF NOT EXISTS / guarded DO blocks), so this
-- file is a no-op on databases that already have these tables.
-- ════════════════════════════════════════════════════════════════════════


-- ── origin: sql/legacy/DEPLOY_POSTGRESQL14_COMPLETE_WITH_DATA.sql ──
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
CREATE INDEX IF NOT EXISTS idx_of_numero ON ordres_fabrication(numero);

CREATE INDEX IF NOT EXISTS idx_of_statut ON ordres_fabrication(statut);

CREATE INDEX IF NOT EXISTS idx_of_produit ON ordres_fabrication(produit_id);

CREATE INDEX IF NOT EXISTS idx_of_client ON ordres_fabrication(client_id);

CREATE INDEX IF NOT EXISTS idx_of_operateur ON ordres_fabrication(operateur_id);

CREATE INDEX IF NOT EXISTS idx_of_chef_projet ON ordres_fabrication(chef_projet_id);

CREATE INDEX IF NOT EXISTS idx_produit_code ON produits(code);

CREATE INDEX IF NOT EXISTS idx_materiau_code ON materiaux(code);

CREATE INDEX IF NOT EXISTS idx_client_nom ON clients(nom);

CREATE INDEX IF NOT EXISTS idx_user_username ON users(username);

-- Foreign key indexes for performance
CREATE INDEX IF NOT EXISTS idx_etape_of_id ON etapes_production(of_id);

CREATE INDEX IF NOT EXISTS idx_etape_operateur_id ON etapes_production(operateur_id);

CREATE INDEX IF NOT EXISTS idx_mouvement_materiau_id ON mouvements_stock(materiau_id);

CREATE INDEX IF NOT EXISTS idx_mouvement_of_id ON mouvements_stock(of_id);

CREATE INDEX IF NOT EXISTS idx_controle_of_id ON controles_qualite(of_id);

CREATE INDEX IF NOT EXISTS idx_nc_of_id ON non_conformites(of_id);

CREATE INDEX IF NOT EXISTS idx_planning_of_id ON planning_production(of_id);

CREATE INDEX IF NOT EXISTS idx_planning_machine_id ON planning_production(machine_id);

CREATE INDEX IF NOT EXISTS idx_of_operation_of_id ON of_operations(of_id);

CREATE INDEX IF NOT EXISTS idx_op_operateur_op_id ON op_operateurs(of_operation_id);

CREATE INDEX IF NOT EXISTS idx_of_bom_of_id ON of_bom(of_id);

CREATE INDEX IF NOT EXISTS idx_bons_livraison_of_id ON bons_livraison(of_id);

CREATE INDEX IF NOT EXISTS idx_bons_livraison_client_id ON bons_livraison(client_id);

-- Archive tables indexes
CREATE INDEX IF NOT EXISTS idx_ofc_of_id ON of_completed(of_id);

CREATE INDEX IF NOT EXISTS idx_ofc_numero ON of_completed(of_numero);

CREATE INDEX IF NOT EXISTS idx_ofc_completed_at ON of_completed(completed_at);

CREATE INDEX IF NOT EXISTS idx_ofcm_of_completed ON of_completed_materials(of_completed_id);

CREATE INDEX IF NOT EXISTS idx_ofco_of_completed ON of_completed_operations(of_completed_id);

-- Purchase process indexes
CREATE INDEX IF NOT EXISTS idx_bc_numero ON bons_commande(numero);

CREATE INDEX IF NOT EXISTS idx_br_numero ON bons_reception(numero);

CREATE INDEX IF NOT EXISTS idx_fa_numero ON factures_achat(numero);

CREATE INDEX IF NOT EXISTS idx_da_numero ON demandes_achat(numero);

-- ════════════════════════════════════════════════════════════════════════════════


-- ── origin: sql/legacy/schema_v9_of_completed_snapshot_postgresql14.sql ──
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
CREATE INDEX IF NOT EXISTS idx_ofc_of_id ON of_completed(of_id);

CREATE INDEX IF NOT EXISTS idx_ofc_numero ON of_completed(of_numero);

CREATE INDEX IF NOT EXISTS idx_ofc_client ON of_completed(client_id);

CREATE INDEX IF NOT EXISTS idx_ofc_produit ON of_completed(produit_id);

CREATE INDEX IF NOT EXISTS idx_ofc_completed_at ON of_completed(completed_at);

CREATE INDEX IF NOT EXISTS idx_ofcm_of_completed ON of_completed_materials(of_completed_id);

CREATE INDEX IF NOT EXISTS idx_ofco_of_completed ON of_completed_operations(of_completed_id);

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


-- ── origin: sql/legacy/schema_v10_iso9001_audit.sql ──
-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES v10.0 — ISO 9001 Audit Trail & Price Snapshots
-- Complete audit logging for regulatory compliance and price immutability
-- SMARTMOVE · Mahmoud Njeh
-- ════════════════════════════════════════════════════════════════════════════════

-- ─ ISO 9001 AUDIT LOG (Complete activity trail) ─────────────────────────────
-- Required for ISO 9001: who, when, what, where, why
CREATE TABLE IF NOT EXISTS audit_log (
    id                  SERIAL PRIMARY KEY,
    
    -- WHO (User information)
    user_id             INTEGER REFERENCES users(id) ON DELETE SET NULL,
    user_nom            VARCHAR(100),
    user_email          VARCHAR(100),
    user_role           VARCHAR(50),
    
    -- WHEN
    timestamp_utc       TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    date_local          DATE DEFAULT CURRENT_DATE,
    time_local          TIME DEFAULT CURRENT_TIME,
    
    -- WHAT (Action details)
    action_type         VARCHAR(50) NOT NULL,
    entity_type         VARCHAR(50) NOT NULL,
    entity_id           INTEGER,
    entity_numero       VARCHAR(100),
    
    -- WHERE (Technical details)
    ip_address          VARCHAR(45),
    user_agent          TEXT,
    application_module  VARCHAR(100),
    
    -- BEFORE → AFTER
    old_value           JSON,
    new_value           JSON,
    changes_summary     VARCHAR(500),
    
    -- WHY (Reason & justification)
    reason              VARCHAR(500),
    approval_status     VARCHAR(50),
    approved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    approval_timestamp  TIMESTAMP WITH TIME ZONE,
    
    -- Attachment for non-conformant actions
    attachment_url      VARCHAR(500)
);

-- ─ PRICE HISTORY WITH ISO 9001 TRACEABILITY ──────────────────────────────
-- Track every price change with full audit trail
CREATE TABLE IF NOT EXISTS price_history (
    id                  SERIAL PRIMARY KEY,
    
    -- Entity reference
    entity_type         VARCHAR(50) NOT NULL,
    entity_id           INTEGER NOT NULL,
    entity_code         VARCHAR(100),
    entity_nom          VARCHAR(200),
    
    -- Price change details
    price_ancien        DECIMAL(12,4) NOT NULL,
    price_nouveau       DECIMAL(12,4) NOT NULL,
    prix_difference     DECIMAL(12,4) GENERATED ALWAYS AS (price_nouveau - price_ancien) STORED,
    pourcentage_change  DECIMAL(5,2) GENERATED ALWAYS AS (
        CASE WHEN price_ancien > 0 
        THEN ((price_nouveau - price_ancien) / price_ancien * 100)
        ELSE 0 
        END
    ) STORED,
    
    -- Audit trail
    changed_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    changed_by_nom      VARCHAR(100),
    reason_change       VARCHAR(500),
    date_changement     DATE NOT NULL DEFAULT CURRENT_DATE,
    timestamp_changement TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Approval workflow
    approval_status     VARCHAR(50) DEFAULT 'PENDING',
    approved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    approval_reason     VARCHAR(500),
    approval_timestamp  TIMESTAMP WITH TIME ZONE,
    
    -- Impact analysis
    documents_affected  INTEGER DEFAULT 0,
    impact_analysis_json JSON
);

-- ─ DOCUMENT SNAPSHOT REGISTRY ────────────────────────────────────────────
-- Keep track of what was snapshotted and when
CREATE TABLE IF NOT EXISTS document_snapshot_registry (
    id                  SERIAL PRIMARY KEY,
    
    -- Document reference
    document_type       VARCHAR(50) NOT NULL,
    document_id         INTEGER,
    document_numero     VARCHAR(100),
    
    -- Snapshot metadata
    snapshot_created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    snapshot_created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    snapshot_created_by_nom VARCHAR(100),
    
    -- Data snapshots
    products_snapshot   JSON,
    materials_snapshot  JSON,
    labor_rates_snapshot JSON,
    
    -- Immutability lock
    is_locked           BOOLEAN DEFAULT FALSE,
    locked_at           TIMESTAMP WITH TIME ZONE,
    locked_by_user_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    
    -- Content hash for tampering detection
    content_hash        VARCHAR(64),
    
    -- Attachment
    snapshot_json       JSON
);

-- ─ PRICE SNAPSHOT CACHE (Denormalized for fast lookup) ────────────────────
-- Current product and material prices (updated when prices change)
-- Used to link old documents to their historical prices
CREATE TABLE IF NOT EXISTS price_snapshot_cache (
    id                  SERIAL PRIMARY KEY,
    
    -- Entity
    entity_type         VARCHAR(50) NOT NULL,
    entity_id           INTEGER NOT NULL,
    
    -- Snapshot
    price_at_date       DECIMAL(12,4) NOT NULL,
    snapshot_date       DATE NOT NULL,
    
    -- Validity
    valid_from          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    valid_to            TIMESTAMP WITH TIME ZONE,
    is_current          BOOLEAN DEFAULT TRUE,
    
    UNIQUE (entity_type, entity_id, snapshot_date)
);

-- ─ NON-CONFORMANCE LOG (For quality compliance) ─────────────────────────
-- Track system errors, conflicts, or manual overrides
CREATE TABLE IF NOT EXISTS non_conformance_log (
    id                  SERIAL PRIMARY KEY,
    
    -- Non-conformance details
    conflict_type       VARCHAR(100) NOT NULL,
    severity            VARCHAR(50),
    description         TEXT NOT NULL,
    
    -- Related entities
    affected_document_type VARCHAR(50),
    affected_document_id INTEGER,
    affected_user_id    INTEGER,
    
    -- Resolution
    status              VARCHAR(50) DEFAULT 'OPEN',
    resolution_note     VARCHAR(500),
    resolved_at         TIMESTAMP WITH TIME ZONE,
    resolved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    
    -- Audit
    created_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    created_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL
);

-- ─ OPERATEUR RATE HISTORY (Labor cost snapshots) ──────────────────────
-- Track operator hourly/piece rates changes for cost integrity
CREATE TABLE IF NOT EXISTS operateur_rate_history (
    id                  SERIAL PRIMARY KEY,
    
    operateur_id        INTEGER NOT NULL REFERENCES operateurs(id) ON DELETE CASCADE,
    
    -- Rate change
    taux_horaire_ancien DECIMAL(8,3),
    taux_horaire_nouveau DECIMAL(8,3),
    taux_piece_ancien   DECIMAL(8,3),
    taux_piece_nouveau  DECIMAL(8,3),
    
    -- Audit
    changed_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reason_change       VARCHAR(500),
    date_changement     DATE NOT NULL DEFAULT CURRENT_DATE,
    timestamp_changement TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Approval
    approval_status     VARCHAR(50) DEFAULT 'APPROVED'
);

-- ════════════════════════════════════════════════════════════════════════════════
-- CREATE INDEXES (PostgreSQL syntax - separate from table definitions)
-- ════════════════════════════════════════════════════════════════════════════════

CREATE INDEX IF NOT EXISTS idx_audit_log_user ON audit_log(user_id);

CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log(entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action_type);

CREATE INDEX IF NOT EXISTS idx_audit_log_timestamp ON audit_log(timestamp_utc DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_date ON audit_log(date_local DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_numero ON audit_log(entity_numero);

CREATE INDEX IF NOT EXISTS idx_price_history_entity ON price_history(entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_price_history_date ON price_history(date_changement DESC);

CREATE INDEX IF NOT EXISTS idx_price_history_approval ON price_history(approval_status);

CREATE INDEX IF NOT EXISTS idx_document_snapshot ON document_snapshot_registry(document_type, document_id);

CREATE INDEX IF NOT EXISTS idx_document_snapshot_created ON document_snapshot_registry(snapshot_created_at DESC);

CREATE INDEX IF NOT EXISTS idx_document_snapshot_locked ON document_snapshot_registry(is_locked);

CREATE INDEX IF NOT EXISTS idx_price_snapshot_entity_date ON price_snapshot_cache(entity_type, entity_id, snapshot_date DESC);

CREATE INDEX IF NOT EXISTS idx_non_conformance_type ON non_conformance_log(conflict_type);

CREATE INDEX IF NOT EXISTS idx_non_conformance_status ON non_conformance_log(status);

CREATE INDEX IF NOT EXISTS idx_non_conformance_created ON non_conformance_log(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_operateur_rate_operateur ON operateur_rate_history(operateur_id);

CREATE INDEX IF NOT EXISTS idx_operateur_rate_date ON operateur_rate_history(date_changement DESC);

-- ════════════════════════════════════════════════════════════════════════════════
-- MIGRATION: Add snapshot columns to existing tables
-- ════════════════════════════════════════════════════════════════════════════════

-- Factures: Add snapshot reference and immutability lock
ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS snapshot_id INTEGER REFERENCES document_snapshot_registry(id) ON DELETE SET NULL;

ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS is_locked BOOLEAN DEFAULT FALSE;

ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS locked_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS locked_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS price_snapshot_date DATE;

-- OFs: Add snapshot references
ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS snapshot_id INTEGER REFERENCES document_snapshot_registry(id) ON DELETE SET NULL;

ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS is_locked BOOLEAN DEFAULT FALSE;

ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS locked_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS locked_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS price_snapshot_date DATE;

-- ════════════════════════════════════════════════════════════════════════════════
-- GRANTS (For PostgreSQL security — adjust user as needed)
-- ════════════════════════════════════════════════════════════════════════════════

-- GRANT SELECT, INSERT ON audit_log TO sofem_app_user;
-- GRANT SELECT, INSERT ON price_history TO sofem_app_user;
-- GRANT SELECT, INSERT ON document_snapshot_registry TO sofem_app_user;
-- GRANT SELECT ON price_snapshot_cache TO sofem_app_user;
-- GRANT SELECT, INSERT, UPDATE ON non_conformance_log TO sofem_app_user;

-- ════════════════════════════════════════════════════════════════════════════════
-- VERIFICATION QUERIES
-- ════════════════════════════════════════════════════════════════════════════════

-- View: Audit trail summary for a document
-- SELECT * FROM audit_log WHERE entity_type = 'FACTURE' AND entity_id = 1 ORDER BY timestamp_utc DESC;

-- View: Price change history
-- SELECT * FROM price_history WHERE entity_type = 'PRODUIT' ORDER BY timestamp_changement DESC LIMIT 50;

-- View: Locked documents
-- SELECT document_type, document_numero, locked_at, locked_by_nom FROM document_snapshot_registry WHERE is_locked = TRUE;

-- View: Non-conformances
-- SELECT * FROM non_conformance_log WHERE status = 'OPEN' ORDER BY created_at DESC;


-- ── origin: sql/legacy/schema_v11_settings_fix.sql ──
-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES v10.0 — Settings Table Definition
-- Required for application configuration management
-- ════════════════════════════════════════════════════════════════════════════════

-- ─ Settings Table (Application Configuration) ────────────────────────────────
CREATE TABLE IF NOT EXISTS settings (
    id          SERIAL PRIMARY KEY,
    cle         VARCHAR(100) NOT NULL UNIQUE,              -- Setting key
    valeur      TEXT DEFAULT '',                           -- Setting value
    type        VARCHAR(20) DEFAULT 'string',              -- Type: string, number, boolean
    groupe      VARCHAR(50) DEFAULT 'general',             -- Grouping for UI organization
    label       VARCHAR(200),                              -- Human-readable label
    description TEXT,                                      -- Description for help text
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ─ Indexes for Settings ───────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_settings_cle ON settings(cle);

CREATE INDEX IF NOT EXISTS idx_settings_groupe ON settings(groupe);

-- ─ Default Settings ──────────────────────────────────────────────────────────
-- Insert default settings if they don't exist
INSERT INTO settings (cle, valeur, type, groupe, label, description) VALUES
    ('app_name', 'SOFEM MES v10.0', 'string', 'general', 'Application Name', 'Name of the application'),
    ('app_version', '10.0', 'string', 'general', 'Application Version', 'Current version'),
    ('currency', 'TND', 'string', 'general', 'Currency', 'Default currency'),
    ('decimal_places', '3', 'number', 'general', 'Decimal Places', 'Precision for prices'),
    ('date_format', 'dd/MM/yyyy', 'string', 'general', 'Date Format', 'ISO or dd/MM/yyyy'),
    ('enable_audit', 'true', 'boolean', 'security', 'Enable Audit Log', 'Track all user actions'),
    ('enable_snapshots', 'true', 'boolean', 'data', 'Enable Price Snapshots', 'Freeze prices for historical reference'),
    ('maintenance_mode', 'false', 'boolean', 'system', 'Maintenance Mode', 'Disable user access during maintenance'),
    ('max_upload_size', '104857600', 'number', 'system', 'Max Upload Size (bytes)', 'Maximum file upload size'),
    ('default_timezone', 'Africa/Tunis', 'string', 'general', 'Default Timezone', 'Server timezone')
ON CONFLICT (cle) DO NOTHING;

-- Don't duplicate if settings already exist


-- ── origin: sql/legacy/schema_v12_operation_types.sql ──
-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES v10.0 — Operation Types Reference Table
-- Catalog of standard operations that can be performed in manufacturing
-- ════════════════════════════════════════════════════════════════════════════════

-- ─ Operation Types Catalog ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS operation_types (
    id              SERIAL PRIMARY KEY,
    nom             VARCHAR(100) NOT NULL UNIQUE,         -- Operation name (e.g., "Usinage", "Assemblage")
    description     TEXT,                                 -- Detailed description
    ordre           INT DEFAULT 0,                        -- Display order
    actif           BOOLEAN DEFAULT TRUE,                 -- Is active for new operations
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ─ Indexes for Operation Types ────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_operation_types_nom ON operation_types(nom);

CREATE INDEX IF NOT EXISTS idx_operation_types_ordre ON operation_types(ordre);

CREATE INDEX IF NOT EXISTS idx_operation_types_actif ON operation_types(actif);

-- ─ Default Operation Types ───────────────────────────────────────────────────
-- Insert standard operations if they don't exist
INSERT INTO operation_types (nom, description, ordre, actif) VALUES
    ('Usinage', 'Machining operations (turning, milling, drilling)', 10, TRUE),
    ('Assemblage', 'Assembly of components together', 20, TRUE),
    ('Soudage', 'Welding operations', 30, TRUE),
    ('Peinture', 'Painting and coating', 40, TRUE),
    ('Contrôle', 'Quality inspection and testing', 50, TRUE),
    ('Emballage', 'Packaging operations', 60, TRUE),
    ('Transport', 'Internal transport/logistics', 70, TRUE),
    ('Maintenance', 'Machine maintenance and setup', 80, TRUE),
    ('Programmation', 'CNC/Software programming (AutoCAD, CAM)', 5, TRUE),
    ('Découpe', 'Cutting operations', 15, TRUE),
    ('Calibrage', 'Calibration and measurement', 55, TRUE),
    ('Gravure', 'Engraving/marking operations', 35, TRUE)
ON CONFLICT (nom) DO NOTHING;

-- Don't duplicate if entries already exist


-- ── origin: sql/legacy/schema_v13_br_quantite_commandee.sql ──
-- ============================================================
-- SOFEM MES v13.0 — BR Quantité Commandée Tracking
-- Track expected quantity vs actual received for partial receptions
-- PostgreSQL 14 syntax
-- SMARTMOVE · Mahmoud Njeh
-- ============================================================

-- ── BR_LIGNES: Add quantite_commandee column ────────────────────
-- Tracks the originally ordered/expected quantity for each BR line
-- Enables proper tracking of partial receptions
-- When Quantité reçue < Quantité commandée, a new BR is created for remainder
-- with quantite_commandee = remaining_quantity, quantite_recue = 0 (awaiting receipt)

ALTER TABLE br_lignes 
ADD COLUMN IF NOT EXISTS quantite_commandee DECIMAL(10,2);

-- Add comment on the column (PostgreSQL syntax)
COMMENT ON COLUMN br_lignes.quantite_commandee IS 
  'Original ordered quantity for this BR line (expected to receive)';

-- ── BACKFILL: Set quantite_commandee from bc_lignes for existing BR lines ────
-- For existing BRs, the quantite_commandee should match what was ordered
UPDATE br_lignes brl
SET quantite_commandee = bcl.quantite
FROM bc_lignes bcl
WHERE bcl.id = brl.bc_ligne_id
  AND brl.quantite_commandee IS NULL;

-- ── CONSTRAINT: Ensure quantite_commandee is never null ────────────
DO $mig$ BEGIN
    ALTER TABLE br_lignes 
    ALTER COLUMN quantite_commandee SET NOT NULL;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (%): %', 'ALTER TABLE br_lignes ALTER COLUMN quantite_commandee SET NOT NULL', SQLERRM;
END $mig$;

-- ── INDEX: Speed up partial reception queries ────────────
CREATE INDEX IF NOT EXISTS idx_br_quantities 
ON br_lignes (br_id, quantite_commandee, quantite_recue);

-- ============================================================
-- REFERENCE: Partial Reception Logic
-- ============================================================
-- When confirming reception:
-- 1. If Quantité reçue < Quantité commandée:
--    - Mark current BR status = 'PARTIEL'
--    - Create new BR with status = 'EN_ATTENTE'
--    - New BR line: quantite_commandee = remaining_qty, quantite_recue = 0
--    - BC status = 'RECU_PARTIEL'
--
-- 2. When receiving the remaining quantity:
--    - New BR status = 'COMPLET'
--    - quantite_recue = remaining_qty
--    - BC status = 'RECU'
--    - DA status = 'RECEIVED'
-- ============================================================


-- ── origin: sql/legacy/ADD_COMPANY_SETTINGS.sql ──
-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES — Add Company Information Settings
-- These parameters are used in PDF footers (fiches, BLs, BCs, etc.)
-- ════════════════════════════════════════════════════════════════════════════════

-- Insert company information settings if they don't exist
INSERT INTO settings (cle, valeur, type, groupe, label, description) VALUES
    ('societe_nom', 'SOFEM INDUSTRIES', 'string', 'Informations Société', 'Company Name', 'Official company name displayed in PDFs'),
    ('societe_adresse', '123 Rue de l''Industrie', 'string', 'Informations Société', 'Address', 'Company street address'),
    ('societe_ville', 'Sfax', 'string', 'Informations Société', 'City', 'Company city'),
    ('societe_telephone', '+216 74 469 181', 'string', 'Informations Société', 'Phone Number', 'Main company phone number'),
    ('societe_email', 'contact@sofem-tn.com', 'string', 'Informations Société', 'Email Address', 'Company email for customer correspondence'),
    ('societe_website', 'sofem-tn.com', 'string', 'Informations Société', 'Website', 'Company website URL'),
    ('societe_mf', '000000000/A/M/000', 'string', 'Informations Société', 'Matricule Fiscal (Tax Number)', 'Tax identification number (MF)')
ON CONFLICT (cle) DO NOTHING;

-- ════════════════════════════════════════════════════════════════════════════════
-- Workflow Automation Settings
-- ════════════════════════════════════════════════════════════════════════════════

-- Insert workflow automation settings
INSERT INTO settings (cle, valeur, type, groupe, label, description) VALUES
    ('cq_auto_creation', 'false', 'boolean', 'workflow', 'Auto-create quality tickets', 'Automatically create quality control ticket (CQ) when OF is marked as COMPLETED')
ON CONFLICT (cle) DO NOTHING;


-- ── origin: sql/legacy/ADD_TVA_SETTING.sql ──
-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES — Add TVA Percentage Setting
-- Allows dynamic configuration of TVA (Tax) percentage used in all calculations
-- ════════════════════════════════════════════════════════════════════════════════

-- Insert TVA percentage setting if it doesn't exist
INSERT INTO settings (cle, valeur, type, groupe, label, description) VALUES
    ('tva_pourcentage', '19', 'number', 'Fiscalité', 'TVA Pourcentage', 'Standard VAT/TVA rate percentage (default 19%)')
ON CONFLICT (cle) DO NOTHING;


-- ── origin: sql/legacy/ADD_BR_LIGNES_QUANTITE_RECU.sql ──
-- Add quantite_recue column to PostgreSQL br_lignes table
-- Run this on existing databases where br_lignes.quantite_recue is missing

ALTER TABLE IF EXISTS br_lignes
ADD COLUMN IF NOT EXISTS quantite_recue DECIMAL(10,2);


-- ── origin: sql/legacy/ADD_CANCELLATION_COLUMNS.sql ──
-- ========================================
-- Migration: Add cancellation tracking columns
-- ========================================

-- Add cancellation columns to bons_livraison
ALTER TABLE IF EXISTS bons_livraison
ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

-- Add cancellation columns to demandes_achat
ALTER TABLE IF EXISTS demandes_achat
ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

-- Add cancellation columns to bons_commande
ALTER TABLE IF EXISTS bons_commande
ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

-- Add cancellation columns to planning_production
ALTER TABLE IF EXISTS planning_production
ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;


-- ── origin: sql/legacy/ADD_DEVIS_COMMANDES.sql ──
-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES — Devis (quotations) → Commandes Client (sales orders)
-- Adds the order-to-cash front end: quote a customer with line items, accept it,
-- and convert it into a sales order. Totals use the same fiscal math as invoices.
-- Idempotent — applied by the migration runner (backend/migrate.py) at startup.
-- ════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS devis (
    id            SERIAL PRIMARY KEY,
    numero        VARCHAR(50) NOT NULL UNIQUE,           -- DEV-YYYY-NNN
    client_id     INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    client_nom    VARCHAR(255),
    date_devis    DATE NOT NULL DEFAULT CURRENT_DATE,
    date_validite DATE,
    montant_ht    NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_fodec NUMERIC(15,3) NOT NULL DEFAULT 0,
    taux_tva      NUMERIC(6,3)  NOT NULL DEFAULT 19,
    montant_tva   NUMERIC(15,3) NOT NULL DEFAULT 0,
    timbre        NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_ttc   NUMERIC(15,3) NOT NULL DEFAULT 0,
    statut        VARCHAR(20) NOT NULL DEFAULT 'BROUILLON', -- BROUILLON, ENVOYE, ACCEPTE, REFUSE, EXPIRE, CONVERTI
    notes         TEXT,
    created_by    INTEGER,
    created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devis_lignes (
    id               SERIAL PRIMARY KEY,
    devis_id         INTEGER NOT NULL REFERENCES devis(id) ON DELETE CASCADE,
    produit_id       INTEGER REFERENCES produits(id) ON DELETE SET NULL,
    designation      VARCHAR(500) NOT NULL,
    quantite         NUMERIC(15,3) NOT NULL DEFAULT 1,
    prix_unitaire_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_ht       NUMERIC(15,3) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS commandes_client (
    id                    SERIAL PRIMARY KEY,
    numero                VARCHAR(50) NOT NULL UNIQUE,    -- CMD-YYYY-NNN
    devis_id              INTEGER REFERENCES devis(id) ON DELETE SET NULL,
    client_id             INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    client_nom            VARCHAR(255),
    date_commande         DATE NOT NULL DEFAULT CURRENT_DATE,
    date_livraison_prevue DATE,
    montant_ht            NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_fodec         NUMERIC(15,3) NOT NULL DEFAULT 0,
    taux_tva              NUMERIC(6,3)  NOT NULL DEFAULT 19,
    montant_tva           NUMERIC(15,3) NOT NULL DEFAULT 0,
    timbre                NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_ttc           NUMERIC(15,3) NOT NULL DEFAULT 0,
    statut                VARCHAR(20) NOT NULL DEFAULT 'CONFIRMEE', -- CONFIRMEE, EN_PRODUCTION, LIVREE, FACTUREE, ANNULEE
    notes                 TEXT,
    created_by            INTEGER,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS commande_client_lignes (
    id               SERIAL PRIMARY KEY,
    commande_id      INTEGER NOT NULL REFERENCES commandes_client(id) ON DELETE CASCADE,
    produit_id       INTEGER REFERENCES produits(id) ON DELETE SET NULL,
    designation      VARCHAR(500) NOT NULL,
    quantite         NUMERIC(15,3) NOT NULL DEFAULT 1,
    prix_unitaire_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_ht       NUMERIC(15,3) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_devis_client_id ON devis(client_id);

CREATE INDEX IF NOT EXISTS idx_devis_statut    ON devis(statut);

CREATE INDEX IF NOT EXISTS idx_cmd_client_id   ON commandes_client(client_id);

CREATE INDEX IF NOT EXISTS idx_cmd_statut      ON commandes_client(statut);


-- ── origin: sql/legacy/ADD_FACTURES_TABLE.sql ──
-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES — Sales Invoices Register (factures)
-- Persists customer invoices with sequential numbering (FAC-YYYY-NNN), status and
-- payment tracking. Foundation for Accounts-Receivable (créances) and TVA declaration.
-- Idempotent — applied by the migration runner (backend/migrate.py) at startup.
-- ════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS factures (
    id            SERIAL PRIMARY KEY,
    numero        VARCHAR(50) NOT NULL UNIQUE,           -- FAC-YYYY-NNN
    of_id         INTEGER REFERENCES ordres_fabrication(id) ON DELETE SET NULL,
    client_id     INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    client_nom    VARCHAR(255),                          -- snapshot of client name
    date_facture  DATE NOT NULL DEFAULT CURRENT_DATE,
    date_echeance DATE,
    montant_ht    NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_fodec NUMERIC(15,3) NOT NULL DEFAULT 0,
    taux_tva      NUMERIC(6,3)  NOT NULL DEFAULT 19,
    montant_tva   NUMERIC(15,3) NOT NULL DEFAULT 0,
    timbre        NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_ttc   NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_paye  NUMERIC(15,3) NOT NULL DEFAULT 0,
    statut        VARCHAR(20) NOT NULL DEFAULT 'BROUILLON', -- BROUILLON, ENVOYEE, PARTIELLE, PAYEE, ANNULEE
    notes         TEXT,
    created_by    INTEGER,
    created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_factures_client_id ON factures(client_id);

CREATE INDEX IF NOT EXISTS idx_factures_statut    ON factures(statut);

CREATE INDEX IF NOT EXISTS idx_factures_date      ON factures(date_facture);

CREATE INDEX IF NOT EXISTS idx_factures_of_id     ON factures(of_id);


-- ── origin: sql/legacy/ADD_FOURNISSEURS_STATUT.sql ──
-- Add supplier status column to PostgreSQL suppliers table
-- Run this on existing databases where fournisseurs.statut is missing

ALTER TABLE IF EXISTS fournisseurs
ADD COLUMN IF NOT EXISTS statut VARCHAR(20) DEFAULT 'ACTIF';


-- ── origin: sql/legacy/ADD_INVENTORY_PURCHASING_CORE.sql ──
-- Inventory & Purchasing core traceability scaffold
-- Apply on PostgreSQL/Neon before enabling the new module APIs.

ALTER TABLE materiaux
    ADD COLUMN IF NOT EXISTS lot_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS serial_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS valuation_method VARCHAR(20) NOT NULL DEFAULT 'WAC',
    ADD COLUMN IF NOT EXISTS reorder_point DECIMAL(12,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS reorder_qty DECIMAL(12,2) NOT NULL DEFAULT 0;

ALTER TABLE mouvements_stock
    ADD COLUMN IF NOT EXISTS document_type VARCHAR(30) NULL,
    ADD COLUMN IF NOT EXISTS document_id BIGINT NULL,
    ADD COLUMN IF NOT EXISTS reference VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS lot_number VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS serial_number VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS unit_cost DECIMAL(12,2) NULL;

ALTER TABLE bons_commande
    ADD COLUMN IF NOT EXISTS type VARCHAR(30) NOT NULL DEFAULT 'STANDARD',
    ADD COLUMN IF NOT EXISTS approved_by BIGINT NULL,
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP NULL,
    ADD COLUMN IF NOT EXISTS source_module VARCHAR(50) NULL;

ALTER TABLE bons_reception
    ADD COLUMN IF NOT EXISTS warehouse_location VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS received_by BIGINT NULL,
    ADD COLUMN IF NOT EXISTS posted_to_stock BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS stock_lots (
    id BIGSERIAL PRIMARY KEY,
    materiau_id BIGINT NOT NULL REFERENCES materiaux(id) ON DELETE CASCADE,
    lot_number VARCHAR(100) NOT NULL,
    serial_number VARCHAR(100) NULL,
    quantity DECIMAL(12,2) NOT NULL DEFAULT 0,
    unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
    location VARCHAR(100) NULL,
    expires_at DATE NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (materiau_id, lot_number, serial_number)
);

CREATE INDEX IF NOT EXISTS idx_stock_lots_materiau_id ON stock_lots(materiau_id);

CREATE INDEX IF NOT EXISTS idx_mouvements_stock_document ON mouvements_stock(document_type, document_id);


-- ── origin: sql/legacy/ADD_MACHINES_NOTES_COLUMN.sql ──
-- Add missing notes column to machines table (ported from MySQL schema)
ALTER TABLE machines ADD COLUMN IF NOT EXISTS notes TEXT;


-- ── origin: sql/legacy/ADD_MAINTENANCE_COST_COLUMNS.sql ──
-- =====================================================
-- MIGRATION: Add cost columns to ordres_maintenance
-- =====================================================
-- Purpose: Add estimated and actual cost columns to maintenance orders
--          These columns were referenced in backend code but missing from schema
-- Date: April 11, 2026
-- =====================================================

-- Add cout_estime column (estimated cost)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS cout_estime DECIMAL(10,2) DEFAULT 0;

-- Add cout_reel column (actual cost)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS cout_reel DECIMAL(10,2);


-- ── origin: sql/legacy/ADD_MATERIAUX_FOURNISSEUR.sql ──
-- Add fournisseur column to PostgreSQL materiaux table
-- Run this on existing databases where materiaux.fournisseur is missing

ALTER TABLE IF EXISTS materiaux
ADD COLUMN IF NOT EXISTS fournisseur VARCHAR(200);


-- ── origin: sql/legacy/ADD_MISSING_SCHEMA_COLUMNS_V2.sql ──
-- Add missing PostgreSQL columns required by the current backend routes.
-- Safe to run multiple times on existing databases.

ALTER TABLE IF EXISTS materiaux
    ADD COLUMN IF NOT EXISTS prix_unitaire DECIMAL(10,3) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS prix_achat_moyen DECIMAL(10,3) GENERATED ALWAYS AS (prix_unitaire) STORED,
    ADD COLUMN IF NOT EXISTS actif BOOLEAN DEFAULT TRUE;

ALTER TABLE IF EXISTS mouvements_stock
    ADD COLUMN IF NOT EXISTS stock_avant DECIMAL(10,2),
    ADD COLUMN IF NOT EXISTS stock_apres DECIMAL(10,2),
    ADD COLUMN IF NOT EXISTS quantite_consommee DECIMAL(10,2) GENERATED ALWAYS AS (quantite) STORED,
    ADD COLUMN IF NOT EXISTS quantite_dechets DECIMAL(10,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS prix_unitaire_achat_ht DECIMAL(10,3),
    ADD COLUMN IF NOT EXISTS tva_pourcentage DECIMAL(5,2) DEFAULT 19;

ALTER TABLE IF EXISTS machines
    ADD COLUMN IF NOT EXISTS taux_horaire_atelier DECIMAL(10,3) DEFAULT 0;

ALTER TABLE IF EXISTS materiau_fournisseurs
    ADD COLUMN IF NOT EXISTS prix_unitaire DECIMAL(10,3) GENERATED ALWAYS AS (prix_achat) STORED,
    ADD COLUMN IF NOT EXISTS delai_jours INT GENERATED ALWAYS AS (delai_livraison_jours) STORED,
    ADD COLUMN IF NOT EXISTS principal BOOLEAN DEFAULT FALSE;

ALTER TABLE IF EXISTS of_bom
    ADD COLUMN IF NOT EXISTS quantite_requise DECIMAL(10,2) GENERATED ALWAYS AS (quantite_planifiee) STORED;

ALTER TABLE IF EXISTS of_completed_materials
    ADD COLUMN IF NOT EXISTS of_id BIGINT,
    ADD COLUMN IF NOT EXISTS materiau_id BIGINT,
    ADD COLUMN IF NOT EXISTS materiau_nom VARCHAR(200),
    ADD COLUMN IF NOT EXISTS materiau_code VARCHAR(50),
    ADD COLUMN IF NOT EXISTS unite VARCHAR(20),
    ADD COLUMN IF NOT EXISTS quantite_requise_bom DECIMAL(10,2),
    ADD COLUMN IF NOT EXISTS quantite_consommée DECIMAL(10,2),
    ADD COLUMN IF NOT EXISTS prix_unitaire_achat_ht DECIMAL(10,3),
    ADD COLUMN IF NOT EXISTS montant_achat_ht DECIMAL(12,2),
    ADD COLUMN IF NOT EXISTS tva_pourcentage DECIMAL(5,2),
    ADD COLUMN IF NOT EXISTS tva_montant DECIMAL(12,2),
    ADD COLUMN IF NOT EXISTS montant_achat_ttc DECIMAL(12,2),
    ADD COLUMN IF NOT EXISTS quantite_dechets DECIMAL(10,2),
    ADD COLUMN IF NOT EXISTS taux_rendement DECIMAL(10,2),
    ADD COLUMN IF NOT EXISTS date_consommation TIMESTAMP,
    ADD COLUMN IF NOT EXISTS created_by BIGINT;

ALTER TABLE IF EXISTS of_completed_operations
    ADD COLUMN IF NOT EXISTS of_id BIGINT,
    ADD COLUMN IF NOT EXISTS machine_nom VARCHAR(200),
    ADD COLUMN IF NOT EXISTS duree_reelle_heures DECIMAL(8,2),
    ADD COLUMN IF NOT EXISTS taux_horaire_operation DECIMAL(10,3),
    ADD COLUMN IF NOT EXISTS cout_operation_total DECIMAL(12,2),
    ADD COLUMN IF NOT EXISTS created_by BIGINT;


-- ── origin: sql/legacy/ADD_OPERATEUR_STATUT_COLUMN.sql ──
-- Migration: Add statut column to operateurs table for 4-status support
-- Statut values: ACTIF, INACTIF, CONGE, RETRAITE
-- This migration maintains backward compatibility with existing actif boolean field

-- Add statut column if it doesn't exist
ALTER TABLE operateurs
ADD COLUMN IF NOT EXISTS statut VARCHAR(20) DEFAULT 'ACTIF';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_operateurs_statut') THEN
    ALTER TABLE operateurs ADD CONSTRAINT ck_operateurs_statut
      CHECK (statut IN ('ACTIF', 'INACTIF', 'CONGE', 'RETRAITE'));
  END IF;
END $$;

-- Optional: Create index for faster filtering
CREATE INDEX IF NOT EXISTS idx_operateurs_statut ON operateurs(statut);


-- ── origin: sql/legacy/ADD_PLANNING_STATUT_COLUMN.sql ──
-- ========================================
-- Migration: Add statut column to planning_production
-- ========================================
-- This column was expected by the code but missing from the schema

ALTER TABLE IF EXISTS planning_production
ADD COLUMN IF NOT EXISTS statut VARCHAR(50) DEFAULT 'PLANIFIE';


-- ── origin: sql/legacy/ADD_TRESORERIE_TABLES.sql ──
-- ── TRÉSORERIE TABLES ──────────────────────────────────

-- 1. CHEQUES TABLE
CREATE TABLE IF NOT EXISTS cheques (
    id SERIAL PRIMARY KEY,
    numero VARCHAR(50) NOT NULL UNIQUE,
    banque VARCHAR(255),
    montant DECIMAL(15, 3) NOT NULL,
    devise VARCHAR(10) DEFAULT 'TND',
    client_id INTEGER REFERENCES clients(id),
    account_number VARCHAR(50),
    date_recu DATE NOT NULL,
    date_soumis DATE,
    date_encaisse DATE,
    reference_banque VARCHAR(50),
    statut VARCHAR(50) DEFAULT 'RECU', -- RECU, A_SOUMETTRE, SOUMIS, ENCAISSE, REFUSE, ANNULE
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. LETTRES DE CHANGE TABLE (Bills of Exchange)
CREATE TABLE IF NOT EXISTS lettres_change (
    id SERIAL PRIMARY KEY,
    numero VARCHAR(50) NOT NULL UNIQUE,
    order_numero VARCHAR(50),
    montant DECIMAL(15, 3) NOT NULL,
    devise VARCHAR(10) DEFAULT 'TND',
    banque VARCHAR(255),
    fournisseur_id INTEGER REFERENCES fournisseurs(id),
    client_id INTEGER REFERENCES clients(id),
    destination_type VARCHAR(20) DEFAULT 'BANK', -- BANK or SUPPLIER
    destination_name VARCHAR(255), -- Supplier name when destination_type = SUPPLIER
    date_recu DATE NOT NULL,
    date_soumis DATE,
    date_encaisse DATE,
    reference_banque VARCHAR(50),
    statut VARCHAR(50) DEFAULT 'RECU', -- RECU, A_SOUMETTRE, SOUMIS, ENCAISSE, REFUSE, ANNULE
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. BATCH SOUMISSION TABLE (Submission batches to bank)
CREATE TABLE IF NOT EXISTS batch_soumissions (
    id SERIAL PRIMARY KEY,
    numero VARCHAR(50) NOT NULL UNIQUE,
    date_soumis DATE NOT NULL,
    montant_total DECIMAL(15, 3) NOT NULL,
    devise VARCHAR(10) DEFAULT 'TND',
    statut VARCHAR(50) DEFAULT 'PLANIFIE', -- PLANIFIE, SOUMIS, CONFIRME, ENCAISSE
    reference_banque VARCHAR(50),
    notes TEXT,
    created_by INTEGER REFERENCES users(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. BATCH ITEMS TABLE (Cheques and Bills in batch)
CREATE TABLE IF NOT EXISTS batch_items (
    id SERIAL PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES batch_soumissions(id) ON DELETE CASCADE,
    item_type VARCHAR(50), -- 'CHEQUE' or 'LETTRE_CHANGE'
    cheque_id INTEGER REFERENCES cheques(id) ON DELETE SET NULL,
    lettre_id INTEGER REFERENCES lettres_change(id) ON DELETE SET NULL,
    montant DECIMAL(15, 3),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 5. TRESORERIE CONFIGURATION TABLE
CREATE TABLE IF NOT EXISTS tresorerie_config (
    id SERIAL PRIMARY KEY,
    jours_avant_soumission INTEGER DEFAULT 3,
    jours_avant_encaissement INTEGER DEFAULT 7,
    email_notification BOOLEAN DEFAULT true,
    app_notification BOOLEAN DEFAULT true,
    notification_roles VARCHAR(255) DEFAULT 'FINANCE,ADMIN', -- comma-separated
    devise_principale VARCHAR(10) DEFAULT 'TND',
    date_rappel_jour INTEGER DEFAULT 5, -- Day of week for reminder (1=Monday, 7=Sunday)
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 6. NOTIFICATIONS TABLE
CREATE TABLE IF NOT EXISTS tresorerie_notifications (
    id SERIAL PRIMARY KEY,
    type VARCHAR(50), -- RAPPEL_SOUMISSION, RAPPEL_ENCAISSEMENT, BATCH_SOUMIS, etc.
    titre VARCHAR(255),
    message TEXT,
    user_id INTEGER REFERENCES users(id),
    cheque_id INTEGER REFERENCES cheques(id),
    lettre_id INTEGER REFERENCES lettres_change(id),
    batch_id INTEGER REFERENCES batch_soumissions(id),
    lu BOOLEAN DEFAULT false,
    date_envoi TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    date_lecture TIMESTAMP
);

-- 7. DOCUMENT ATTACHMENTS TABLE (for cheque/bill scans)
CREATE TABLE IF NOT EXISTS tresorerie_documents (
    id SERIAL PRIMARY KEY,
    item_type VARCHAR(50), -- 'CHEQUE' or 'LETTRE_CHANGE'
    item_id INTEGER, -- cheque_id or lettre_id
    file_path VARCHAR(500),
    file_name VARCHAR(255),
    file_type VARCHAR(50),
    extracted_data JSONB, -- Extracted OCR data (numero, montant, date, etc.)
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_cheques_statut ON cheques(statut);

CREATE INDEX IF NOT EXISTS idx_cheques_date_recu ON cheques(date_recu);

CREATE INDEX IF NOT EXISTS idx_cheques_date_soumis ON cheques(date_soumis);

CREATE INDEX IF NOT EXISTS idx_cheques_client_id ON cheques(client_id);

CREATE INDEX IF NOT EXISTS idx_lettres_statut ON lettres_change(statut);

CREATE INDEX IF NOT EXISTS idx_lettres_date_recu ON lettres_change(date_recu);

CREATE INDEX IF NOT EXISTS idx_lettres_fournisseur_id ON lettres_change(fournisseur_id);

CREATE INDEX IF NOT EXISTS idx_batch_statut ON batch_soumissions(statut);

CREATE INDEX IF NOT EXISTS idx_batch_date ON batch_soumissions(date_soumis);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON tresorerie_notifications(user_id);

CREATE INDEX IF NOT EXISTS idx_notifications_lu ON tresorerie_notifications(lu);

-- Insert default config
INSERT INTO tresorerie_config (id, jours_avant_soumission, jours_avant_encaissement, email_notification, app_notification, notification_roles)
VALUES (1, 3, 7, true, true, 'FINANCE,ADMIN')
ON CONFLICT DO NOTHING;


-- ── origin: sql/legacy/ADD_EMAIL_CONFIG_TRESORERIE.sql ──
-- Add email configuration columns to tresorerie_config table
ALTER TABLE tresorerie_config 
ADD COLUMN IF NOT EXISTS email_principal VARCHAR(255) DEFAULT NULL,
ADD COLUMN IF NOT EXISTS notification_emails JSON DEFAULT '[]';


-- ── origin: sql/legacy/ADD_LETTERS_DESTINATION_COLUMNS.sql ──
-- Add destination metadata for letters of exchange

ALTER TABLE lettres_change
ADD COLUMN IF NOT EXISTS destination_type VARCHAR(20) DEFAULT 'BANK';

ALTER TABLE lettres_change
ADD COLUMN IF NOT EXISTS destination_name VARCHAR(255);


-- ── origin: sql/legacy/ADD_USERS_RBAC_MFA.sql ──
-- Migration: add RBAC/MFA/SSO columns to users
-- Apply on PostgreSQL/Neon before enabling MFA or SSO in production.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS mfa_secret VARCHAR(255) NULL,
    ADD COLUMN IF NOT EXISTS mfa_backup_codes TEXT NULL,
    ADD COLUMN IF NOT EXISTS sso_provider VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS sso_subject VARCHAR(255) NULL,
    ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP NULL;

-- Helpful indexes for lookup during auth and provisioning
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

CREATE INDEX IF NOT EXISTS idx_users_sso_subject ON users (sso_subject);


-- ── origin: sql/legacy/MIGRATE_USER_OPERATIONS.sql ──
-- Add operations_ids column to users table
-- Stores comma-separated IDs of operation types assigned to operator users
-- Usage: operations_ids = '1,3,5' means user can perform operations with type IDs 1, 3, and 5

ALTER TABLE IF EXISTS users
ADD COLUMN IF NOT EXISTS operations_ids VARCHAR(500) NULL;

-- Optional: Create index for faster queries (if querying by operations)
-- CREATE INDEX IF NOT EXISTS idx_users_operations_ids ON users USING GIN(string_to_array(operations_ids, ','));

-- Example verification query:
-- SELECT id, username, prenom, nom, role, operateur_id, operations_ids 
-- FROM users 
-- WHERE role = 'OPERATOR' AND operateur_id IS NOT NULL;


-- ── origin: sql/legacy/MIGRATE_CLIENTS_TABLE_COMPLETE.sql ──
-- ============================================================================
-- COMPLETE CLIENTS TABLE MIGRATION
-- ============================================================================
-- This migration ensures the clients table has all required columns:
-- - code (VARCHAR 20, UNIQUE)
-- - email (VARCHAR 200)
-- - notes (TEXT)
-- - actif (BOOLEAN, default TRUE)
--
-- THEN populates codes using auto-increment logic:
-- - Finds max existing numeric code
-- - Assigns next sequence to clients without codes
-- ============================================================================

-- Step 1: Add all missing columns
ALTER TABLE clients ADD COLUMN IF NOT EXISTS code VARCHAR(20) UNIQUE;

ALTER TABLE clients ADD COLUMN IF NOT EXISTS email VARCHAR(200);

ALTER TABLE clients ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE clients ADD COLUMN IF NOT EXISTS actif BOOLEAN DEFAULT TRUE;

-- Step 6: (Optional) Add constraints to enforce data integrity
-- ALTER TABLE clients ADD CONSTRAINT clients_code_not_null CHECK (code IS NOT NULL);
-- ALTER TABLE clients ADD CONSTRAINT clients_code_unique_enforce UNIQUE(code);
-- ALTER TABLE clients ADD CONSTRAINT clients_email_format CHECK (email ~ '.*@.*' OR email IS NULL);


-- ── origin: sql/legacy/MIGRATE_MAINTENANCE_COLUMNS_COMPLETE.sql ──
-- =====================================================
-- MIGRATION: Add missing columns to ordres_maintenance
-- =====================================================
-- Purpose: Align PostgreSQL schema with backend code
--          The backend expects these columns that are missing from the current schema
-- Date: April 11, 2026
-- =====================================================

-- Add om_numero column (maintenance order number)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS om_numero VARCHAR(30) UNIQUE;

-- Add titre column (maintenance order title)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS titre VARCHAR(300);

-- Add priorite column (priority level)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS priorite VARCHAR(50) DEFAULT 'NORMAL';

-- Add duree_estimee column (estimated duration in minutes)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS duree_estimee INT DEFAULT 0;

-- Add notes column (additional notes)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS notes TEXT;

-- Rename or handle 'cout' column if needed
-- The backend expects cout_estime, but we already added it in previous migration
-- Ensure both columns exist with proper defaults
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS cout_estime DECIMAL(10,2) DEFAULT 0;

ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS cout_reel DECIMAL(10,2);

-- Add created_at and updated_at if missing
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;


-- ── origin: sql/legacy/LINK_PAYMENTS_TO_FACTURES.sql ──
-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES — Link treasury payments (cheques / lettres) to a sales invoice
-- A cheque or bill of exchange can be attached to the specific invoice it settles,
-- so the invoice's montant_paye / statut and the Accounts-Receivable balance stay
-- accurate. client_id already links the payment to the customer.
-- Idempotent — applied by the migration runner (backend/migrate.py) at startup.
-- ════════════════════════════════════════════════════════════════════════════════

ALTER TABLE cheques        ADD COLUMN IF NOT EXISTS facture_id INTEGER REFERENCES factures(id) ON DELETE SET NULL;

ALTER TABLE lettres_change ADD COLUMN IF NOT EXISTS facture_id INTEGER REFERENCES factures(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_cheques_facture_id ON cheques(facture_id);

CREATE INDEX IF NOT EXISTS idx_lettres_facture_id ON lettres_change(facture_id);


-- ── origin: sql/legacy/id_tracking_audit.sql ──
-- ════════════════════════════════════════════════════════════
-- ID TRACKING & AUDIT TABLE
-- For complete traceability of all document ID allocations
-- Ensures no ID is ever reused even if documents are canceled
-- ════════════════════════════════════════════════════════════

-- Audit log for all ID allocations (especially important for ISO 9001)
CREATE TABLE IF NOT EXISTS id_allocation_audit (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    document_type VARCHAR(50) NOT NULL,  -- 'OF', 'DA', 'BC', 'BR', 'FA', 'BL'
    document_id BIGINT NOT NULL,          -- The actual document ID allocated
    document_numero VARCHAR(50) NOT NULL, -- Document number (OF-2026-001, etc.)
    action VARCHAR(20) NOT NULL,          -- 'ALLOCATED', 'CANCELED', 'COMPLETED'
    user_id BIGINT,                       -- User who allocated the ID
    reason VARCHAR(500),                  -- Reason for allocation/cancellation
    allocated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Index for fast lookups
CREATE INDEX IF NOT EXISTS idx_audit_doc_type ON id_allocation_audit(document_type);

CREATE INDEX IF NOT EXISTS idx_audit_doc_id ON id_allocation_audit(document_id);

CREATE INDEX IF NOT EXISTS idx_audit_doc_numero ON id_allocation_audit(document_numero);

CREATE INDEX IF NOT EXISTS idx_audit_allocated_at ON id_allocation_audit(allocated_at);

-- Query to check all IDs allocated for a document type in a year
-- Example: SELECT * FROM id_allocation_audit 
--          WHERE document_type = 'OF' AND DATE_TRUNC('year', allocated_at) = '2026-01-01'
--          ORDER BY document_id DESC;

-- View to show all skipped IDs (canceled OFs, for example)
CREATE OR REPLACE VIEW canceled_id_gaps AS
SELECT 
    document_type,
    EXTRACT(YEAR FROM allocated_at)::INT as year,
    array_agg(document_id ORDER BY document_id) as canceled_ids,
    COUNT(*) as count
FROM id_allocation_audit
WHERE action = 'CANCELED'
GROUP BY document_type, EXTRACT(YEAR FROM allocated_at)
ORDER BY document_type, year DESC;