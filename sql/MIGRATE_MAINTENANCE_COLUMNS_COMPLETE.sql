-- =====================================================
-- MIGRATION: Add missing columns to ordres_maintenance
-- =====================================================
-- Purpose: Align PostgreSQL schema with backend code
--          The backend expects these columns that are missing from the current schema
-- Date: April 11, 2026
-- =====================================================

-- Add om_numero column (maintenance order number)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS om_numero VARCHAR(30) UNIQUE;

-- Add titre column (maintenance order title)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS titre VARCHAR(300);

-- Add priorite column (priority level)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS priorite VARCHAR(50) DEFAULT 'NORMAL';

-- Add duree_estimee column (estimated duration in minutes)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS duree_estimee INT DEFAULT 0;

-- Add notes column (additional notes)
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS notes TEXT;

-- Rename or handle 'cout' column if needed
-- The backend expects cout_estime, but we already added it in previous migration
-- Ensure both columns exist with proper defaults
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS cout_estime DECIMAL(10,2) DEFAULT 0;

ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS cout_reel DECIMAL(10,2);

-- Add created_at and updated_at if missing
ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE ordres_maintenance
ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- Update any existing records to have sensible defaults
UPDATE ordres_maintenance 
SET 
    om_numero = CASE 
        WHEN om_numero IS NULL THEN 'OM-' || EXTRACT(YEAR FROM CURRENT_DATE) || '-' || LPAD(id::text, 4, '0')
        ELSE om_numero 
    END,
    titre = COALESCE(titre, description, 'Maintenance'),
    priorite = COALESCE(priorite, 'NORMAL'),
    notes = COALESCE(notes, '')
WHERE om_numero IS NULL OR titre IS NULL;

-- Verify columns were added
SELECT column_name, data_type, is_nullable
FROM information_schema.columns 
WHERE table_name = 'ordres_maintenance'
AND column_name IN ('om_numero', 'titre', 'priorite', 'duree_estimee', 'notes', 'cout_estime', 'cout_reel', 'created_at', 'updated_at')
ORDER BY column_name;
