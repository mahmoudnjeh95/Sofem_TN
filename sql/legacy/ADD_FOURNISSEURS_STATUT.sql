-- Add supplier status column to PostgreSQL suppliers table
-- Run this on existing databases where fournisseurs.statut is missing

ALTER TABLE IF EXISTS fournisseurs
ADD COLUMN IF NOT EXISTS statut VARCHAR(20) DEFAULT 'ACTIF';

UPDATE fournisseurs
SET statut = COALESCE(statut, 'ACTIF')
WHERE statut IS NULL;

-- Verification
SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_name = 'fournisseurs'
  AND column_name = 'statut';
