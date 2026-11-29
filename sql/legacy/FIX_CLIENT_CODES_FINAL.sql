-- ============================================================================
-- FINAL FIX - Add code column and populate with sequential values
-- ============================================================================

-- Step 1: Add the code column
ALTER TABLE clients ADD COLUMN IF NOT EXISTS code VARCHAR(20);

-- Step 2: Populate with CLT-001, CLT-002, etc. using CTE
-- (PostgreSQL doesn't allow window functions in UPDATE, so we use a CTE)
WITH numbered_clients AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY id) as rn
  FROM clients
  WHERE code IS NULL OR code = ''
)
UPDATE clients c
SET code = 'CLT-' || LPAD(CAST(nc.rn AS TEXT), 3, '0')
FROM numbered_clients nc
WHERE c.id = nc.id;

-- Step 3: Verify success
SELECT id, code, nom, email FROM clients ORDER BY id;

-- Optional: Add constraint to prevent future issues
-- ALTER TABLE clients ADD CONSTRAINT clients_code_unique UNIQUE(code);
