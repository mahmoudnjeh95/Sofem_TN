# Frontend v2 — Phase 0 (mockup gate) + Phase 1 (foundation) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the new React app skeleton (themes, shell, SmartSelect, auto-fill, i18n, API/auth, DataTable, Drawer) with a clickable mockup (Dashboard + Devis form) that the owner approves before any module port.

**Architecture:** New Vite + React + TS app in `frontend-v2/`, built to `frontend/app/`, served by FastAPI at `/app` (SPA fallback). Pure logic (contrast, option filtering, auto-fill) lives in plain TS modules with unit tests; components are thin wrappers over Radix/cmdk. Old `/admin` UI is untouched.

**Tech Stack:** Vite, React 18, TypeScript, React Router, TanStack Query + Table, react-hook-form + zod, i18next, Radix UI, cmdk, lucide-react, Recharts, Tailwind v4 (CSS variables for tokens), Vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-27-frontend-rewrite-design.md`

## Global Constraints
- Old UI (`frontend/admin/*`, `frontend/operator/*`) is NOT edited (another session is actively editing it). Only additive edits to `backend/main.py` (mount + fallback), `Dockerfile`, `render.yaml`.
- Every text/background token pair must reach WCAG AA (4.5:1 body, 3:1 large/UI) in BOTH themes.
- Body text ≥ 13px; monospace only for numbers/codes with tabular figures; no 8–9px uppercase labels.
- FR and EN, switchable at runtime, no hard-coded user-facing strings in components.
- Auth: JWT in `localStorage['token']`, `Authorization: Bearer`; 401 clears storage and redirects to login; documents open via authenticated fetch→blob, never `?token=` in URL.
- Any enumerable field uses SmartSelect; auto-filled values are marked and overridable, never silently overwrite user input.
- Commit after each task; commit message ends with the required Co-Authored-By line.

## Review Focus
- SmartSelect with 5,000 options stays responsive (virtualised) and filters accents/case-insensitively ("eleve" finds "Élevé").
- SmartSelect with zero matches offers "Create new" instead of an empty box; Escape/Tab/Enter behave as a native select would.
- Auto-fill never overwrites a field the user already edited; clearing the source field clears only values it auto-filled.
- Theme/contrast: status colors (warning/danger/success) on both surface levels, and disabled/placeholder text, meet AA.
- Token expired mid-session: next API call returns to login without losing the route to come back to.

---

### Task 1: Scaffold `frontend-v2`
**Files:** Create `frontend-v2/` (package.json, vite.config.ts, tsconfig.json, index.html, src/main.tsx, src/App.tsx, vitest setup); modify root `.gitignore` (add `frontend/app/`, `frontend-v2/node_modules`).
**Interfaces:** Produces: `npm run dev` (proxy `/api`→`http://localhost:8000`), `npm run build` (→ `../frontend/app`, `base: '/app/'`), `npm test`.
- [ ] Scaffold with `npm create vite@latest frontend-v2 -- --template react-ts`; install deps listed in Tech Stack.
- [ ] Write smoke test `App renders root` (`render(<App/>)`, expects element `data-testid="app-root"`); run `npm test` → FAIL; implement; → PASS.
- [ ] Run `npm run build`; expected: `frontend/app/index.html` exists with asset URLs under `/app/`.
- [ ] Commit.

### Task 2: Design tokens, themes, contrast test
**Files:** Create `src/styles/tokens.ts` (token source of truth), `src/styles/tokens.css` (generated/hand-synced CSS variables for `[data-theme=dark|light]`), `src/lib/contrast.ts`, `src/lib/theme.tsx`; Test `src/lib/contrast.test.ts`, `src/styles/tokens.test.ts`.
**Interfaces:** Produces: `contrastRatio(fg: string, bg: string): number` (hex in, WCAG ratio out); `ThemeProvider`, `useTheme(): {theme:'dark'|'light'|'system', resolved:'dark'|'light', setTheme(t)}`; `tokens: Record<'dark'|'light', Record<TokenName,string>>`; required pairs list `TEXT_PAIRS: [fgToken,bgToken,min][]`.
- [ ] Write failing tests: `contrastRatio('#000','#fff') === 21`; for each theme and each entry of `TEXT_PAIRS` (text/muted/placeholder/disabled/accent/success/warning/danger on bg, surface, surface-2, and text-on-accent on accent) ratio ≥ min.
- [ ] Define tokens (surfaces bg/surface/surface-2/surface-3, border, text/muted/placeholder, accent + on-accent, success/warning/danger/info each with subtle-bg variant) — ink-slate + teal accent per spec; tune until tests pass in both themes.
- [ ] Implement ThemeProvider (persist in localStorage `sofem-theme`, follow `prefers-color-scheme` for `system`, set `data-theme` on `<html>`); test that setTheme persists and sets attribute.
- [ ] Commit.

### Task 3: i18n FR/EN
**Files:** Create `src/i18n/index.ts`, `src/i18n/fr.json`, `src/i18n/en.json`; Test `src/i18n/i18n.test.ts`.
**Interfaces:** Produces: `useT()` (re-export of `useTranslation`), `setLang('fr'|'en')` persisting `sofem-lang`, default `fr`.
- [ ] Failing test: every key in `fr.json` exists in `en.json` and vice versa; `setLang('en')` changes `t('nav.sales')`.
- [ ] Seed catalogs from the keys in `frontend/admin/js/i18n.js` (read only) plus new nav/group keys; implement; pass; commit.

### Task 4: SmartSelect (logic + component)
**Files:** Create `src/components/smart-select/filterOptions.ts`, `SmartSelect.tsx`, `index.ts`; Test `filterOptions.test.ts`, `SmartSelect.test.tsx`.
**Interfaces:** Produces:
`type Option = {value: string|number; label: string; group?: string; hint?: string; keywords?: string[]}`
`filterOptions(options: Option[], query: string, recents?: (string|number)[]): {group: string|null; items: Option[]}[]` — accent/case-insensitive match on label, hint, keywords; recents first under group "recent" when query empty; groups preserved otherwise.
`<SmartSelect options value onChange placeholder? clearable? onCreate?(query:string):void loading? disabled? id? />` (virtualised list when > 200 options; recents stored per `id` in localStorage).
- [ ] Failing tests: accent-insensitive match; grouped output order; recents first on empty query; 5,000 options filter < 50 ms; component: type to filter, Enter selects, Escape closes, Tab keeps value, zero matches shows create row calling `onCreate(query)`.
- [ ] Implement on Radix Popover + virtualised list; pass; commit.

### Task 5: Auto-fill engine
**Files:** Create `src/lib/autofill.ts`, `src/lib/useLastUsed.ts`; Test `autofill.test.ts`.
**Interfaces:** Produces: `type AutoRule<T> = {source: keyof T; fills: (srcValue: unknown, ctx: any) => Partial<T>}`; `applyAutofill<T>(state: T, touched: Set<keyof T>, changed: keyof T, rules: AutoRule<T>[], ctx): {next: T; auto: Set<keyof T>}`; `useLastUsed(key: string): [string|null, (v:string)=>void]`.
- [ ] Failing tests: filling skips fields in `touched`; clearing source resets only fields previously in `auto`; chained rules (client→terms→due date) resolve in one pass; unknown source is a no-op.
- [ ] Implement; pass; commit.

### Task 6: App shell — sidebar, topbar, command palette
**Files:** Create `src/app/nav.ts`, `src/app/Shell.tsx`, `Sidebar.tsx`, `Topbar.tsx`, `CommandPalette.tsx`, `src/app/routes.tsx`; Test `nav.test.ts`, `Sidebar.test.tsx`.
**Interfaces:** Produces: `NAV: NavGroup[]` where `NavGroup={id, labelKey, items: NavItem[]}`, `NavItem={id, labelKey, icon, path, roles?: string[]}` using the sidebar structure in the spec; `useFavorites(): {favs:string[], toggle(id)}`; `useRecents(): string[]`.
- [ ] Failing tests: every `NavItem.path` unique; every labelKey exists in fr and en; Sidebar renders groups, collapses to rail, pin/unpin persists, admin-only items hidden for non-admin; Ctrl+K opens palette and Enter navigates to the first match.
- [ ] Implement (lucide icons, cmdk palette searching nav items); pass; commit.

### Task 7: Mockup — Dashboard + Devis form, then **owner gate**
**Files:** Create `src/pages/mock/Dashboard.tsx`, `src/pages/mock/DevisForm.tsx`, `src/pages/mock/data.ts` (static mock clients/products/TVA/terms).
**Interfaces:** Consumes: Tasks 2–6. Dashboard: KPI strip, one chart, recent activity; Devis form: client SmartSelect auto-fills payment terms, TVA, currency, address; product lines with SmartSelect auto-filling price/unit/TVA; sticky action bar; "auto" badges.
- [ ] Component test: choosing client "X" fills terms/TVA/currency with auto badge; editing terms manually then changing client leaves terms untouched.
- [ ] Run dev server, capture Playwright screenshots (dashboard + form × dark/light × FR/EN) to `docs/superpowers/mockups/`; run the contrast test.
- [ ] Commit and **STOP: show the owner; no further tasks until approved.**

---
## After the gate (Phase 1 remainder — detailed once the look is approved)
- **Task 8:** API client + auth (`api.ts` with bearer, 401 handling and return-to route, `LoginPage`, secure `openDocument(url)`).
- **Task 9:** DataTable (TanStack, virtualised, saved filters, column chooser, CSV export) + Drawer.
- **Task 10:** Backend mount `/app` + SPA fallback in `backend/main.py`; Dockerfile Node build stage; `render.yaml`.
- **Task 11:** Playwright contrast scanner over every route in both themes (CI gate).
- Then Phase 2 plan: Ventes (Devis → Commande → BL → Facture, Clients, Créances, Tarification), written against the live endpoints and the other session's latest changes.
