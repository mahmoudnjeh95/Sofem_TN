-- Recurring charges with a chosen frequency (rent, insurance, leasing…):
-- every `periodicite` months starting from `mois_debut` (YYYY-MM), until `mois_fin` if set.
-- Existing rows stay monthly with no start month (due every month, as before).
ALTER TABLE charges_recurrentes ADD COLUMN IF NOT EXISTS periodicite INTEGER NOT NULL DEFAULT 1;
ALTER TABLE charges_recurrentes ADD COLUMN IF NOT EXISTS mois_debut CHAR(7);
ALTER TABLE charges_recurrentes ADD COLUMN IF NOT EXISTS mois_fin CHAR(7);
ALTER TABLE charges_recurrentes ADD COLUMN IF NOT EXISTS timbre NUMERIC(15,3) NOT NULL DEFAULT 0;
