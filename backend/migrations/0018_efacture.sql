-- E-Facture (El Fatoora / TTN): track which issued sales invoices were uploaded to the platform.
ALTER TABLE factures ADD COLUMN IF NOT EXISTS efacture_soumise     BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE factures ADD COLUMN IF NOT EXISTS efacture_soumise_at  TIMESTAMP;
ALTER TABLE factures ADD COLUMN IF NOT EXISTS efacture_soumise_par INTEGER;
ALTER TABLE factures ADD COLUMN IF NOT EXISTS efacture_reference   VARCHAR(100);
ALTER TABLE factures ADD COLUMN IF NOT EXISTS efacture_genere_at   TIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_factures_efacture ON factures(efacture_soumise);
