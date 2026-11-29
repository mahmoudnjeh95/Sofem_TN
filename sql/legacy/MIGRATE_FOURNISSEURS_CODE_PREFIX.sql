-- One-time migration: rename legacy FOUR-XXX codes to FOURN-XXX
-- Safe to run multiple times (idempotent) — only affects codes that start with 'FOUR-'
-- and NOT already starting with 'FOURN-' (which the LIKE 'FOUR-%' pattern also matches).
-- The replacement replaces the first 5 chars ('FOUR-') with 'FOURN-'.

BEGIN;

UPDATE fournisseurs
SET code = 'FOURN-' || SUBSTRING(code FROM 6)
WHERE code LIKE 'FOUR-%'
  AND code NOT LIKE 'FOURN-%';

-- Verify result
SELECT code FROM fournisseurs WHERE code LIKE 'FOUR%' ORDER BY code;

COMMIT;
