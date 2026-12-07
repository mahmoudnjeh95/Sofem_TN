-- Username + password sign-in (see backend/password_policy.py).
-- users.password_hash already exists in the baseline but was never used by the application.
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash varchar(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT FALSE;

-- Never trust a value nobody set through the new flow: anything that is not a bcrypt hash is dropped.
UPDATE users SET password_hash = NULL
 WHERE password_hash IS NOT NULL AND password_hash !~ '^\$2[aby]\$\d\d\$.{53}$';

-- Seeded administrator account: username "admin", password given by the owner (stored as a bcrypt hash).
-- Created when missing; an existing "admin" account that never had a password gets this one, the ADMIN
-- role and is reactivated. An account whose password was already set through the app is left alone.
INSERT INTO users (username, nom, prenom, role, password_hash, password_changed_at, actif)
SELECT 'admin', 'SOFEM', 'Administrateur', 'ADMIN',
       '$2b$12$XVQLVta5EZW3HOb2RjhcUeVKcfUGbK4IFd4fMOKaLo7PfP3G0IGma', now(), TRUE
 WHERE NOT EXISTS (SELECT 1 FROM users WHERE LOWER(username) = 'admin');

UPDATE users
   SET password_hash = '$2b$12$XVQLVta5EZW3HOb2RjhcUeVKcfUGbK4IFd4fMOKaLo7PfP3G0IGma',
       password_changed_at = now(), role = 'ADMIN', actif = TRUE, must_change_password = FALSE
 WHERE LOWER(username) = 'admin' AND password_changed_at IS NULL;
