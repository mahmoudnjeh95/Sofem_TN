-- Quote and order lines carry their own VAT rate and FODEC flag (one tax engine for
-- quote, order, pro-forma and invoice). NULL on old lines = the document's rate.
ALTER TABLE devis_lignes ADD COLUMN IF NOT EXISTS taux_tva NUMERIC(5,2);
ALTER TABLE devis_lignes ADD COLUMN IF NOT EXISTS soumis_fodec BOOLEAN;
ALTER TABLE devis_lignes ADD COLUMN IF NOT EXISTS montant_fodec NUMERIC(15,3);
ALTER TABLE devis_lignes ADD COLUMN IF NOT EXISTS montant_tva NUMERIC(15,3);
ALTER TABLE commande_client_lignes ADD COLUMN IF NOT EXISTS taux_tva NUMERIC(5,2);
ALTER TABLE commande_client_lignes ADD COLUMN IF NOT EXISTS soumis_fodec BOOLEAN;
ALTER TABLE commande_client_lignes ADD COLUMN IF NOT EXISTS montant_fodec NUMERIC(15,3);
ALTER TABLE commande_client_lignes ADD COLUMN IF NOT EXISTS montant_tva NUMERIC(15,3);
