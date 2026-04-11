-- =====================================================
-- MIGRATION: Add missing timestamps to ordres_maintenance
-- =====================================================
-- Purpose: Ensure ordres_maintenance table has created_at 
--          and updated_at columns for sorting and auditing
-- Date: April 11, 2026
-- =====================================================

-- Check and add created_at column if missing
ALTER TABLE IF EXISTS ordres_maintenance
ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- Check and add updated_at column if missing
ALTER TABLE IF EXISTS ordres_maintenance
ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

-- If ordres_maintenance table exists but columns are still missing,
-- run this backup approach for PostgreSQL (if using PostgreSQL instead of MySQL):
-- ALTER TABLE IF EXISTS ordres_maintenance
-- ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
-- ALTER TABLE IF EXISTS ordres_maintenance
-- ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- Verify the migration
SELECT 
    COLUMN_NAME, 
    DATA_TYPE,
    COLUMN_DEFAULT
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_NAME = 'ordres_maintenance'
  AND COLUMN_NAME IN ('created_at', 'updated_at')
ORDER BY ORDINAL_POSITION;
