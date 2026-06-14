-- Add missing notes column to machines table (ported from MySQL schema)
ALTER TABLE machines ADD COLUMN IF NOT EXISTS notes TEXT;
