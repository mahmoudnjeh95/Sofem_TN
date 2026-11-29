-- ============================================================================
-- QUICK FIX - Add missing columns and auto-increment codes
-- ============================================================================

-- Add missing columns
ALTER TABLE clients ADD COLUMN IF NOT EXISTS code VARCHAR(20);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS email VARCHAR(200);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS notes TEXT;

-- Get the highest existing code number for auto-increment
-- Find max number from existing CLT-### codes
WITH code_numbers AS (
  SELECT 
    COALESCE(
      MAX(CAST(SUBSTRING(code FROM '[0-9]+') AS INTEGER)), 
      0
    ) as max_num
  FROM clients
  WHERE code ~ 'CLT-[0-9]+'
),
-- Generate new codes starting from max_num + 1
numbered_clients AS (
  SELECT 
    id,
    ROW_NUMBER() OVER (ORDER BY id) as rn,
    (SELECT max_num FROM code_numbers) as start_num
  FROM clients
  WHERE code IS NULL OR code = ''
)
-- Update clients with new auto-incremented codes
UPDATE clients c
SET code = 'CLT-' || LPAD(
  CAST((SELECT start_num + rn FROM numbered_clients WHERE id = c.id) AS TEXT), 
  3, 
  '0'
)
WHERE c.id IN (SELECT id FROM numbered_clients);

-- Verify results
SELECT id, code, nom, email, ville FROM clients ORDER BY id;

-- Show summary
SELECT 
  COUNT(*) as total_clients,
  COUNT(CASE WHEN code ~ 'CLT-[0-9]+' THEN 1 END) as with_code,
  COUNT(CASE WHEN code IS NULL OR code = '' THEN 1 END) as without_code
FROM clients;
