-- Add fournisseur column to PostgreSQL materiaux table
-- Run this on existing databases where materiaux.fournisseur is missing

ALTER TABLE IF EXISTS materiaux
ADD COLUMN IF NOT EXISTS fournisseur VARCHAR(200);

-- Verification
SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_name = 'materiaux'
  AND column_name = 'fournisseur';
