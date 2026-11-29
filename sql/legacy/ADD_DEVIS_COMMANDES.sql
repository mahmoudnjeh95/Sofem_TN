-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES — Devis (quotations) → Commandes Client (sales orders)
-- Adds the order-to-cash front end: quote a customer with line items, accept it,
-- and convert it into a sales order. Totals use the same fiscal math as invoices.
-- Idempotent — also applied automatically on startup by _run_column_migrations().
-- ════════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS devis (
    id            SERIAL PRIMARY KEY,
    numero        VARCHAR(50) NOT NULL UNIQUE,           -- DEV-YYYY-NNN
    client_id     INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    client_nom    VARCHAR(255),
    date_devis    DATE NOT NULL DEFAULT CURRENT_DATE,
    date_validite DATE,
    montant_ht    NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_fodec NUMERIC(15,3) NOT NULL DEFAULT 0,
    taux_tva      NUMERIC(6,3)  NOT NULL DEFAULT 19,
    montant_tva   NUMERIC(15,3) NOT NULL DEFAULT 0,
    timbre        NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_ttc   NUMERIC(15,3) NOT NULL DEFAULT 0,
    statut        VARCHAR(20) NOT NULL DEFAULT 'BROUILLON', -- BROUILLON, ENVOYE, ACCEPTE, REFUSE, EXPIRE, CONVERTI
    notes         TEXT,
    created_by    INTEGER,
    created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devis_lignes (
    id               SERIAL PRIMARY KEY,
    devis_id         INTEGER NOT NULL REFERENCES devis(id) ON DELETE CASCADE,
    produit_id       INTEGER REFERENCES produits(id) ON DELETE SET NULL,
    designation      VARCHAR(500) NOT NULL,
    quantite         NUMERIC(15,3) NOT NULL DEFAULT 1,
    prix_unitaire_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_ht       NUMERIC(15,3) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS commandes_client (
    id                    SERIAL PRIMARY KEY,
    numero                VARCHAR(50) NOT NULL UNIQUE,    -- CMD-YYYY-NNN
    devis_id              INTEGER REFERENCES devis(id) ON DELETE SET NULL,
    client_id             INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    client_nom            VARCHAR(255),
    date_commande         DATE NOT NULL DEFAULT CURRENT_DATE,
    date_livraison_prevue DATE,
    montant_ht            NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_fodec         NUMERIC(15,3) NOT NULL DEFAULT 0,
    taux_tva              NUMERIC(6,3)  NOT NULL DEFAULT 19,
    montant_tva           NUMERIC(15,3) NOT NULL DEFAULT 0,
    timbre                NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_ttc           NUMERIC(15,3) NOT NULL DEFAULT 0,
    statut                VARCHAR(20) NOT NULL DEFAULT 'CONFIRMEE', -- CONFIRMEE, EN_PRODUCTION, LIVREE, FACTUREE, ANNULEE
    notes                 TEXT,
    created_by            INTEGER,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS commande_client_lignes (
    id               SERIAL PRIMARY KEY,
    commande_id      INTEGER NOT NULL REFERENCES commandes_client(id) ON DELETE CASCADE,
    produit_id       INTEGER REFERENCES produits(id) ON DELETE SET NULL,
    designation      VARCHAR(500) NOT NULL,
    quantite         NUMERIC(15,3) NOT NULL DEFAULT 1,
    prix_unitaire_ht NUMERIC(15,3) NOT NULL DEFAULT 0,
    montant_ht       NUMERIC(15,3) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_devis_client_id ON devis(client_id);
CREATE INDEX IF NOT EXISTS idx_devis_statut    ON devis(statut);
CREATE INDEX IF NOT EXISTS idx_cmd_client_id   ON commandes_client(client_id);
CREATE INDEX IF NOT EXISTS idx_cmd_statut      ON commandes_client(statut);
