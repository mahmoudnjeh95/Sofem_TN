# Releases: staging, rollback and schema checks

How a change reaches production and how to take it back. Everything here is wired in `.github/workflows/` and is inert until its secret or variable exists.

## The path of a change

1. **Pull request**: backend tests, frontend lint/build/tests, the access matrix, and **`backend/migration_lint.py`** (see below) must pass.
2. **Merge to `main`**: the same checks run, then the deploy job.
3. **Staging (optional)**: with the repository variable `STAGING_URL` and the secret `RENDER_STAGING_DEPLOY_HOOK_URL`, the commit is deployed to staging first and `scripts/smoke.py` waits until staging serves *that* commit and passes. A failing staging stops the release before production.
4. **Production**: the deploy hook, then the wait for the commit to be live, then `scripts/smoke.py` against production. The job summary names the previous production commit: that is the rollback target.

### Setting up staging (one-time, in the Render and Neon dashboards)
- A second Render web service, same repository and build/start commands as `sofem-backend`, `autoDeploy: false`, `API_ENV=production`, its own `SECRET_KEY` and `ALLOWED_HOSTS`.
- **Its own database**: a Neon branch of production (copy-on-write, includes data) or an empty project. **Never point staging at the production `DATABASE_URL`.**
- Staging should not send real e-mail or e-invoices: leave `SMTP_*` and the TTN settings empty there.
- In GitHub: variable `STAGING_URL`, secret `RENDER_STAGING_DEPLOY_HOOK_URL` (staging service > Settings > Deploy Hook).

## Migrations: every one says how to undo it

The project has no down-migrations. A deploy applies migrations at startup, while the previous release may still be running (second worker, or after a rollback). `backend/migration_lint.py` therefore requires, for every migration numbered 0068 or above:

- a header line `-- rollback: <how to undo it>` (`-- rollback: none, additive` is fine for a new nullable column or table);
- `-- breaks-previous-release: <why it is safe>` on anything the previous release cannot survive: `DROP TABLE/COLUMN`, `RENAME`, `ALTER COLUMN ... TYPE`, `SET NOT NULL`, `ADD COLUMN ... NOT NULL` without `DEFAULT`, `TRUNCATE`. Prefer two releases (add the new, switch the code, remove the old later).

Migrations 0001 to 0066 predate the check; 0061 to 0067 carry a rollback note anyway.

## Rolling back

Actions > **Rollback** > Run workflow > the commit SHA (from the deploy summary). It checks the commit is on `main`, lists the migrations added since (with their rollback notes: they stay applied) and asks you to tick `schema_checked`, then deploys that commit through the deploy hook (`&ref=<sha>`) and waits for the smoke test. Require a reviewer on the `production` environment in GitHub to make it a two-person action.

The first rollback has not been rehearsed against Render from here: do one on **staging** (or a quiet hour) before you need it, and check that the hook's `ref` parameter deploys the commit you named.

A code rollback is safe whenever the older code runs on the newer schema, which the migration lint is there to guarantee. If a migration did something the old code cannot live with, restore from the Neon point-in-time window or the nightly backup (`scripts/nightly_backup.py`, admin backups screen) instead.

## Schema drift: does production match the migrations?

```bash
pip install pgserver                       # once, only to build the reference
python backend/schema_diff.py --live "$PRODUCTION_DATABASE_URL"
python backend/schema_diff.py --live "$PRODUCTION_DATABASE_URL" --reference "$STAGING_DATABASE_URL"
```

It builds the schema the migrations produce on a throwaway PostgreSQL and compares columns (type, nullability, default), indexes, constraints and triggers with the live database; only SELECTs are sent to it. Run it before a release and after anyone touched the Neon console by hand. `--allow-extra` ignores objects that exist only in live (older databases carry some). Exit code 1 = differences.

## Smoke test

`python scripts/smoke.py https://sofem-tn.onrender.com [--commit <sha>] [--wait 300]`: health (database reachable, live commit), the app shell with its strict CSP, anonymous API refused, the CSP report endpoint. No credentials needed.
