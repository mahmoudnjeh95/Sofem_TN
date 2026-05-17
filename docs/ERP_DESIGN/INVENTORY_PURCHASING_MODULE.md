# Inventory & Purchasing Module — Initial Scope

## Goal
Build the operational backbone for stock control and procurement so the ERP can track material availability, supplier demand, receipts, and stock valuation.

## Module Scope
- Inventory master data: materials, units, minimum stock, supplier links, lot/serial tracking.
- Stock movements: receipts, issues, adjustments, returns, and transfers.
- Purchasing: purchase requisitions, purchase orders, goods receipts, supplier invoices.
- Traceability: link every receipt and movement to a business document and user.

## Existing Fit in the Codebase
- `materiaux` already stores current stock and supplier metadata.
- `mouvements_stock` already records stock changes.
- `bons_commande`, `bons_reception`, and `factures_achat` already exist and can be extended.
- Analytics and dossier views already show parts of the purchase chain.

## First Implementation Step
1. Normalize core inventory and purchasing fields.
2. Add a dedicated receipt/movement schema extension for traceability.
3. Expose a minimal API for stock receipts and purchase order creation.

## Proposed Core Tables / Extensions
- `materiaux`
  - add `lot_enabled`, `serial_enabled`, `valuation_method`, `reorder_point`, `reorder_qty`
- `mouvements_stock`
  - add `document_type`, `document_id`, `reference`, `lot_number`, `serial_number`, `unit_cost`
- `bons_commande`
  - add `type`, `approved_by`, `approved_at`, `source_module`
- `bons_reception`
  - add `warehouse_location`, `received_by`, `posted_to_stock`
- `stock_lots`
  - lot/serial master for full traceability when enabled

## Compliance / Controls
- Every write action must create an audit log entry.
- Purchase status changes require role checks and timestamps.
- Receipts should be idempotent and safe to re-run.

## Acceptance Criteria
- Branch contains the initial inventory/purchasing design and schema scaffold.
- Migration file exists for the first traceability columns.
- Next step can start on API endpoints without redesigning the data model.

## Next Step After This Scaffold
- Implement the migration and the first API endpoints for stock receipt and purchase order creation.