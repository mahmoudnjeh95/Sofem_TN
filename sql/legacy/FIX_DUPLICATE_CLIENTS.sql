-- ============================================================================
-- Fix Duplicate Clients
-- Removes duplicate client rows from the database and prevents recurrence
-- Keeps the oldest row for each duplicate group
-- ============================================================================

BEGIN;

-- Preview duplicate groups before cleanup
SELECT
  COALESCE(NULLIF(BTRIM(code), ''), LOWER(BTRIM(nom)) || '|' || COALESCE(LOWER(BTRIM(matricule_fiscal)), '')) AS duplicate_key,
  COUNT(*) AS duplicate_count
FROM clients
GROUP BY 1
HAVING COUNT(*) > 1
ORDER BY duplicate_count DESC, duplicate_key;

-- Remove duplicates while keeping the lowest id in each group
WITH ranked_clients AS (
  SELECT
    ctid,
    id,
    ROW_NUMBER() OVER (
      PARTITION BY COALESCE(
        NULLIF(BTRIM(code), ''),
        LOWER(BTRIM(nom)) || '|' || COALESCE(LOWER(BTRIM(matricule_fiscal)), '')
      )
      ORDER BY id ASC
    ) AS rn
  FROM clients
)
DELETE FROM clients c
USING ranked_clients rc
WHERE c.ctid = rc.ctid
  AND rc.rn > 1;

-- Prevent future duplicate client codes
CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_code_unique
  ON clients (code)
  WHERE code IS NOT NULL AND BTRIM(code) <> '';

-- Final verification
SELECT COUNT(*) AS clients_total FROM clients;

SELECT
  COALESCE(NULLIF(BTRIM(code), ''), LOWER(BTRIM(nom)) || '|' || COALESCE(LOWER(BTRIM(matricule_fiscal)), '')) AS duplicate_key,
  COUNT(*) AS duplicate_count
FROM clients
GROUP BY 1
HAVING COUNT(*) > 1
ORDER BY duplicate_count DESC, duplicate_key;

COMMIT;
