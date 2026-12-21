-- rollback: ALTER TABLE <t> DROP TRIGGER trg_bump_version, DROP COLUMN version for devis, commandes_client, bons_commande, factures, ordres_fabrication; old code ignores the column, so rolling back code needs no schema change.
-- Optimistic locking: a version number on the documents several people can edit.
-- It goes up by one on every UPDATE of the row (trigger), so a client that read version N and saves
-- with `If-Match: "N"` is refused (409 VERSION_CONFLICT) when someone else saved in between
-- (backend/concurrency.py). A client that sends no If-Match behaves exactly as before.
CREATE OR REPLACE FUNCTION bump_row_version() RETURNS trigger AS $$
BEGIN
    -- unless the statement set the version itself
    IF NEW.version IS NOT DISTINCT FROM OLD.version THEN
        NEW.version := OLD.version + 1;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['devis', 'commandes_client', 'bons_commande', 'factures', 'ordres_fabrication'] LOOP
        EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1', t);
        EXECUTE format('DROP TRIGGER IF EXISTS trg_bump_version ON %I', t);
        EXECUTE format('CREATE TRIGGER trg_bump_version BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION bump_row_version()', t);
    END LOOP;
END $$;
