# Cascading Cancellations — ISO 9001 Compliance

## Overview

SOFEM MES implements **cascading cancellations** to ensure data consistency and complete traceability. When a parent document is canceled, all dependent child documents are automatically canceled to maintain referential integrity.

## Cascade Rules

### 1. OF (Ordre de Fabrication) Cancellation → All Children

When an **OF is canceled**:

```
OF CANCELLED
 ├→ BL (Bon de Livraison)          → ANNULE (except already LIVRE)
 ├→ Planning slots                  → ANNULE
 ├→ DA (Demande Achat)             → REJECTED (unless RECEIVED)
 │  ├→ BC (Bon de Commande)        → ANNULE (unless RECU)
 │  │  └→ BR (Bon de Réception)    → ANNULE (unless COMPLET)
 └→ Stock movements (SORTIE)        → Reversed automatically
```

**Example:**
```
OF #5 CANCELLED
 ├→ BL #12 → ANNULE
 ├→ DA #8 → REJECTED
 │  ├→ BC #10 → ANNULE
 │  │  └→ BR #11 → ANNULE
 └→ DA #9 → REJECTED
    ├→ BC #12 → ANNULE
    └→ BC #13 → ANNULE
```

**Reference:** [of.py](../backend/routes/of/of.py#L599) — `_cancel_of_cascade()`

---

### 2. DA (Demande Achat) Cancellation → Child Documents

When a **DA is canceled**:

```
DA CANCELLED
 ├→ BC (Bon de Commande)        → ANNULE (except already RECU)
 │  └→ BR (Bon de Réception)    → ANNULE (except already COMPLET)
 └→ Audit trail logged
```

**Example:**
```
API: PUT /api/achats/da/8/cancel
Request: { reason: "Supplier unable to provide" }

Response:
{
  "message": "DA DA-2026-005 annulée",
  "numero": "DA-2026-005",
  "warnings": [
    "⚠ BC BC-2026-012 (Supplier ABC) était déjà envoyé au fournisseur — contacter le fournisseur pour annuler"
  ]
}

Side Effects:
 - DA DA-2026-005 → statut='CANCELLED'
 - BC BC-2026-012 → statut='ANNULE'
 - BR BR-2026-008 → statut='ANNULE'
 - All changes logged with reason & user info
```

**Reference:** [da.py](../backend/routes/achats/da.py#L346) — `cancel_da()`

---

### 3. BC (Bon de Commande) Cancellation → Child Documents

When a **BC is canceled**:

```
BC CANCELLED
 ├→ BR (Bon de Réception)        → ANNULE (except already COMPLET)
 ├→ Parent DA (if ORDERED)       → APPROVED (re-ordereable)
 └→ Audit trail logged
```

**Example:**
```
API: PUT /api/achats/bc/10/cancel
Request: { reason: "Supplier quote invalid" }

Response:
{
  "message": "BC BC-2026-010 annulé · 1 avertissement(s)",
  "numero": "BC-2026-010",
  "warnings": [
    "⚠ Ce BC était déjà envoyé au fournisseur XYZ — contacter le fournisseur pour annuler la commande physiquement"
  ]
}

Side Effects:
 - BC BC-2026-010 → statut='ANNULE'
 - BR BR-2026-006 → statut='ANNULE'
 - Parent DA (if any) → statut='APPROVED' (can be re-ordered)
 - All changes logged with reason, user, and cancel timestamp
```

**Reference:** [bc.py](../backend/routes/achats/bc.py#L300) — `cancel_bc()`

---

## Database Columns for Tracking Cancellations

All cancellable documents have these tracking columns:

```sql
ALTER TABLE [document_table] ADD COLUMN (
    cancel_reason  VARCHAR(500),        -- Why was it cancelled?
    cancelled_by   INTEGER REFERENCES users(id),  -- Who cancelled it?
    cancelled_at   TIMESTAMP,           -- When was it cancelled?
    statut         VARCHAR(50)          -- Always 'CANCELLED' or 'ANNULE'
);
```

## Audit Logging

Every cascading cancellation is logged with:

- **Document type** (DA, BC, BR, BL, OF, etc.)
- **Document ID & number** (e.g., BR #11, DA DA-2026-005)
- **Old status & new status**
- **User ID & name** (who initiated cancellation)
- **Cancellation reason**
- **Timestamp**
- **Cascade chain** (e.g., "cascade DA annulation")

**Query to see cancellation audit trail:**
```sql
SELECT * FROM softrace_log
WHERE action = 'CANCEL'
  AND created_date >= NOW() - INTERVAL '7 days'
ORDER BY created_date DESC;
```

## Warnings & Conflict Handling

### ⚠ Warnings (Non-Blocking)

**Already sent to supplier:**
- If BC has `statut='ENVOYE'`, user gets warning: "Contact supplier to physically cancel the order"
- Cancellation proceeds anyway, logged as attempted

**Already received:**
- If BR has `statut='COMPLET'` (fully received), it is **NOT** cancelled
- Warning: "Goods already received, cannot cancel reception"
- Remedy: Adjust stock instead

### ✗ Blocked Cancellations

**DA cannot be cancelled if:**
- `statut='RECEIVED'` — Goods already received, user must do stock adjustment instead
- `statut='ANNULE'` — Already cancelled, prevents duplicate cancellations

**BC cannot be cancelled if:**
- `statut='RECU'` — Fully received, must do stock adjustment instead
- `statut='CANCELLED'` or `'ANNULE'` — Already cancelled

## ISO 9001 Compliance

This cascading system ensures:

✅ **Traceability** — Complete audit trail of all cancellations
✅ **Non-repudiation** — User and timestamp recorded for every cancellation
✅ **Referential integrity** — No orphaned documents
✅ **Reversibility** — If needed, status can be restored from audit log
✅ **Compliance** — Mandator reason required, logged for inspection

## Implementation Details

### Adding Cascading to New Document Types

To add cascading cancellation for a new document type:

1. **Update function signature** (if new endpoint):
   ```python
   @router.put("/{doc_id}/cancel")
   def cancel_mydoc(doc_id: int, data: CancelRequest, ...):
   ```

2. **Call cancel_document()** with proper parameters:
   ```python
   numero = cancel_document(db, table="my_documents", doc_id=doc_id, reason=data.reason)
   ```

3. **Add cascade queries** for child documents:
   ```python
   # Find child documents
   children = q(db, """
       SELECT id, numero FROM children_table
       WHERE parent_id = %s AND statut NOT IN (...)
   """, (doc_id,))
   
   # Cascade cancellations
   for child in children:
       exe(db, "UPDATE children_table SET statut='ANNULE', ... WHERE id=%s", ...)
       log_activity(db, "CANCEL", "CHILD_TYPE", child["id"], child["numero"], ...)
   ```

## Testing Cascades

### Test Case 1: Cancel OF → Cascade to DA, BC, BR

```bash
# Create OF
POST /api/of → OF #5

# Create parts (auto-creates DA, BC, BR)
# Cancel OF
PUT /api/of/5/cancel
Body: { reason: "Customer cancelled order" }

# Verify cascade
GET /api/achats/da?of_id=5 → All DAs statut='REJECTED'
GET /api/achats/bc?da_id=8 → All BCs statut='ANNULE'
GET /api/achats/br?bc_id=10 → All BRs statut='ANNULE'
```

### Test Case 2: Cancel DA → Cascade to BC, BR

```bash
# Cancel DA
PUT /api/achats/da/8/cancel
Body: { reason: "Supplier issue" }

# Verify cascade
GET /api/achats/bc?da_id=8 → BC statut='ANNULE'
GET /api/achats/br?bc_id=10 → BR statut='ANNULE'
GET /api/achats/da/8 → DA statut='CANCELLED'
```

### Test Case 3: Handle Warning (Already Sent)

```bash
# Create & send BC
PUT /api/achats/bc/10/send

# Try to cancel
PUT /api/achats/bc/10/cancel
Body: { reason: "Quote changed" }

# Response includes warning
{
  "message": "BC BC-2026-010 annulé · 1 avertissement(s)",
  "warnings": [
    "⚠ Ce BC était déjà envoyé au fournisseur XYZ — ..."
  ]
}
```

## References

- **Database Functions:** [database_postgres.py](../backend/database_postgres.py#L280)
- **OF Cascade:** [of.py](../backend/routes/of/of.py#L599)
- **DA Cascade:** [da.py](../backend/routes/achats/da.py#L346)
- **BC Cascade:** [bc.py](../backend/routes/achats/bc.py#L300)
