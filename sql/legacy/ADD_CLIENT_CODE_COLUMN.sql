-- ============================================================================
-- ADD CLIENT CODE COLUMN - Fix Missing Schema Column
-- ============================================================================
-- Issue: Backend routes/clients.py expects a "code" column but the table 
--        schema in DEPLOY_POSTGRESQL14_COMPLETE.sql never defined it
-- Solution: 
--   1. Add the code column to clients table
--   2. Populate it with sequential CLT-001, CLT-002, etc. values
--   3. Add constraints to keep it unique and non-null
-- ============================================================================

-- Step 1: Check current schema
\d clients;

-- Step 2: Add the code column if it doesn't exist
-- (This will fail gracefully if column already exists)
ALTER TABLE clients 
ADD COLUMN IF NOT EXISTS code VARCHAR(20);

-- Step 3: Populate code column with sequential values (CLT-001, CLT-002, etc.) using CTE
-- (PostgreSQL doesn't allow window functions directly in UPDATE)
WITH numbered_clients AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY id) as rn
  FROM clients
  WHERE code IS NULL OR code = ''
)
UPDATE clients c
SET code = 'CLT-' || LPAD(CAST(nc.rn AS TEXT), 3, '0')
FROM numbered_clients nc
WHERE c.id = nc.id;

-- Step 4: Verify the update
SELECT id, code, nom FROM clients ORDER BY id;

-- Step 5: Make code unique and non-null (if needed)
-- Uncomment these lines AFTER verifying step 4 worked:
-- ALTER TABLE clients ADD CONSTRAINT clients_code_not_null CHECK (code IS NOT NULL);
-- ALTER TABLE clients ADD CONSTRAINT clients_code_unique UNIQUE(code);

-- Step 6: Final verification
SELECT COUNT(*) as total_clients, 
       COUNT(CASE WHEN code IS NULL OR code = '' THEN 1 END) as still_null,
       COUNT(CASE WHEN code LIKE 'CLT-%' THEN 1 END) as now_fixed,
       COUNT(DISTINCT code) as unique_codes
FROM clients;

-- Show the result
SELECT id, code, nom, email, ville FROM clients ORDER BY id;
