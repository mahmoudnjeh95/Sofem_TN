-- rollback: none, additive (the previous release ignores the column)
-- Parts scrapped on an operation, declared when it is finished.
ALTER TABLE of_operations ADD COLUMN IF NOT EXISTS quantite_rebut NUMERIC(12,3) NOT NULL DEFAULT 0;
