-- Payment promises: "customer X promised to pay on <date>" with a free note (receivables follow-up).
CREATE TABLE IF NOT EXISTS promesses_paiement (
    id            SERIAL PRIMARY KEY,
    client_id     INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    date_promesse DATE NOT NULL,
    montant       NUMERIC(14,3),
    note          TEXT,
    created_by    INTEGER,
    created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_promesses_paiement_client ON promesses_paiement(client_id, id DESC);
