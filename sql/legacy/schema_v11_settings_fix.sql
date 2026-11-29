-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES v10.0 — Settings Table Definition
-- Required for application configuration management
-- ════════════════════════════════════════════════════════════════════════════════

-- ─ Settings Table (Application Configuration) ────────────────────────────────
CREATE TABLE IF NOT EXISTS settings (
    id          SERIAL PRIMARY KEY,
    cle         VARCHAR(100) NOT NULL UNIQUE,              -- Setting key
    valeur      TEXT DEFAULT '',                           -- Setting value
    type        VARCHAR(20) DEFAULT 'string',              -- Type: string, number, boolean
    groupe      VARCHAR(50) DEFAULT 'general',             -- Grouping for UI organization
    label       VARCHAR(200),                              -- Human-readable label
    description TEXT,                                      -- Description for help text
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ─ Indexes for Settings ───────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_settings_cle ON settings(cle);
CREATE INDEX IF NOT EXISTS idx_settings_groupe ON settings(groupe);

-- ─ Default Settings ──────────────────────────────────────────────────────────
-- Insert default settings if they don't exist
INSERT INTO settings (cle, valeur, type, groupe, label, description) VALUES
    ('app_name', 'SOFEM MES v10.0', 'string', 'general', 'Application Name', 'Name of the application'),
    ('app_version', '10.0', 'string', 'general', 'Application Version', 'Current version'),
    ('currency', 'TND', 'string', 'general', 'Currency', 'Default currency'),
    ('decimal_places', '3', 'number', 'general', 'Decimal Places', 'Precision for prices'),
    ('date_format', 'dd/MM/yyyy', 'string', 'general', 'Date Format', 'ISO or dd/MM/yyyy'),
    ('enable_audit', 'true', 'boolean', 'security', 'Enable Audit Log', 'Track all user actions'),
    ('enable_snapshots', 'true', 'boolean', 'data', 'Enable Price Snapshots', 'Freeze prices for historical reference'),
    ('maintenance_mode', 'false', 'boolean', 'system', 'Maintenance Mode', 'Disable user access during maintenance'),
    ('max_upload_size', '104857600', 'number', 'system', 'Max Upload Size (bytes)', 'Maximum file upload size'),
    ('default_timezone', 'Africa/Tunis', 'string', 'general', 'Default Timezone', 'Server timezone')
ON CONFLICT (cle) DO NOTHING;  -- Don't duplicate if settings already exist
