-- =====================================================
-- MIGRATION: Add missing timestamps to ordres_maintenance
-- =====================================================
-- Purpose: Ensure ordres_maintenance table has created_at 
--          and updated_at columns for sorting and auditing
-- Date: April 11, 2026
-- =====================================================

-- NOTE: The ordres_maintenance table was created with these columns
-- in schema_v4_additions.sql, but if they're missing, run below:

-- Check and add created_at column if missing
ALTER TABLE IF EXISTS ordres_maintenance
ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- Check and add updated_at column if missing
ALTER TABLE IF EXISTS ordres_maintenance
ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

-- For PostgreSQL compatibility, use this format instead:
-- ALTER TABLE IF EXISTS ordres_maintenance
-- ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
-- ALTER TABLE IF EXISTS ordres_maintenance  
-- ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- Verify the table structure after running above:
SELECT 
    COLUMN_NAME, 
    DATA_TYPE,
    COLUMN_DEFAULT
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_NAME = 'ordres_maintenance'
ORDER BY ORDINAL_POSITION;
