-- rollback: ALTER TABLE users DROP COLUMN mfa_pending_secret, mfa_pending_at, mfa_last_step, mfa_enrolled_at. Sealed MFA secrets in users.mfa_secret ('enc1:') are unreadable by pre-0067 code: roll back the code only together with a reset of MFA for enrolled users.
-- Self-service MFA enrolment (backend/mfa.py).
--   mfa_pending_secret / mfa_pending_at  a new secret waiting for a confirming code (the active MFA keeps working meanwhile)
--   mfa_last_step                        the last TOTP time step accepted: a code is good once (no replay)
--   mfa_enrolled_at                      when the user confirmed their enrolment
-- mfa_secret now holds a SEALED value ("enc1:..."), mfa_backup_codes keyed hashes ("bc1:..."): sealed at start-up for
-- accounts enrolled before this change.
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS mfa_pending_secret VARCHAR(255),
    ADD COLUMN IF NOT EXISTS mfa_pending_at     TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS mfa_last_step      BIGINT,
    ADD COLUMN IF NOT EXISTS mfa_enrolled_at    TIMESTAMPTZ;
