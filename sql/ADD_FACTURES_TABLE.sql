-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES — Sales Invoices Register (factures)
-- Persists customer invoices with sequential numbering (FAC-YYYY-NNN), status and
-- payment tracking. Foundation for Accounts-Receivable (créances) and TVA declaration.
-- Idempotent — also applied automatically on startup by _run_column_migrations().
-- ════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS factures (
    id            SERIAL PRIMARY KEY,
    numero        VARCHAR(50) NOT NULL UNIQUE,           -- FAC-YYYY-NNN
    of_id         INTEGER REFERENCES ordres_fabrication(id) ON DELETE SET NULL,
    client_id     INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    client_nom    VARCHAR(255),                          -- snapshot of client name
    date_facture  DATE NOT NULL DEFAULT CURRENT_DATE,
    date_echeance DATE,
    montant_ht    NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_fodec NUMERIC(15,3) NOT NULL DEFAULT 0,
    taux_tva      NUMERIC(6,3)  NOT NULL DEFAULT 19,
    montant_tva   NUMERIC(15,3) NOT NULL DEFAULT 0,
    timbre        NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_ttc   NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_paye  NUMERIC(15,3) NOT NULL DEFAULT 0,
    statut        VARCHAR(20) NOT NULL DEFAULT 'BROUILLON', -- BROUILLON, ENVOYEE, PARTIELLE, PAYEE, ANNULEE
    notes         TEXT,
    created_by    INTEGER,
    created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_factures_client_id ON factures(client_id);
CREATE INDEX IF NOT EXISTS idx_factures_statut    ON factures(statut);
CREATE INDEX IF NOT EXISTS idx_factures_date      ON factures(date_facture);
CREATE INDEX IF NOT EXISTS idx_factures_of_id     ON factures(of_id);
