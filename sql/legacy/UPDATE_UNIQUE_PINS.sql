-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES v9.0 — Unique PIN Assignment for All Users
-- ════════════════════════════════════════════════════════════════════════════════
-- This script assigns unique PINs to each user account

-- Unique PIN Mapping:
-- admin      → PIN: 1111
-- manager    → PIN: 2222
-- supervisor → PIN: 3333
-- operator1  → PIN: 4444
-- operator2  → PIN: 5555
-- operator3  → PIN: 6666
-- operator4  → PIN: 7777
-- quality    → PIN: 8888
-- purchase   → PIN: 9999
-- test_user  → PIN: 1234 (keep test PIN)

-- ════════════════════════════════════════════════════════════════════════════════
-- bcrypt hashes generated for each PIN (cost=12)
-- ════════════════════════════════════════════════════════════════════════════════

UPDATE users SET pin_hash = '$2b$12$dDCtCV3cJl3fNBobH/FPDuCUCIRDLpsHBsvrwp.X2WB8LGB7esASK' WHERE username = 'admin';      -- PIN: 1111

UPDATE users SET pin_hash = '$2b$12$QoNIOfHwad9JeftTTu1oSeZQ2afFX6am.5Ghk446hVNRlPDMF0cbi' WHERE username = 'manager';    -- PIN: 2222

UPDATE users SET pin_hash = '$2b$12$VSTGUG0dmzR61NuBOWfOsOTugVUoKGElGh/r5HVNgqHeE.8QTwf4O' WHERE username = 'supervisor'; -- PIN: 3333

UPDATE users SET pin_hash = '$2b$12$HhyiPz7jjiWoRhzJqDJZteYUJMrv99n5uJ0KSELcpSfAkT9RH9X66' WHERE username = 'operator1';  -- PIN: 4444

UPDATE users SET pin_hash = '$2b$12$CeRkHpJ89CLazAtBbhLgO.sAN5ATY5PSYWeByj8qbfwmjBmyv4O8O' WHERE username = 'operator2';  -- PIN: 5555

UPDATE users SET pin_hash = '$2b$12$x2RVQuacvtsUSOv6EaQPoOIGLy8P62gSSaaeoCcW9hKgvwuGZhXc.' WHERE username = 'operator3';  -- PIN: 6666

UPDATE users SET pin_hash = '$2b$12$wH.9PcpxUUqL0lWkhpoS1e84RFMdVoSxXwwxy1lwmGxbDXG29OxIK' WHERE username = 'operator4';  -- PIN: 7777

UPDATE users SET pin_hash = '$2b$12$0VCDIwXkgvd4dPDqed5XdeYZqAT4gu3PbbcXIhSPBIa0v6nJRB8Ta' WHERE username = 'quality';    -- PIN: 8888

UPDATE users SET pin_hash = '$2b$12$LSg7LVCB./0mLqGCyKv/YeCrrdUisa6zUOP2LlsqpbKIxaW1nJPge' WHERE username = 'purchase';   -- PIN: 9999

UPDATE users SET pin_hash = '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4' WHERE username = 'test_user'; -- PIN: 1234 (SHA-256, keep for testing)

-- ════════════════════════════════════════════════════════════════════════════════
-- VERIFICATION: Check that all PINs were updated
-- ════════════════════════════════════════════════════════════════════════════════

-- Run this query to verify all PINs are unique:
-- SELECT username, role, RIGHT(pin_hash, 10) as hash_suffix FROM users ORDER BY username;

-- ════════════════════════════════════════════════════════════════════════════════
