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

UPDATE of_completed_materials
SET
    materiau_id = COALESCE(materiau_id, materiel_id),
    materiau_nom = COALESCE(materiau_nom, materiel_nom),
    materiau_code = COALESCE(materiau_code, materiel_code),
    quantite_requise_bom = COALESCE(quantite_requise_bom, quantite_planifiee),
    quantite_consommée = COALESCE(quantite_consommée, quantite_consommee),
    prix_unitaire_achat_ht = COALESCE(prix_unitaire_achat_ht, prix_unitaire),
    montant_achat_ht = COALESCE(montant_achat_ht, montant_total),
    tva_pourcentage = COALESCE(tva_pourcentage, 19),
    quantite_dechets = COALESCE(quantite_dechets, 0),
    taux_rendement = COALESCE(taux_rendement, 100),
    date_consommation = COALESCE(date_consommation, CURRENT_TIMESTAMP)
WHERE TRUE;

ALTER TABLE IF EXISTS of_completed_operations
    ADD COLUMN IF NOT EXISTS of_id BIGINT,
    ADD COLUMN IF NOT EXISTS machine_nom VARCHAR(200),
    ADD COLUMN IF NOT EXISTS duree_reelle_heures DECIMAL(8,2),
    ADD COLUMN IF NOT EXISTS taux_horaire_operation DECIMAL(10,3),
    ADD COLUMN IF NOT EXISTS cout_operation_total DECIMAL(12,2),
    ADD COLUMN IF NOT EXISTS created_by BIGINT;

UPDATE of_completed_operations
SET
    duree_reelle_heures = COALESCE(duree_reelle_heures, duree_heures),
    taux_horaire_operation = COALESCE(taux_horaire_operation, taux_horaire),
    cout_operation_total = COALESCE(cout_operation_total, montant_total)
WHERE TRUE;

-- Quick sanity check.
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_name IN (
    'materiaux',
    'mouvements_stock',
    'machines',
    'materiau_fournisseurs',
    'of_bom',
    'of_completed_materials',
    'of_completed_operations'
)
AND column_name IN (
    'prix_unitaire', 'prix_achat_moyen', 'actif', 'stock_avant', 'stock_apres',
    'quantite_consommee', 'quantite_dechets', 'prix_unitaire_achat_ht', 'tva_pourcentage',
    'taux_horaire_atelier', 'delai_jours', 'principal', 'quantite_requise',
    'of_id', 'materiau_id', 'materiau_nom', 'materiau_code', 'unite', 'quantite_requise_bom',
    'quantite_consommée', 'montant_achat_ht', 'tva_montant', 'montant_achat_ttc',
    'taux_rendement', 'date_consommation', 'machine_nom', 'duree_reelle_heures',
    'taux_horaire_operation', 'cout_operation_total', 'created_by'
)
ORDER BY table_name, column_name;
