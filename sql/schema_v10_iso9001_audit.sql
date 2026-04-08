-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES v10.0 — ISO 9001 Audit Trail & Price Snapshots
-- Complete audit logging for regulatory compliance and price immutability
-- SMARTMOVE · Mahmoud Njeh
-- ════════════════════════════════════════════════════════════════════════════════

-- ─ ISO 9001 AUDIT LOG (Complete activity trail) ─────────────────────────────
-- Required for ISO 9001: who, when, what, where, why
CREATE TABLE IF NOT EXISTS audit_log (
    id                  SERIAL PRIMARY KEY,
    
    -- WHO (User information)
    user_id             INTEGER REFERENCES users(id) ON DELETE SET NULL,
    user_nom            VARCHAR(100),
    user_email          VARCHAR(100),
    user_role           VARCHAR(50),
    
    -- WHEN
    timestamp_utc       TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    date_local          DATE DEFAULT CURRENT_DATE,
    time_local          TIME DEFAULT CURRENT_TIME,
    
    -- WHAT (Action details)
    action_type         VARCHAR(50) NOT NULL COMMENT 'CREATE, UPDATE, DELETE, APPROVE, REJECT, etc.',
    entity_type         VARCHAR(50) NOT NULL COMMENT 'FACTURE, OF, MATERIAU, PRODUIT, etc.',
    entity_id           INTEGER,
    entity_numero       VARCHAR(100) COMMENT 'Reference number (invoice #, OF #, etc.)',
    
    -- WHERE (Technical details)
    ip_address          VARCHAR(45),
    user_agent          TEXT,
    application_module  VARCHAR(100),
    
    -- BEFORE → AFTER
    old_value           JSON COMMENT 'Previous state before change',
    new_value           JSON COMMENT 'New state after change',
    changes_summary     VARCHAR(500) COMMENT 'Human-readable summary of changes',
    
    -- WHY (Reason & justification)
    reason              VARCHAR(500),
    approval_status     VARCHAR(50) COMMENT 'PENDING, APPROVED, REJECTED',
    approved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    approval_timestamp  TIMESTAMP WITH TIME ZONE,
    
    -- Attachment for non-conformant actions
    attachment_url      VARCHAR(500),
    
    -- Indexes for quick filtering
    INDEX idx_user (user_id),
    INDEX idx_entity (entity_type, entity_id),
    INDEX idx_action (action_type),
    INDEX idx_timestamp (timestamp_utc DESC),
    INDEX idx_date (date_local DESC),
    INDEX idx_numero (entity_numero)
);

-- ─ PRICE HISTORY WITH ISO 9001 TRACEABILITY ──────────────────────────────
-- Track every price change with full audit trail
CREATE TABLE IF NOT EXISTS price_history (
    id                  SERIAL PRIMARY KEY,
    
    -- Entity reference
    entity_type         VARCHAR(50) NOT NULL COMMENT 'MATERIAU, PRODUIT',
    entity_id           INTEGER NOT NULL,
    entity_code         VARCHAR(100),
    entity_nom          VARCHAR(200),
    
    -- Price change details
    price_ancien        DECIMAL(12,4) NOT NULL,
    price_nouveau       DECIMAL(12,4) NOT NULL,
    prix_difference     DECIMAL(12,4) GENERATED ALWAYS AS (price_nouveau - price_ancien) STORED,
    pourcentage_change  DECIMAL(5,2) GENERATED ALWAYS AS (
        CASE WHEN price_ancien > 0 
        THEN ((price_nouveau - price_ancien) / price_ancien * 100)
        ELSE 0 
        END
    ) STORED,
    
    -- Audit trail
    changed_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    changed_by_nom      VARCHAR(100),
    reason_change       VARCHAR(500),
    date_changement     DATE NOT NULL DEFAULT CURRENT_DATE,
    timestamp_changement TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Approval workflow
    approval_status     VARCHAR(50) DEFAULT 'PENDING' COMMENT 'PENDING, APPROVED, REJECTED',
    approved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    approval_reason     VARCHAR(500),
    approval_timestamp  TIMESTAMP WITH TIME ZONE,
    
    -- Impact analysis
    documents_affected  INTEGER DEFAULT 0 COMMENT 'Count of affected invoices/OFs',
    impact_analysis_json JSON COMMENT 'Details of affected documents',
    
    INDEX idx_entity (entity_type, entity_id),
    INDEX idx_date (date_changement DESC),
    INDEX idx_approval (approval_status)
);

-- ─ DOCUMENT SNAPSHOT REGISTRY ────────────────────────────────────────────
-- Keep track of what was snapshotted and when
CREATE TABLE IF NOT EXISTS document_snapshot_registry (
    id                  SERIAL PRIMARY KEY,
    
    -- Document reference
    document_type       VARCHAR(50) NOT NULL COMMENT 'FACTURE, OF, FICHE, DEVIS',
    document_id         INTEGER,
    document_numero     VARCHAR(100),
    
    -- Snapshot metadata
    snapshot_created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    snapshot_created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    snapshot_created_by_nom VARCHAR(100),
    
    -- Data snapshots
    products_snapshot   JSON COMMENT 'All product prices at snapshot time',
    materials_snapshot  JSON COMMENT 'All material prices at snapshot time',
    labor_rates_snapshot JSON COMMENT 'All labor rates at snapshot time',
    
    -- Immutability lock
    is_locked           BOOLEAN DEFAULT FALSE COMMENT 'Once locked, cannot be changed',
    locked_at           TIMESTAMP WITH TIME ZONE,
    locked_by_user_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    
    -- Content hash for tampering detection
    content_hash        VARCHAR(64) COMMENT 'SHA-256 of document content for integrity check',
    
    -- Attachment
    snapshot_json       JSON COMMENT 'Complete snapshot of all related data',
    
    INDEX idx_document (document_type, document_id),
    INDEX idx_created (snapshot_created_at DESC),
    INDEX idx_locked (is_locked)
);

-- ─ PRICE SNAPSHOT CACHE (Denormalized for fast lookup) ────────────────────
-- Current product and material prices (updated when prices change)
-- Used to link old documents to their historical prices
CREATE TABLE IF NOT EXISTS price_snapshot_cache (
    id                  SERIAL PRIMARY KEY,
    
    -- Entity
    entity_type         VARCHAR(50) NOT NULL,
    entity_id           INTEGER NOT NULL,
    
    -- Snapshot
    price_at_date       DECIMAL(12,4) NOT NULL,
    snapshot_date       DATE NOT NULL,
    
    -- Validity
    valid_from          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    valid_to            TIMESTAMP WITH TIME ZONE,
    is_current          BOOLEAN DEFAULT TRUE,
    
    UNIQUE (entity_type, entity_id, snapshot_date),
    INDEX idx_entity_date (entity_type, entity_id, snapshot_date DESC)
);

-- ─ NON-CONFORMANCE LOG (For quality compliance) ─────────────────────────
-- Track system errors, conflicts, or manual overrides
CREATE TABLE IF NOT EXISTS non_conformance_log (
    id                  SERIAL PRIMARY KEY,
    
    -- Non-conformance details
    conflict_type       VARCHAR(100) NOT NULL COMMENT 'PRICE_CHANGE_ON_LOCKED_DOC, MISSING_SNAPSHOT, etc.',
    severity            VARCHAR(50) COMMENT 'LOW, MEDIUM, HIGH, CRITICAL',
    description         TEXT NOT NULL,
    
    -- Related entities
    affected_document_type VARCHAR(50),
    affected_document_id INTEGER,
    affected_user_id    INTEGER,
    
    -- Resolution
    status              VARCHAR(50) DEFAULT 'OPEN' COMMENT 'OPEN, RESOLVED, WAIVED',
    resolution_note     VARCHAR(500),
    resolved_at         TIMESTAMP WITH TIME ZONE,
    resolved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    
    -- Audit
    created_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    created_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    
    INDEX idx_type (conflict_type),
    INDEX idx_status (status),
    INDEX idx_created (created_at DESC)
);

-- ─ OPERATEUR RATE HISTORY (Labor cost snapshots) ──────────────────────
-- Track operator hourly/piece rates changes for cost integrity
CREATE TABLE IF NOT EXISTS operateur_rate_history (
    id                  SERIAL PRIMARY KEY,
    
    operateur_id        INTEGER NOT NULL REFERENCES operateurs(id) ON DELETE CASCADE,
    
    -- Rate change
    taux_horaire_ancien DECIMAL(8,3),
    taux_horaire_nouveau DECIMAL(8,3),
    taux_piece_ancien   DECIMAL(8,3),
    taux_piece_nouveau  DECIMAL(8,3),
    
    -- Audit
    changed_by_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reason_change       VARCHAR(500),
    date_changement     DATE NOT NULL DEFAULT CURRENT_DATE,
    timestamp_changement TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Approval
    approval_status     VARCHAR(50) DEFAULT 'APPROVED',
    
    INDEX idx_operateur (operateur_id),
    INDEX idx_date (date_changement DESC)
);

-- ════════════════════════════════════════════════════════════════════════════════
-- MIGRATION: Add snapshot columns to existing tables
-- ════════════════════════════════════════════════════════════════════════════════

-- Factures: Add snapshot reference and immutability lock
ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS snapshot_id INTEGER REFERENCES document_snapshot_registry(id) ON DELETE SET NULL;
ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS is_locked BOOLEAN DEFAULT FALSE;
ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS locked_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS locked_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE factures_achat ADD COLUMN IF NOT EXISTS price_snapshot_date DATE COMMENT 'Date when prices were snapshot';

-- OFs: Add snapshot references
ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS snapshot_id INTEGER REFERENCES document_snapshot_registry(id) ON DELETE SET NULL;
ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS is_locked BOOLEAN DEFAULT FALSE;
ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS locked_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS locked_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS price_snapshot_date DATE;

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_audit_log_user ON audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_timestamp ON audit_log(timestamp_utc DESC);
CREATE INDEX IF NOT EXISTS idx_price_history_entity ON price_history(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_document_snapshot ON document_snapshot_registry(document_type, document_id);

-- ════════════════════════════════════════════════════════════════════════════════
-- GRANTS (For PostgreSQL security — adjust user as needed)
-- ════════════════════════════════════════════════════════════════════════════════

-- GRANT SELECT, INSERT ON audit_log TO sofem_app_user;
-- GRANT SELECT, INSERT ON price_history TO sofem_app_user;
-- GRANT SELECT, INSERT ON document_snapshot_registry TO sofem_app_user;
-- GRANT SELECT ON price_snapshot_cache TO sofem_app_user;
-- GRANT SELECT, INSERT, UPDATE ON non_conformance_log TO sofem_app_user;

-- ════════════════════════════════════════════════════════════════════════════════
-- VERIFICATION QUERIES
-- ════════════════════════════════════════════════════════════════════════════════

-- View: Audit trail summary for a document
-- SELECT * FROM audit_log WHERE entity_type = 'FACTURE' AND entity_id = 1 ORDER BY timestamp_utc DESC;

-- View: Price change history
-- SELECT * FROM price_history WHERE entity_type = 'PRODUIT' ORDER BY timestamp_changement DESC LIMIT 50;

-- View: Locked documents
-- SELECT document_type, document_numero, locked_at, locked_by_nom FROM document_snapshot_registry WHERE is_locked = TRUE;

-- View: Non-conformances
-- SELECT * FROM non_conformance_log WHERE status = 'OPEN' ORDER BY created_at DESC;
