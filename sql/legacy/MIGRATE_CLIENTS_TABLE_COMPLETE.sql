-- ============================================================================
-- COMPLETE CLIENTS TABLE MIGRATION
-- ============================================================================
-- This migration ensures the clients table has all required columns:
-- - code (VARCHAR 20, UNIQUE)
-- - email (VARCHAR 200)
-- - notes (TEXT)
-- - actif (BOOLEAN, default TRUE)
--
-- THEN populates codes using auto-increment logic:
-- - Finds max existing numeric code
-- - Assigns next sequence to clients without codes
-- ============================================================================

-- Step 1: Add all missing columns
ALTER TABLE clients ADD COLUMN IF NOT EXISTS code VARCHAR(20) UNIQUE;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS email VARCHAR(200);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS actif BOOLEAN DEFAULT TRUE;

-- Step 2: Check status before migration
SELECT 
  COUNT(*) as total_clients,
  COUNT(CASE WHEN code IS NULL OR code = '' THEN 1 END) as without_code,
  COUNT(CASE WHEN email IS NULL THEN 1 END) as without_email,
  COUNT(CASE WHEN notes IS NULL THEN 1 END) as without_notes
FROM clients;

-- Step 3: Auto-generate codes for clients without them
-- Logic: Find max existing code number, then increment sequence
WITH code_numbers AS (
  SELECT 
    COALESCE(
      MAX(CAST(SUBSTRING(code FROM '[0-9]+') AS INTEGER)), 
      0
    ) as max_num
  FROM clients
  WHERE code ~ 'CLT-[0-9]+'
),
numbered_clients AS (
  SELECT 
    id,
    ROW_NUMBER() OVER (ORDER BY id) as rn,
    (SELECT max_num FROM code_numbers) as start_num
  FROM clients
  WHERE code IS NULL OR code = ''
)
UPDATE clients c
SET code = 'CLT-' || LPAD(
  CAST((SELECT start_num + rn FROM numbered_clients WHERE id = c.id) AS TEXT), 
  3, 
  '0'
)
WHERE c.id IN (SELECT id FROM numbered_clients);

-- Step 4: Verify the migration
SELECT 
  COUNT(*) as total_clients,
  COUNT(CASE WHEN code IS NULL OR code = '' THEN 1 END) as still_without_code,
  COUNT(CASE WHEN code ~ 'CLT-[0-9]+' THEN 1 END) as with_proper_code,
  COUNT(DISTINCT code) as unique_codes,
  MAX(CAST(SUBSTRING(code FROM '[0-9]+') AS INTEGER)) as highest_code_number
FROM clients;

-- Step 5: Display all clients with their new codes
SELECT id, code, nom, email, ville, actif FROM clients ORDER BY id;

-- Step 6: (Optional) Add constraints to enforce data integrity
-- ALTER TABLE clients ADD CONSTRAINT clients_code_not_null CHECK (code IS NOT NULL);
-- ALTER TABLE clients ADD CONSTRAINT clients_code_unique_enforce UNIQUE(code);
-- ALTER TABLE clients ADD CONSTRAINT clients_email_format CHECK (email ~ '.*@.*' OR email IS NULL);
