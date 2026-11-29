-- Migration: Add statut column to operateurs table for 4-status support
-- Statut values: ACTIF, INACTIF, CONGE, RETRAITE
-- This migration maintains backward compatibility with existing actif boolean field

-- Add statut column if it doesn't exist
ALTER TABLE operateurs
ADD COLUMN IF NOT EXISTS statut VARCHAR(20) DEFAULT 'ACTIF';

-- Migrate existing data from actif boolean to statut
UPDATE operateurs 
SET statut = CASE 
  WHEN actif = TRUE THEN 'ACTIF'
  WHEN actif = FALSE THEN 'INACTIF'
  ELSE 'ACTIF'
END
WHERE statut = 'ACTIF';

-- Add constraint to ensure valid status values
ALTER TABLE operateurs
ADD CONSTRAINT ck_operateurs_statut 
CHECK (statut IN ('ACTIF', 'INACTIF', 'CONGE', 'RETRAITE'));

-- Optional: Create index for faster filtering
CREATE INDEX IF NOT EXISTS idx_operateurs_statut ON operateurs(statut);

-- Migration completed
COMMIT;
