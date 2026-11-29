-- Inventory & Purchasing core traceability scaffold
-- Apply on PostgreSQL/Neon before enabling the new module APIs.

ALTER TABLE materiaux
    ADD COLUMN IF NOT EXISTS lot_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS serial_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS valuation_method VARCHAR(20) NOT NULL DEFAULT 'WAC',
    ADD COLUMN IF NOT EXISTS reorder_point DECIMAL(12,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS reorder_qty DECIMAL(12,2) NOT NULL DEFAULT 0;

ALTER TABLE mouvements_stock
    ADD COLUMN IF NOT EXISTS document_type VARCHAR(30) NULL,
    ADD COLUMN IF NOT EXISTS document_id BIGINT NULL,
    ADD COLUMN IF NOT EXISTS reference VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS lot_number VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS serial_number VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS unit_cost DECIMAL(12,2) NULL;

ALTER TABLE bons_commande
    ADD COLUMN IF NOT EXISTS type VARCHAR(30) NOT NULL DEFAULT 'STANDARD',
    ADD COLUMN IF NOT EXISTS approved_by BIGINT NULL,
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP NULL,
    ADD COLUMN IF NOT EXISTS source_module VARCHAR(50) NULL;

ALTER TABLE bons_reception
    ADD COLUMN IF NOT EXISTS warehouse_location VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS received_by BIGINT NULL,
    ADD COLUMN IF NOT EXISTS posted_to_stock BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS stock_lots (
    id BIGSERIAL PRIMARY KEY,
    materiau_id BIGINT NOT NULL REFERENCES materiaux(id) ON DELETE CASCADE,
    lot_number VARCHAR(100) NOT NULL,
    serial_number VARCHAR(100) NULL,
    quantity DECIMAL(12,2) NOT NULL DEFAULT 0,
    unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
    location VARCHAR(100) NULL,
    expires_at DATE NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (materiau_id, lot_number, serial_number)
);

CREATE INDEX IF NOT EXISTS idx_stock_lots_materiau_id ON stock_lots(materiau_id);
CREATE INDEX IF NOT EXISTS idx_mouvements_stock_document ON mouvements_stock(document_type, document_id);