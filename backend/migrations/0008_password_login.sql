-- Username + password sign-in (see backend/password_policy.py).
-- users.password_hash already exists in the baseline but was never used by the application.
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash varchar(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT FALSE;

-- Never trust a value nobody set through the new flow: anything that is not a bcrypt hash is dropped.
UPDATE users SET password_hash = NULL
 WHERE password_hash IS NOT NULL AND password_hash !~ '^\$2[aby]\$\d\d\$.{53}$';

-- The "admin" account is seeded at startup from the ADMIN_INITIAL_PASSWORD secret
-- (password_policy.seed_admin), never from a value kept in this public repository.
