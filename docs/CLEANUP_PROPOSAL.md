# Cleanup proposal — legacy files

**Status: proposal only. Nothing has been deleted or moved.** Each item lists what it is, the evidence of use found in the repository, a risk level and a safe path. Verify "last use" with the owners (and Render/Neon logs for `/admin`) before acting.

## 1. `sql/legacy/` (original schema dumps and patches)
- Schema now lives only in `backend/migrations/` (see `sql/README.md`); the legacy scripts are "reference and data recovery", several use MySQL syntax, drop schema or hold sample data.
- Referenced by: `sql/README.md`, a comment in `backend/pin_policy.py` (the published test PINs in `TEST_USER_PINS.sql` are the reason the PIN deny-list exists). The `Dockerfile` copies `sql/` (`COPY sql/ ../sql/`).
- Risk: low for the app, **medium for history** (data repair scripts may be the only record of past fixes).
- Plan: (1) confirm nothing reads `../sql/` at runtime (`grep -rn "sql/" backend`); (2) remove the `COPY sql/` line from the Dockerfile in its own PR and check the image boots; (3) tag the repo (`pre-sql-legacy-removal`) and move `sql/legacy/` to an `archive/legacy-sql` branch or a zipped release asset; (4) delete in a later PR. Keep `TEST_USER_PINS.sql` content out of the tree (public repo, contains test PINs) — first candidate.

## 2. Root and `sql/` deployment/hotfix notes
Files: `DEPLOYMENT_GUIDE.md`, `PDF_POLICY.md`, `PROCUREMENT_WORKFLOW.md`, `PROJECT_ARCHITECTURE_ANALYSIS.md`, `ai.txt`, `sql/DEPLOYMENT_GUIDE_V7_V8.md`, `sql/HOTFIX_*.md`, `sql/PRODUCTION_FIX_v11.md`, `sql/PDF_PRINTING_AUDIT.md`, and in `docs/`: `DEPLOYMENT_COMPLETE.md`, `DEPLOYMENT_NEO4J.md`, `DEPLOYMENT_NEON*.md`, `DEPLOYMENT_NEXT_STEPS.md`, `DEPLOYMENT_POSTGRESQL14*.md`, `DEPLOYMENT_QUICK_CHECKLIST.md`, `DEPLOYMENT_RENDER.md`, `DEPLOYMENT_VISUAL_GUIDE.md`, `IMPLEMENTATION_*.md`, `SNAPSHOT_*.md`.
- Current deployment truth: `README.md` (Render + Neon, backups workflow), `deploy/LINUX_SERVER.md`, `docs/CI_CD.md`, `render.yaml`.
- Keep (still cited by README): `PROJECT_ARCHITECTURE_ANALYSIS.md`, `docs/ACCESS_MATRIX.md`, `docs/ARCHITECTURE.md`, `docs/CI_CD.md`; `PDF_POLICY.md` and `PROCUREMENT_WORKFLOW.md` look like live policy — keep, ideally move into `docs/`.
- Risk: very low (documentation). Plan: move the dated DEPLOYMENT_* / HOTFIX / IMPLEMENTATION / SNAPSHOT notes to `docs/archive/` with `git mv` (history preserved), add a one-line index in `docs/archive/README.md`, fix links found with `grep -rn "<name>"`. `ai.txt` is an old commit checklist: archive or delete after the owner confirms.

## 3. Root scripts
| File | Purpose | Evidence | Plan |
|---|---|---|---|
| `apply_migration.py`, `run_migration.py` | ad-hoc migration runners | superseded by `backend/migrate.py` (runs at startup, `--status`); no reference in CI/Dockerfile | `git mv` to `scripts/legacy/`, then delete after one release |
| `generate_pins.py` | generates operator PINs | no references; PIN rules now in `backend/pin_policy.py` | check it follows the policy, else archive |
| `test_iso9001.py` | root-level test script | not collected by `cd backend && pytest`, not in CI | run once; if it still passes move into `backend/tests/`, else archive |
- Risk: low. Plan: `grep` each name in `.github/`, `render.yaml`, `Dockerfile`, `deploy/`; none found today (re-check before moving).

## 4. Legacy `/admin` UI (`frontend/admin`, `frontend/operator`, `frontend/index.html`)
- Still served by `backend/main.py` (`/admin`, `/admin/js|css|pages`, operator pages); the React app (`frontend-v2`, built to `frontend/app`) is served at `/app`. Main.py comments say legacy screens "stay reachable by typing /admin". CI runs `frontend/tests/xss_sweep.py` and the integration check drives "every admin page" in a real browser, so tests depend on it.
- Risk: **high** — the operator page and any screen not yet in React would disappear.
- Plan: (1) add a page-by-page parity checklist (legacy page → React route) and close the gaps; (2) log hits on `/admin*` for 4–8 weeks (the `TimingMiddleware` / access logs are enough); (3) add a visible "legacy" banner and a redirect to `/app` for pages with a React equivalent; (4) when hits reach zero, disable the mounts behind an env flag (`LEGACY_UI=0`) for one release; (5) only then delete `frontend/admin`, `xss_sweep.py` legacy parts and the browser sweep in `integration_check.py`.

## 5. Other candidates (check, not yet judged)
- `docs/archive/` (ACTIVITY_LOGGING_*, BACKUP_PROGRESS_LOGGING…) is already archived; no action.
- `docs/OF_COMPLETED_DIAGRAMS.py` (a script inside docs) → move to `scripts/` or archive.
- `backend/database_neo4j.py` and `docs/DEPLOYMENT_NEO4J.md`: confirm Neo4j is unused (`grep -rn neo4j backend`) before archiving both together.

## Order of work (safest first)
1. Docs → `docs/archive/` (no code impact). 2. Root scripts → `scripts/legacy/`. 3. Dockerfile `COPY sql/` + `sql/legacy/` archive. 4. Legacy UI retirement (long, monitored).
Each step: own PR, CI green, `git mv` (never plain delete) so history is preserved, rollback = revert.
