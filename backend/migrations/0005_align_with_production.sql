-- Align a database built from migrations with what production (Neon) already has.
-- Found by diffing the live schema against a migration-built one. Idempotent, and a
-- no-op on production. Each step is tolerant: if existing data blocks it, a NOTICE is
-- raised and the migration continues instead of failing the boot.

-- users.operateur_id -> operateurs(id) (present on production, missing from the baseline)
DO $mig$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'users'::regclass AND contype = 'f'
          AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (operateur_id) REFERENCES operateurs(id)%'
    ) THEN
        -- clear dangling references so the constraint can be added
        UPDATE users SET operateur_id = NULL
        WHERE operateur_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM operateurs o WHERE o.id = users.operateur_id);
        ALTER TABLE users ADD CONSTRAINT users_operateur_id_fkey
            FOREIGN KEY (operateur_id) REFERENCES operateurs(id) ON DELETE SET NULL;
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE '0005: users.operateur_id FK skipped: %', SQLERRM;
END
$mig$;

-- of_completed_materials.materiel_nom is NOT NULL on production
DO $mig$
BEGIN
    UPDATE of_completed_materials SET materiel_nom = '' WHERE materiel_nom IS NULL;
    ALTER TABLE of_completed_materials ALTER COLUMN materiel_nom SET NOT NULL;
EXCEPTION WHEN others THEN
    RAISE NOTICE '0005: of_completed_materials.materiel_nom NOT NULL skipped: %', SQLERRM;
END
$mig$;
