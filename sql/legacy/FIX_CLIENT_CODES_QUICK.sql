-- ============================================================================
-- FIX CLIENT CODES - QUICK EXECUTION VERSION
-- ============================================================================
-- IMPORTANT: The "code" column was missing from the clients table schema!
-- This script will:
-- 1. Add the code column if it doesn't exist
-- 2. Populate it with CLT-001, CLT-002, CLT-003, etc.
-- 3. Maintain the order based on client ID
-- ============================================================================

-- Step 1: Add the code column (if missing)
ALTER TABLE clients 
ADD COLUMN IF NOT EXISTS code VARCHAR(20);

-- Step 2: Check how many clients need code assignment
SELECT COUNT(*) as total_clients, 
       COUNT(CASE WHEN code IS NULL OR code = '' THEN 1 END) as clients_needing_codes
FROM clients;

-- Step 3: Apply the fix - Assign sequential CLT-### pattern codes using CTE
WITH numbered_clients AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY id) as rn
  FROM clients
  WHERE code IS NULL OR code = ''
)
UPDATE clients c
SET code = 'CLT-' || LPAD(CAST(nc.rn AS TEXT), 3, '0')
FROM numbered_clients nc
WHERE c.id = nc.id;

-- Step 4: Verify the fix was successful
SELECT id, code, nom, email, ville FROM clients ORDER BY id;

-- Step 5: Final verification - all codes should now be populated
SELECT COUNT(*) as total_clients, 
       COUNT(CASE WHEN code IS NULL OR code = '' THEN 1 END) as still_broken,
       COUNT(CASE WHEN code LIKE 'CLT-%' THEN 1 END) as now_fixed
FROM clients;
