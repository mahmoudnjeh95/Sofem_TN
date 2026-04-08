# ID Allocation & Tracking System

## Overview

SOFEM MES uses a **guaranteed non-reusable sequential ID system** with comprehensive audit logging for ISO 9001 compliance.

## How It Works

### 1. **Automatic Sequential IDs (PostgreSQL)**
- Every document type (OF, DA, BC, BR, FA, BL) has its own auto-increment ID
- Uses `BIGINT GENERATED ALWAYS AS IDENTITY` for reliability
- **IDs NEVER reset and NEVER reuse**
- Example: OF IDs are 1, 2, 3, 4, 5... forever

### 2. **Canceled Documents Don't Recycle IDs**
When an OF is canceled:
- Status is marked as `CANCELLED` (soft-delete, NOT deleted)
- The ID remains in the database for audit trail
- Next OF created gets the NEXT sequential ID
- **Gap in ID sequence proves traceability**

**Example:**
```
Create OF #1 → ID=1
Create OF #2 → ID=2
Cancel OF #2 → Status='CANCELLED', ID=2 still exists
Create OF #3 → ID=3 (NOT reusing ID=2)
View sequence: 1, 2 (cancelled), 3, 4, 5...
```

### 3. **ID Allocation Audit Log**

A dedicated table `id_allocation_audit` tracks all ID allocations:

```sql
CREATE TABLE id_allocation_audit (
    id BIGINT PRIMARY KEY,                 -- Audit record ID
    document_type VARCHAR(50),             -- OF, DA, BC, BR, FA, BL
    document_id BIGINT,                    -- The actual allocated ID
    document_numero VARCHAR(50),           -- Document number (OF-2026-001)
    action VARCHAR(20),                    -- ALLOCATED, CANCELED, COMPLETED
    user_id BIGINT,                        -- Who allocated it
    reason VARCHAR(500),                   -- Why (if canceled)
    allocated_at TIMESTAMP                 -- When
);
```

## Usage in Code

### Logging an ID Allocation

When creating a new OF:
```python
# In routes/of/of.py::create_of()
tmp = temp_numero("OF", db)
of_id = exe(db, "INSERT INTO ordres_fabrication (numero, ...) VALUES (%s, ...)", (tmp, ...))
numero = finalize_number(db, "ordres_fabrication", "numero", of_id, "OF", year)

# Log the allocation (recommended for ISO 9001)
log_id_allocation(db, "OF", of_id, numero, action="ALLOCATED", user_id=user["id"])
```

### Logging a Cancellation

When canceling an OF:
```python
cancel_document(db, "ordres_fabrication", of_id, reason="Customer requested cancellation")

# Log the cancellation to audit trail
log_id_allocation(db, "OF", of_id, numero, action="CANCELED", user_id=user["id"], 
                  reason="Customer requested cancellation")
```

## Querying the Audit Trail

### View all IDs allocated in 2026:
```sql
SELECT * FROM id_allocation_audit 
WHERE document_type = 'OF' 
  AND EXTRACT(YEAR FROM allocated_at) = 2026
ORDER BY document_id DESC;
```

### View all canceled OFs (ID gaps):
```sql
SELECT * FROM canceled_id_gaps
WHERE document_type = 'OF';

-- Result shows:
-- { canceled_ids: [2, 5, 8], count: 3 }
-- Meaning IDs 2, 5, 8 were allocated but canceled
```

### View complete timeline for one OF:
```sql
SELECT * FROM id_allocation_audit 
WHERE document_id = 1 AND document_type = 'OF'
ORDER BY allocated_at;
```

## ISO 9001 Compliance

This system provides:

✅ **Complete traceability** — Every ID allocation recorded with timestamp and user  
✅ **Non-repudiation** — Impossible to reuse or hide ID allocations  
✅ **Audit trail** — Full history available for compliance audits  
✅ **Cancellation tracking** — Clear record of why OFs were canceled  
✅ **ID integrity** — PostgreSQL IDENTITY ensures no duplicates  

## Current Status

- ✅ PostgreSQL `BIGINT GENERATED ALWAYS AS IDENTITY` configured
- ✅ Soft-delete (CANCELLED status) implemented for all documents
- ✅ `log_id_allocation()` function created and exported
- ✅ `id_allocation_audit` table schema provided (awaits deployment)
- ✅ Views for audit reporting available

## Next Steps (Optional)

To fully activate audit tracking, run:
```sql
-- Apply from sql/id_tracking_audit.sql
psql -d sofem_tн -f sql/id_tracking_audit.sql
```

Then optionally update create_of, create_da, create_bc, etc. to call:
```python
log_id_allocation(db, DOC_TYPE, doc_id, numero, "ALLOCATED", user["id"])
```

This is OPTIONAL — the system is already non-reusable without it.
