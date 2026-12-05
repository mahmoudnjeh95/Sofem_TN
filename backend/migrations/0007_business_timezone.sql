-- Business time zone: Tunisia (UTC+1). The database server runs on UTC, so
-- CURRENT_DATE / NOW() / DEFAULT CURRENT_TIMESTAMP were an hour behind and, between
-- midnight and 01:00, gave yesterday's date. A database-level default applies to every
-- new session, including those opened through a connection pooler.
-- Needs the database owner (Neon's default role is); skipped with a notice otherwise.
DO $$
BEGIN
    EXECUTE format('ALTER DATABASE %I SET timezone = %L', current_database(), 'Africa/Tunis');
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'migration step skipped (ALTER DATABASE SET timezone): %', SQLERRM;
END $$;
