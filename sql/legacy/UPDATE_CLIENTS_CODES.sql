-- ============================================================================
-- Update Client Codes for Newly Inserted Records
-- Assigns CLT-001 through CLT-054 to clients with NULL or empty codes
-- PostgreSQL-compatible using CTE with window functions
-- ============================================================================

-- Create numbered list of clients without codes, then update
WITH numbered_clients AS (
  SELECT 
    id,
    ROW_NUMBER() OVER (ORDER BY id ASC) as rn
  FROM clients
  WHERE code IS NULL OR code = ''
)
UPDATE clients 
SET code = 'CLT-' || LPAD(nc.rn::text, 3, '0')
FROM numbered_clients nc
WHERE clients.id = nc.id;

-- ──────────────────────────────────────────────────────────────────────────
-- VERIFICATION: Check updated records
-- ──────────────────────────────────────────────────────────────────────────

SELECT 'Clients with codes:' as status, COUNT(*) as count 
FROM clients 
WHERE code IS NOT NULL AND code != '';

SELECT 'Clients still without codes:' as status, COUNT(*) as count 
FROM clients 
WHERE code IS NULL OR code = '';

SELECT * FROM clients ORDER BY id ASC LIMIT 10;
