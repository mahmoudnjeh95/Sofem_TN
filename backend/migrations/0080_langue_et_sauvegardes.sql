-- The language each person chose, and the nightly backups proven to restore (written by .github/workflows/backup.yml).
-- rollback: none, additive (the previous release ignores both)
ALTER TABLE users ADD COLUMN IF NOT EXISTS langue VARCHAR(5);
CREATE TABLE IF NOT EXISTS sauvegardes (
    id         SERIAL PRIMARY KEY,
    faite_le   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    nom        VARCHAR(80)
);
