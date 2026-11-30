-- PIN-only login: indexed, unique PIN fingerprint (see backend/pin_policy.py).
-- Filled on each user's next login or PIN change; NULL until then.
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_lookup text;

CREATE UNIQUE INDEX IF NOT EXISTS users_pin_lookup_active_uniq
    ON users (pin_lookup) WHERE pin_lookup IS NOT NULL AND actif = TRUE;
