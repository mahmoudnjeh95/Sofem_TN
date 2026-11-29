-- Migration: add RBAC/MFA/SSO columns to users
-- Apply on PostgreSQL/Neon before enabling MFA or SSO in production.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS mfa_secret VARCHAR(255) NULL,
    ADD COLUMN IF NOT EXISTS mfa_backup_codes TEXT NULL,
    ADD COLUMN IF NOT EXISTS sso_provider VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS sso_subject VARCHAR(255) NULL,
    ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP NULL;

-- Helpful indexes for lookup during auth and provisioning
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_users_sso_subject ON users (sso_subject);
