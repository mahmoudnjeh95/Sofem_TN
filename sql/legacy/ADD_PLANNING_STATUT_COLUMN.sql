-- ========================================
-- Migration: Add statut column to planning_production
-- ========================================
-- This column was expected by the code but missing from the schema

ALTER TABLE IF EXISTS planning_production
ADD COLUMN IF NOT EXISTS statut VARCHAR(50) DEFAULT 'PLANIFIE';

-- Update existing rows to have a valid status
UPDATE planning_production
SET statut = 'PLANIFIE'
WHERE statut IS NULL;

-- Log migration
SELECT 'Planning production statut column added' as migration_result;
