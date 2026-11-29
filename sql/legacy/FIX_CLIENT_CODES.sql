-- ============================================================================
-- FIX CLIENT CODES - Replace/Add code values with sequential CLT-### codes
-- ============================================================================
--
-- Issue: Client CODE column was missing from the database schema!
--   - Backend (routes/clients.py) expects a "code" column
--   - DEPLOY_POSTGRESQL14_COMPLETE.sql never created this column
--   - UI shows "undefined" because the column doesn't exist yet
--
-- Pattern: Codes should be CLT-001, CLT-002, CLT-003, etc.
-- Solution: Add column first, then generate sequential codes
--
-- ============================================================================

-- Step 1: Add the code column if missing
ALTER TABLE clients 
ADD COLUMN IF NOT EXISTS code VARCHAR(20);

-- Step 2: Check current state
SELECT COUNT(*) as total_clients, 
       COUNT(CASE WHEN code IS NULL OR code = '' THEN 1 END) as null_or_empty_codes,
       COUNT(CASE WHEN code IS NOT NULL AND code != '' THEN 1 END) as valid_codes
FROM clients;

-- Step 2: Identify problematic rows
SELECT id, nom, code, actif, created_at FROM clients 
WHERE code IS NULL OR code = '' 
ORDER BY id;

-- ============================================================================
-- SOLUTION: Generate and assign codes (Choose ONE approach below)
-- ============================================================================

-- APPROACH A: Update NULL/empty codes with sequential CLT-### based on id order
-- Use this if you want codes to match the client ID order
WITH numbered_clients AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY id) as rn
  FROM clients
  WHERE code IS NULL OR code = ''
)
UPDATE clients c
SET code = 'CLT-' || LPAD(CAST(nc.rn AS TEXT), 3, '0')
FROM numbered_clients nc
WHERE c.id = nc.id;

-- After applying update, verify:
SELECT id, nom, code FROM clients ORDER BY id;

-- ============================================================================
-- ALTERNATIVE APPROACH B: If clients already have partial codes
-- Update only completely NULL values, keeping existing valid codes
-- ============================================================================

-- This approach only updates clients with truly NULL codes:
-- WITH numbered_clients AS (
--   SELECT id, ROW_NUMBER() OVER (ORDER BY id) as rn
--   FROM clients
--   WHERE code IS NULL
-- )
-- UPDATE clients c
-- SET code = 'CLT-' || LPAD(CAST(nc.rn AS TEXT), 3, '0')
-- FROM numbered_clients nc
-- WHERE c.id = nc.id;

-- ============================================================================
-- ALTERNATIVE APPROACH C: Ensure no duplicates and regenerate all
-- Use this if you want to completely regenerate all codes from scratch
-- ============================================================================

-- This approach will regenerate all codes (USE WITH CAUTION - may break references)
-- WITH numbered_clients AS (
--   SELECT id, ROW_NUMBER() OVER (ORDER BY id) as rn
--   FROM clients
-- )
-- UPDATE clients c
-- SET code = 'CLT-' || LPAD(CAST(nc.rn AS TEXT), 3, '0')
-- FROM numbered_clients nc
-- WHERE c.id = nc.id;

-- ============================================================================
-- Step 3: Add constraint to prevent future NULL codes
-- ============================================================================

-- Uncomment this after verifying all codes are populated:
-- ALTER TABLE clients ADD CONSTRAINT clients_code_not_null CHECK (code IS NOT NULL);
-- ALTER TABLE clients ADD CONSTRAINT clients_code_unique UNIQUE(code);

-- ============================================================================
-- Final verification
-- ============================================================================
SELECT COUNT(*) as total_clients, 
       COUNT(CASE WHEN code IS NULL OR code = '' THEN 1 END) as still_null,
       COUNT(CASE WHEN code LIKE 'CLT-%' THEN 1 END) as clt_format
FROM clients;

-- List all clients with their new codes
SELECT id, code, nom, email, ville FROM clients ORDER BY id;
