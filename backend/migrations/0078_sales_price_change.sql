-- Selling price changed after the invoice was issued: a complementary invoice bills the difference. It points to
-- the invoice it completes, and each of its lines to the invoice line it completes. Nullable, no backfill.
-- rollback: none, additive (the previous release ignores the columns)
ALTER TABLE factures ADD COLUMN IF NOT EXISTS facture_origine_id BIGINT REFERENCES factures(id) ON DELETE SET NULL;
ALTER TABLE facture_lignes ADD COLUMN IF NOT EXISTS ligne_origine_id INTEGER REFERENCES facture_lignes(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_factures_origine ON factures(facture_origine_id) WHERE facture_origine_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_facl_origine ON facture_lignes(ligne_origine_id) WHERE ligne_origine_id IS NOT NULL;
