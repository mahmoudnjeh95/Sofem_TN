# Frontend rewrite — design

Status: DRAFT, awaiting approval. Date: 2026-11-27.

## Intent and why
The current admin UI (vanilla JS, one 4,134-line `index.html`, 60+ global scripts, 5 patched CSS files) has unreadable text in both themes, a poor sidebar, inconsistent pages, and mostly free-text inputs. The owner wants a complete, beautiful, easy-to-use replacement where **any textbox that can be a dropdown is one** (searchable, grouped when long) and **anything that can be auto-filled is**.

## Goals
1. Full rewrite of the admin app (all ~55 pages) and the operator shop-floor page, in Vite + React + TypeScript.
2. Readable everywhere: semantic color tokens, hand-tuned dark and light themes, automated contrast check (WCAG AA) over every page in both themes.
3. Workflow-organised sidebar with icons, favorites, recents, collapse-to-rail, and a Ctrl+K command palette.
4. **SmartSelect**: one combobox component used for every enumerable field (entities, statuses, units, TVA rates, accounts, warehouses…): type-to-filter, grouped sections, recents on top, keyboard-first, inline "create new".
5. **Auto-fill engine**: picking client/supplier/product/warehouse/account fills dependent fields (terms, TVA, currency, price, unit, address); remembered last-used defaults; document conversion (DA→BC→BR→FA, Devis→Commande→BL→Facture) carries all fields. Auto-filled values are marked and overridable.
6. Shared page templates: list (KPI strip, saved filters, table, detail drawer), form (sticky action bar), dashboard.
7. FR and EN, switchable at runtime, all strings externalised.

## Non-goals
- No backend rewrite; no API contract changes except small additive endpoints if auto-fill needs them.
- No new business features beyond what pages do today (parity first).
- No native mobile app. Operator page is touch-friendly web.

## Anti-goals (failure even if it "works")
- Any text/background pair below AA contrast in either theme.
- A page that looks like the old one with new colors.
- A plain text input where a list of known values exists.
- Regressions in finance flows (payments, closing, period lock) from porting.

## Constraints (found in the repo)
- FastAPI serves static files from `frontend/` (`backend/main.py` ~L1360–1392) with explicit mounts and `/`, `/operator/` routes; Docker/Render deploy.
- Auth: JWT in `localStorage['token']`, bearer header; 401 clears storage. Secure document open fetches blobs with the header (no token in URL) — must be preserved.
- Existing i18n dictionary in `admin/js/i18n.js` (FR/EN keys) is the seed for the new catalogs.
- Pages are driven by ~50 route modules under `backend/routes/`; page→endpoint mapping is read from the old `*.js` files during each port.
- Live ERP: the old UI stays reachable until each module reaches parity.

## Approaches considered
| | Description | Trade-off |
|---|---|---|
| **A. Full rewrite, Vite+React+TS (chosen by owner)** | New app, module-by-module port | Best result and maintainability; largest effort; mitigated by phasing and keeping old UI live |
| B. Vite shell + gradual migration of vanilla pages | New look first, rewrite later | Faster first win; vanilla pages linger |
| C. Restyle only | CSS only | Doesn't deliver sidebar/SmartSelect/auto-fill |

Owner picked **A** (2026-11-27). Delivery is phased (below) so it is not a single big-bang.

## Technical decisions (my calls — correct me)
- **React 18 + TypeScript + Vite**, React Router, TanStack Query (API cache), TanStack Table (virtualised tables), react-hook-form + zod (forms/validation), i18next (FR/EN), Recharts (replaces Chart.js), lucide-react (icons).
- **Radix UI primitives + own styling with CSS variables / Tailwind** for accessible popovers, dialogs, drawers; `cmdk` for the palette. SmartSelect built on these.
- **Location:** `frontend-v2/` source → builds to `frontend/app/`; FastAPI mounts it at **`/app`** with SPA fallback. Old `/admin` and `/operator` untouched until cutover, where `/` redirects to `/app`.
- **Build in deploy:** Dockerfile gets a Node build stage; `render.yaml` updated.
- **Design direction:** calm industrial. Ink-slate surfaces, one teal signal accent, amber/red reserved for warnings and errors. Sans body at ≥13px (family chosen at mockup stage, not Bebas/Plex-8px-mono); monospace only for numbers/codes with tabular figures. Final palette/type are decided at the mockup gate and recorded here.
- **Contrast gate:** Playwright script visits every route in both themes, computes text/background contrast, fails the build under AA.
- **Auto-fill source:** derived from existing records (client terms/TVA, product price/unit) plus per-user last-used defaults in `localStorage`; a small additive backend endpoint only where a default cannot be derived.

## Sidebar structure (proposal)
Vendre (Devis, Commandes, BL, Factures, Créances, Clients, Tarification) · Produire (OF, Planification, Machines, Maintenance, Opérateurs, Qualité, NC) · Acheter (MRP, DA, BC, BR, Demandes de prix, Factures achat, Règlements, Fournisseurs) · Stocker (Inventaire, Entrepôts, Disponibilité, Matériaux, Produits, Variantes) · Encaisser/Finance (Comptes & Caisse, Charges, Paie, Clôture, Trésorerie, TVA) · Piloter (Tableau de bord, Mon espace, Monitoring, Calendrier, Approbations, Analyses [tabs], Rapports, Activité) · Admin (Paramètres, Utilisateurs, Types d'opérations).

## Phases (each ends with a usable, reviewable result)
0. **Mockup gate:** clickable dashboard + sidebar + one form with SmartSelect, dark and light. *Nothing else starts until approved.*
1. **Foundation:** project, tokens, themes, app shell, auth/login, API client, i18n, SmartSelect, DataTable, Drawer, auto-fill engine, contrast script, FastAPI mount.
2. **Ventes** (Devis → Facture, Clients, Créances, Tarification).
3. **Achats + Stock.**
4. **Production** (OF, Planning, Machines, Maintenance, Opérateurs, Qualité, NC).
5. **Finance** (Trésorerie, Comptes, Charges, Paie, Clôture, TVA).
6. **Pilotage + Admin** (dashboards, Analyses, Rapports, Activité, Paramètres, Utilisateurs).
7. **Operator page.**
8. **Cutover:** `/` → `/app`, remove old UI after sign-off.

Phase order after 1 is my call; reorder if another area hurts more today.

## Left to the builder
Exact palette hex values and font family (settled at the mockup gate), file layout inside `frontend-v2/`, per-page endpoint wiring, test strategy per phase (Playwright smoke + contrast per ported page), PDF/CSV export porting.

## Risks
- Scale (~35k lines of old UI): mitigated by phasing and parity-first rule.
- Finance regressions: port with the old page open side by side and smoke-test each flow.
- Auto-fill wrongness: always visible, always overridable, never silently saved over user input.
