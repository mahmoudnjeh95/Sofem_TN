-- =====================================================
-- MIGRATION: Add cost columns to ordres_maintenance
-- =====================================================
-- Purpose: Add estimated and actual cost columns to maintenance orders
--          These columns were referenced in backend code but missing from schema
-- Date: April 11, 2026
-- =====================================================

-- Add cout_estime column (estimated cost)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS cout_estime DECIMAL(10,2) DEFAULT 0;

-- Add cout_reel column (actual cost)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS cout_reel DECIMAL(10,2);

-- Provide default value for existing rows
UPDATE ordres_maintenance 
SET cout_estime = COALESCE(cout, 0) 
WHERE cout_estime IS NULL OR cout_estime = 0;

-- Verify the columns exist
SELECT 
    COLUMN_NAME, 
    DATA_TYPE,
    IS_NULLABLE,
    COLUMN_DEFAULT
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_NAME = 'ordres_maintenance'
  AND COLUMN_NAME IN ('cout', 'cout_estime', 'cout_reel')
ORDER BY ORDINAL_POSITION;
