# Core ERP Data Model — Initial Design

## Goal
Provide a normalized, auditable core data model covering customers, vendors, products, inventory, orders, operations, and accounting primitives to serve as the foundation for ERP modules.

## Scope
- Entities: `users`/`operateurs`, `clients`, `fournisseurs`, `produits`, `ordres_fabrication`, `of_operations`, `stock_items`, `stock_movements`, `purchase_orders`, `invoices`, `journals`.
- Traceability: lot/serial support and full audit columns.
- Compliance: support for audit trails, soft-delete, and strict FK constraints.

## High-level Entities
- operateurs: id, nom, prenom, email, role, actif, created_at, updated_at
- clients: id, nom, code, contact, email, phone, adresse, created_at
- fournisseurs: id, nom, code, contact, ...
- produits: id, sku, nom, description, unit, cost, price, created_at
- ordres_fabrication (OF): id, numero, produit_id, quantite, statut, date_lancement, date_fin_prev, created_at
- of_operations: id, of_id, operation_code, sequence, temps_standard, statut, assigned_to
- stock_items: id, produit_id, lot_number, serial_number, qty_on_hand, location
- stock_movements: id, produit_id, qty, from_location, to_location, movement_type, ref_id, created_by, created_at
- purchase_orders, invoices, journals: accounting primitives with links to suppliers/clients

## Audit & Traceability
- Add `created_by`, `updated_by`, `created_at`, `updated_at` to all business tables.
- Global `audit_logs` table for append-only events: entity_type, entity_id, action, user_id, timestamp, changes (JSONB).

## Migrations
- Use idempotent SQL files in `sql/migrations/` with versioning (V1__core_tables.sql, etc.).
- Provide a `migrate.py` helper to apply migrations safely.

## Acceptance Criteria (for this task)
- `DESIGN_CORE_MODEL.md` committed to branch `feature/erp-design-model`.
- Initial migration files scaffolded (optional follow-up).
- Clear list of next schema changes and PR checklist.

## Next Steps
1. Review model and confirm missing entities.
2. Scaffold migration SQL files for core tables.
3. Implement backend models and CRUD endpoints incrementally.

*Created for epic/erp-roadmap — feature/erp-design-model*