-- ============================================================================
-- COMPLETE CLIENT TABLE FIX - Add missing columns and populate codes
-- ============================================================================
-- Issues:
--   1. Missing 'email' and 'notes' columns in clients table
--   2. Missing 'code' column needs to be populated with auto-increment logic
-- ============================================================================

-- Step 1: Add missing columns to clients table
ALTER TABLE clients ADD COLUMN IF NOT EXISTS code VARCHAR(20);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS email VARCHAR(200);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS notes TEXT;

-- Step 2: Check current state
SELECT COUNT(*) as total_clients FROM clients;
SELECT COUNT(*) as clients_without_code FROM clients WHERE code IS NULL OR code = '';

-- Step 3: Populate client codes with auto-increment logic
-- Find the highest numeric code and increment from there
WITH code_numbers AS (
  SELECT 
    COALESCE(
      MAX(
        CAST(
          SUBSTRING(code FROM '[0-9]+') 
          AS INTEGER
        )
      ), 
      0
    ) as max_code_num
  FROM clients
  WHERE code ~ 'CLT-[0-9]+'
),
numbered_clients AS (
  SELECT 
    id,
    ROW_NUMBER() OVER (ORDER BY id) as rn,
    (SELECT max_code_num FROM code_numbers) as base_num
  FROM clients
  WHERE code IS NULL OR code = ''
)
UPDATE clients c
SET code = 'CLT-' || LPAD(
  CAST(
    (SELECT base_num + rn FROM numbered_clients WHERE id = c.id)
  AS TEXT), 
  3, 
  '0'
)
WHERE c.id IN (SELECT id FROM numbered_clients);

-- Step 4: Verify the codes were assigned
SELECT id, code, nom, email, ville FROM clients ORDER BY id;

-- Step 5: Show final statistics
SELECT 
  COUNT(*) as total_clients,
  COUNT(CASE WHEN code IS NULL OR code = '' THEN 1 END) as still_no_code,
  COUNT(CASE WHEN code ~ 'CLT-[0-9]+' THEN 1 END) as total_with_clt_code,
  COUNT(DISTINCT code) as unique_codes,
  MAX(CAST(SUBSTRING(code FROM '[0-9]+') AS INTEGER)) as highest_code_number
FROM clients;

-- Optional: Add constraints to prevent future issues
-- ALTER TABLE clients ADD CONSTRAINT clients_code_not_null CHECK (code IS NOT NULL);
-- ALTER TABLE clients ADD CONSTRAINT clients_code_unique UNIQUE(code);
