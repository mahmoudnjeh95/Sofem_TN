-- A credit note lowers the withholding expected on its invoice: what was taken off is kept, to give it back if it is cancelled.
-- rollback: none, additive (the previous release ignores the columns)
ALTER TABLE avoirs ADD COLUMN IF NOT EXISTS retenue_id INTEGER REFERENCES retenues_clients(id) ON DELETE SET NULL;
ALTER TABLE avoirs ADD COLUMN IF NOT EXISTS retenue_base NUMERIC(15,3);
ALTER TABLE avoirs ADD COLUMN IF NOT EXISTS retenue_ir NUMERIC(15,3);
ALTER TABLE avoirs ADD COLUMN IF NOT EXISTS retenue_tva NUMERIC(15,3);
