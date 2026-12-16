-- Per-customer VAT rate: NULL = the company rate (Paramètres › Fiscalité). Used for quotes,
-- orders, stock sales and OF invoices of that customer, unless the customer's VAT regime
-- removes VAT (exonéré, suspension, export) or a line carries its own rate.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS tva_defaut NUMERIC(6,3);

-- Company logo printed on PDF documents (uploaded in Paramètres › Personnalisation des documents).
-- Kept out of the settings table so the logo bytes are not loaded with every settings read.
CREATE TABLE IF NOT EXISTS pdf_assets (
    cle          VARCHAR(50) PRIMARY KEY,
    content_type VARCHAR(50) NOT NULL,
    data         BYTEA NOT NULL,
    updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
