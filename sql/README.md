# sql/

**The database schema is defined in `backend/migrations/`.** That directory is the
single source of truth: numbered, idempotent PostgreSQL files applied in order by
`backend/migrate.py` (the app runs it at startup; you can also run it by hand with
`python backend/migrate.py`). See the "Conventions" section of the top-level
`README.md` for how to add a migration.

This directory is historical only.

- `sql/legacy/` holds the original scripts: full schema dumps, `ADD_*` / `MIGRATE_*` /
  `schema_v*` patches, `FIX_*` / `UPDATE_*` data repairs, `IMPORT_*` data loads,
  `CLEANUP_*` and `TEST_*` scripts. They are kept for reference and data recovery.
  Do not run them against a database. Several use MySQL syntax, some drop the schema,
  some contain sample data, and none are recorded in `schema_migrations`.
- The DDL from these scripts that is still needed is now in
  `backend/migrations/0001_baseline.sql` (plus `0002_app_tables_and_columns.sql` and
  `0003_route_helper_schema.sql`).
- The `*.md` notes from the same period are still here as plain documentation.

Do not add new schema files to this directory. Add a migration under `backend/migrations/` instead.
