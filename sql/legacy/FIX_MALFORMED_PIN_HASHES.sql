-- =====================================================
-- DIAGNOSIS: Check for malformed PIN hashes
-- =====================================================
-- Purpose: Identify users with corrupted/malformed bcrypt hashes
-- Date: April 11, 2026
-- =====================================================

-- Find users with NULL pin_hash
SELECT id, username, nom, prenom, 'NULL_HASH' as issue
FROM users 
WHERE pin_hash IS NULL;

-- Find users with non-bcrypt hashes (could be legacy SHA256 or corrupted)
SELECT id, username, nom, prenom, 
       LENGTH(pin_hash) as hash_length,
       SUBSTRING(pin_hash, 1, 10) as hash_start,
       CASE 
           WHEN pin_hash ~ '^\$2[aby]\$[0-9]{2}\$' THEN 'bcrypt'
           WHEN LENGTH(pin_hash) = 64 THEN 'likely_sha256'
           ELSE 'unknown'
       END as hash_type,
       'POTENTIALLY_PROBLEMATIC' as issue
FROM users 
WHERE pin_hash IS NOT NULL
  AND LENGTH(pin_hash) != 60;  -- Valid bcrypt hashes are exactly 60 chars

-- Find malformed bcrypt hashes (wrong length)
SELECT id, username, nom, prenom, 
       LENGTH(pin_hash) as actual_length,
       'MALFORMED_BCRYPT' as issue
FROM users 
WHERE pin_hash LIKE '$2%$'
  AND LENGTH(pin_hash) != 60;

-- Count summary
SELECT 
    'Total users with hashes' as metric, COUNT(*) as count
FROM users WHERE pin_hash IS NOT NULL
UNION ALL
SELECT 'Null hashes', COUNT(*) FROM users WHERE pin_hash IS NULL
UNION ALL
SELECT 'Valid bcrypt (60 chars)', COUNT(*) FROM users WHERE LENGTH(pin_hash) = 60
UNION ALL
SELECT 'Invalid bcrypt (not 60 chars)', COUNT(*) FROM users WHERE pin_hash LIKE '$2%$' AND LENGTH(pin_hash) != 60
UNION ALL
SELECT 'SHA256-like hashes', COUNT(*) FROM users WHERE LENGTH(pin_hash) = 64 AND pin_hash !~ '^\$2'
UNION ALL
SELECT 'Other malformed', COUNT(*) FROM users WHERE pin_hash IS NOT NULL AND LENGTH(pin_hash) != 60 AND pin_hash !~ '^\$2' AND LENGTH(pin_hash) != 64;

-- =====================================================
-- ACTION: Reset PIN hashes for affected users
-- =====================================================
-- WARNING: Users will need to log in once with a temporary PIN to reset
-- 
-- Step 1: Back up current data
--   CREATE TABLE users_pin_backup AS SELECT id, username, pin_hash FROM users;
--
-- Step 2: Reset all malformed hashes to NULL (forces reset on next login)
--   UPDATE users SET pin_hash = NULL 
--   WHERE pin_hash IS NOT NULL AND (
--       LENGTH(pin_hash) != 60 OR 
--       (pin_hash !~ '^\$2[aby]\$[0-9]{2}\$')
--   );
--
-- Step 3: Notify users they need to re-authenticate
--
-- =====================================================
-- VERIFICATION: After login with auto-refresh, verify all hashes
-- =====================================================
SELECT id, username, nom, prenom,
       LENGTH(pin_hash) as hash_length,
       CASE 
           WHEN LENGTH(pin_hash) = 60 AND pin_hash ~ '^\$2[aby]\$[0-9]{2}\$' THEN '✓ VALID'
           ELSE '❌ INVALID'
       END as status
FROM users 
WHERE pin_hash IS NOT NULL
ORDER BY status DESC;
