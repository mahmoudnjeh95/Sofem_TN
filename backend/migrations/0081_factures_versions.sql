-- An issued invoice changed by a manager (new price, same number): each replaced version is kept whole, with who and why.
-- rollback: none, additive (the previous release ignores the table)
CREATE TABLE IF NOT EXISTS facture_versions (
    id          SERIAL PRIMARY KEY,
    facture_id  INTEGER NOT NULL REFERENCES factures(id) ON DELETE CASCADE,
    contenu     JSONB NOT NULL,
    motif       TEXT NOT NULL,
    par_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    par_nom     VARCHAR(200),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_facture_versions_facture ON facture_versions(facture_id);
