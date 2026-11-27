# Frontend v2 — Phase 2: Ventes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline) or superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Port the Ventes module (Clients, Devis, Commandes client, Bons de livraison, Factures, Créances, Tarification) to the new app on the real API, with SmartSelect everywhere and auto-fill.

**Architecture:** TanStack Query hooks per resource in `src/features/<module>/`; each page = DataTable list + Drawer or form route; pure helpers (totals, status tone) unit-tested; API contract copied from the backend routes (see Spec table).

**Tech Stack:** as Phase 0–1 (React, TS, Vite, TanStack Query, react-hook-form not required — forms use `reduceAuto` state).

**Spec:** `docs/superpowers/specs/2026-11-27-frontend-rewrite-design.md` (Phase 2) · Prior plan: `2026-11-27-frontend-v2-phase0-1.md`

## Real API facts (read from `backend/routes`, not guessed)
| Resource | Endpoints | Notes |
|---|---|---|
| Clients | `GET /api/clients?show_inactive`, `GET /api/clients/next-code`, `POST/PUT/DELETE /api/clients[/id]`, `GET /{id}/statement` | Create body: `nom` (required), `contact, matricule_fiscal, adresse, ville, pays='Tunisie', telephone, email, mode_reglement, notes, plafond_credit, soumis_retenue, delai_paiement_jours`. Roles: ADMIN/MANAGER/FINANCE |
| Devis | `GET /api/devis?statut&client_id&search`, `GET /{id}` (with `lignes`), `POST` (body dict), `PUT /{id}/statut {statut}`, `DELETE /{id}`, `POST /{id}/convert {date_livraison_prevue?, notes?}`, `GET /{id}/pdf` | Statuts `BROUILLON ENVOYE ACCEPTE REFUSE EXPIRE CONVERTI`. Create body: `client_id, client_nom?, date_devis?, date_validite? (default +30 d), notes, lignes[{produit_id?, designation (required), quantite, prix_unitaire_ht, variant_key?, variant_selections?, variant_price_delta?}]`. **Totals are computed server-side**: `fodec = ht*fodec_rate/100; tva = (ht+fodec)*tva_rate/100; ttc = ht+fodec+tva+timbre`, rates from `GET /api/settings/flat` (`tva_rate` default 19, `fodec_rate` default 1, `timbre_montant` default 1.0); 3-decimal rounding |
| Commandes | `GET/POST /api/commandes-client`…, `GET /{id}`, `POST /{id}/create-ofs`, `PUT /{id}/statut`, `DELETE`, `GET /{id}/pdf` | Statuts `CONFIRMEE EN_PRODUCTION LIVREE FACTUREE ANNULEE` (verify router prefix in `devis.py` `router_cmd`) |
| Produits | `GET /api/produits` | fields incl. `nom, unite, prix_vente_ht, famille, taux_tva, soumis_fodec, code` |
| BL / Factures / Créances / Pricing | `/api/bl`, `/api/factures`, `/api/creances/*`, `/api/pricing` | detailed in each task after reading the router |

## Global Constraints
(All of Phase 0–1's, plus:) no field in the UI that the API does not accept; currency is TND (3 decimals); amounts shown with `money()`; every list uses `DataTable`; every enumerable input is a `SmartSelect`; statuses shown as `StatusBadge` (text + colour, never colour alone); destructive actions confirm via a Drawer/dialog, never `window.confirm`.

## Review Focus
- Quote totals preview equals the server's for FODEC/TVA/timbre rounding (test with the server formula and 3-decimal edge cases).
- Converting a quote that is already CONVERTI returns the existing order (idempotent server behaviour) and the UI must not create a duplicate or error.
- A client without `delai_paiement_jours`/`mode_reglement` auto-fills nothing and leaves fields editable.
- A 403 (role without Ventes access) shows an explanation, not a blank page.
- Deleting a client referenced by documents shows the server's error message.

---
### Task V1: Shared plumbing
**Files:** Create `src/lib/totals.ts`, `src/lib/queries.ts`, `src/components/StatusBadge.tsx`, `src/components/PageHeader.tsx`; modify `src/App.tsx` (QueryClientProvider); Tests `totals.test.ts`, `StatusBadge.test.tsx`, `queries.test.tsx`.
**Interfaces — Produces:** `computeTotals(ht: number, rates: {tva: number; fodec: number; timbre: number}): {ht; fodec; tva; timbre; ttc}` (3-decimal rounding identical to `_compute_totals`); `ratesFromSettings(flat: Record<string, unknown>): Rates`; `useClients()`, `useProduits()`, `useSettingsFlat()`, `useRates()`; `<StatusBadge kind="devis|commande|facture|bl" value=string />`; `<PageHeader title actions? />`.
- [ ] Tests: totals for `(100, {19,1,1})` → fodec 1, tva 19.19, ttc 121.19; `(0, …)` → ttc = timbre; 3-decimal rounding on `33.333`; missing settings fall back to 19/1/1.0.
- [ ] Tests: StatusBadge renders translated label and a tone class per status; unknown status renders raw text neutral.
- [ ] Implement; commit.

### Task V2: Clients
**Files:** `src/features/clients/{ClientsPage.tsx,ClientForm.tsx,clientApi.ts}`; tests alongside.
- [ ] Tests: list renders from mocked `/api/clients`; facets `ville`; New opens Drawer with `next-code`; submit posts exact `ClientCreate` body; 400/409 error shown in the drawer; delete shows server message.
- [ ] Implement `ClientsPage` (DataTable cols code, nom, ville, téléphone, mode_reglement, plafond, actif) + `ClientForm` (mode_reglement SmartSelect from used values + defaults, ville SmartSelect with create-new, pays SmartSelect); route `/sales/customers`.

### Task V3: Devis (list + real form)
**Files:** `src/features/devis/{DevisListPage.tsx,DevisFormPage.tsx,devisApi.ts,devisRules.ts}`; remove `src/pages/mock/DevisForm.tsx` usage (keep dashboard mock); tests alongside.
**Interfaces:** `devisRules: AutoRule` — client → `adresse` (display), `mode_reglement`, `delai_paiement_jours`; product → `designation`, `unite`, `prix_unitaire_ht` from `prix_vente_ht`.
- [ ] Tests: form posts `{client_id, date_devis, date_validite, notes, lignes[]}` with exact keys; totals preview equals `computeTotals`; product pick auto-fills designation/unit/price and manual price edit survives product change; empty-designation lines are dropped client-side with a visible hint; status actions call `PUT /statut`, convert calls `POST /convert` and navigates to the order, `CONVERTI` shows the existing order; PDF via `openDocument`.
- [ ] Implement list (statut facet, search, StatusBadge, row → `/sales/quotes/:id`) and form (create + edit-draft + read-only for non-draft).

### Task V4: Commandes client
- [ ] Read `router_cmd` prefix/fields; list + detail drawer (lignes, statut timeline, create-OFs action, PDF); tests for statut change and create-ofs.

### Task V5: Bons de livraison · Task V6: Factures · Task V7: Créances (+ relances) · Task V8: Tarification
- [ ] For each: read the router, write tests for list + primary action (livrer / statut / relance / publish price), implement with DataTable + Drawer.

### Task V9: Whole-branch contrast scan with real pages and final self-review
- [ ] Extend `contrast-scan.mjs` to mock API (route interception) so data-filled states are scanned; run; fix failures; final review of the branch against Review Focus.
