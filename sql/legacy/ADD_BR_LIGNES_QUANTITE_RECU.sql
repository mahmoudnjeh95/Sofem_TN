-- Add quantite_recue column to PostgreSQL br_lignes table
-- Run this on existing databases where br_lignes.quantite_recue is missing

ALTER TABLE IF EXISTS br_lignes
ADD COLUMN IF NOT EXISTS quantite_recue DECIMAL(10,2);

UPDATE br_lignes
SET quantite_recue = COALESCE(quantite_recue, quantite_recu)
WHERE quantite_recue IS NULL;

-- Verification
SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_name = 'br_lignes'
  AND column_name = 'quantite_recue';
