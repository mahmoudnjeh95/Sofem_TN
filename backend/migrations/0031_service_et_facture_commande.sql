-- A product can be a service (installation, maintenance, transport): sold on an order
-- but never manufactured, so launching production makes no OF for it.
ALTER TABLE produits ADD COLUMN IF NOT EXISTS est_service BOOLEAN NOT NULL DEFAULT FALSE;

-- One invoice for a whole order: each line says which OF or which order line it bills,
-- so an OF or a service line is never invoiced twice.
ALTER TABLE facture_lignes ADD COLUMN IF NOT EXISTS of_id BIGINT REFERENCES ordres_fabrication(id) ON DELETE SET NULL;
ALTER TABLE facture_lignes ADD COLUMN IF NOT EXISTS commande_ligne_id BIGINT REFERENCES commande_client_lignes(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_facl_of ON facture_lignes(of_id) WHERE of_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_facl_cmdl ON facture_lignes(commande_ligne_id) WHERE commande_ligne_id IS NOT NULL;
