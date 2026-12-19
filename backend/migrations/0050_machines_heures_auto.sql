-- Automatic machine hours: machines.compteur_heures stays the MANUAL calibration (base). The running total is
-- base + hours of COMPLETED of_operations on the machine that ended after heures_base_at (computed on read).
-- Setting the counter by hand moves heures_base_at to now, so earlier operations are never counted twice.
ALTER TABLE machines ADD COLUMN IF NOT EXISTS heures_base_at TIMESTAMP;
UPDATE machines SET heures_base_at = LOCALTIMESTAMP WHERE heures_base_at IS NULL;
ALTER TABLE machines ALTER COLUMN heures_base_at SET DEFAULT LOCALTIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_of_operations_machine_fin ON of_operations(machine_id, fin) WHERE statut = 'COMPLETED';
