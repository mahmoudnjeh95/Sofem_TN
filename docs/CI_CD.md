# CI/CD: how to get your work merged and deployed

There is one path to production: **pull request → green CI → merge to `main` → automatic deploy**.
Nobody deploys by hand and nobody pushes straight to `main`.

## For every contributor

1. Branch from the latest `main` (`git fetch origin && git switch -c feature/x origin/main`).
2. Open a pull request into `main`. CI runs:
   - **backend**: unit tests, integration checks with a throwaway PostgreSQL plus a real-browser smoke test, business workflow checks, and the XSS sweep
   - **frontend**: `frontend-v2` lint, production build (the same build Render runs) and tests
3. If `main` moved on, merge `main` into your branch and push. CI runs again and the older run is cancelled.
4. Merge once both checks are green. That's all: you don't need to deploy.

## How deploys are batched

Your merge doesn't trigger its own deploy. Merges that land close together go out in one Render deploy:

- A new push to `main` cancels the `main` run that is still testing or waiting. Only the newest `main` gets
  deployed, and it already contains every earlier merge.
- After the checks pass, the deploy job waits `DEPLOY_SETTLE_MINUTES` (default 5) so that merges made in
  the same window go out together.
- Docs-only merges (`*.md`, `docs/`) don't deploy.
- The deploy job then waits until `/api/health` reports the merged commit (`"commit"` field). It goes red
  if the commit isn't live within 35 minutes, so a broken deploy shows up on `main`.

Merges spread over a day usually go out in a handful of deploys instead of one per pull request.

**Urgent fix?** Actions → CI → *Run workflow* on `main` deploys right after the checks, without the wait.

## Settings (repo → Settings → Secrets and variables → Actions)

| Name | Kind | Purpose |
|---|---|---|
| `RENDER_DEPLOY_HOOK_URL` | secret | Render → sofem-backend → Settings → Deploy Hook |
| `DEPLOY_SETTLE_MINUTES` | variable, optional | how long merges are gathered before a deploy (default `5`, `0` = no wait) |
| `HEALTH_URL` | variable, optional | default `https://sofem-tn.onrender.com/api/health` |

Render's own auto-deploy must stay **off** (`autoDeploy: false` in `render.yaml`; check it in the Render dashboard
under Settings → Build & Deploy → Auto-Deploy). Otherwise each push to `main` would ship untested, and twice.
