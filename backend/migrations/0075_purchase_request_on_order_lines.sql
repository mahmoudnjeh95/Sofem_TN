-- The purchase request each price-request line and each order line answers, so that ordering from a price
-- request closes the right requests. Nullable, no backfill: existing documents keep an empty link.
-- rollback: none, additive (the previous release ignores both columns)
ALTER TABLE demande_prix_lignes ADD COLUMN IF NOT EXISTS da_id BIGINT REFERENCES demandes_achat(id) ON DELETE SET NULL;
ALTER TABLE bc_lignes ADD COLUMN IF NOT EXISTS da_id BIGINT REFERENCES demandes_achat(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_bc_lignes_da ON bc_lignes (da_id) WHERE da_id IS NOT NULL;
