# OF COMPLETED SNAPSHOT - Implementation Guide

## Overview

The `of_completed` table is a **complete immutable snapshot** of an Order of Fabrication (OF) at the moment it transitions to COMPLETED status. This ensures:

✅ **Historical Accuracy** - Old invoices (factures) and worksheets (fiches) never change  
✅ **Fiscal Compliance** - Audit trail for accounting/tax purposes  
✅ **Data Integrity** - No broken references if prices/materials are updated  
✅ **Cost Tracking** - Accurate profitability analysis using frozen costs  

## Architecture

### Three-Level Snapshot Strategy

```
┌─────────────────────────────────────────────────────┐
│ ORDRES_FABRICATION (master OF record)               │
│ - Changes as OF progresses (IN_PROGRESS → COMPLETED)│
└────────────────────┬────────────────────────────────┘
                     │ On completion:
                     ↓ FREEZE snapshot
┌─────────────────────────────────────────────────────┐
│ OF_COMPLETED (immutable snapshot)                   │
│ - Created ONCE when OF.statut → 'COMPLETED'        │
│ - Contains: client, product, pricing, all costs     │
│ - NEVER UPDATED or DELETED (audit trail)           │
└────────────────────┬────────────────────────────────┘
                     │ References:
          ┌──────────┴──────────┐
          ↓                     ↓
    ┌──────────────┐      ┌──────────────┐
    │ FACTURES     │      │ FICHES       │
    │ (Invoices)   │      │ (Worksheets) │
    └──────────────┘      └──────────────┘
         ↓ Uses frozen data from of_completed
      Never recalculates prices/costs
```

### Table Structure

#### `of_completed` (Main snapshot)
| Field | Purpose |
|-------|---------|
| `of_id` | FK to ordres_fabrication (UNIQUE) |
| `quantite_realisee` | Actual qty completed |
| `prix_unitaire_vente_ht` | **Frozen** selling price |
| `montant_vente_ttc` | **Frozen** total revenue (inc VAT) |
| `cost_materiau_total_ht` | **Frozen** material cost at completion |
| `cost_main_oeuvre_total` | **Frozen** labor cost |
| `marge_brute_pourcentage` | **Frozen** margin % |

#### `of_completed_materials` (Material detail)
Captures **actual** materials consumed vs. BOM:
- Material name, code, unit
- Quantity planned (BOM) vs. actual consumed
- **Frozen price** at time of consumption
- Waste/yield tracking
- VAT (frozen at consumption time)

#### `of_completed_operations` (Labor detail)
Captures **actual** operations performed:
- Operation name, machine, operator
- Estimated hours vs. actual hours
- **Frozen hourly rate** at completion
- Quality metrics (OK/NOK pieces)
- Date range of execution

## Key Design Decisions

### 1. **When to Create Snapshot?**
**At OF Status Change: COMPLETED**

```python
# In OF completion endpoint:
if of['statut'] == 'IN_PROGRESS':
    # ... perform completion steps ...
    
    # FINAL STEP: Freeze snapshot
    create_of_completed_snapshot(db, of_id)
    
    # Update OF status
    exe(db, "UPDATE ordres_fabrication SET statut='COMPLETED' WHERE id=%s", (of_id,))
```

### 2. **Immutability Constraints**
- ✅ `of_completed.of_id` is UNIQUE (one snapshot per OF)
- ❌ No UPDATE triggers on `of_completed` (prevents accidental changes)
- ❌ Foreign key constraints prevent OF deletion if snapshot exists
- ✅ Audit trail via `created_by` and `completed_at` timestamp

### 3. **Price Freezing Strategy**

**Products:**
```sql
SELECT prix_vente_ht FROM produits WHERE id = ? → Freeze in of_completed.prix_unitaire_vente_ht
```

**Materials:**
For each material consumed, capture **actual purchase price at time of consumption**:
```sql
-- Get most recent BR (or invoice) for the material
SELECT prix_unitaire_snapshot FROM br_lignes 
WHERE materiau_id = ? 
ORDER BY created_at DESC 
LIMIT 1 → Freeze in of_completed_materials.prix_unitaire_achat_ht
```

**Labor (Operations):**
```sql
-- Capture machine/atelier rate at completion time
SELECT taux_horaire_atelier FROM machines WHERE id = ? 
→ Freeze in of_completed_operations.taux_horaire_operation
```

### 4. **Quantities Tracking**

```
BOM Requirement: 10 kg aluminum per unit × 50 units = 500 kg
Actual Consumed: 485 kg (yield = 97%)
Yield % = (485 / 500) × 100 = 97%
```

This allows **waste analysis** without affecting invoice totals.

## Usage: Printing Factures & Fiches

### BEFORE (data changes break old invoices):
```python
def print_facture(db, fa_id):
    fa = get_facture(db, fa_id)
    of = get_of(db, fa['of_id'])  # ❌ Current prices might be different!
    
    # If product price changed → invoice shows wrong price
    # If materials prices changed → invoice shows wrong cost
    # Result: Audit trail broken, invoice no longer matches what customer has
```

### AFTER (data frozen at completion):
```python
def print_facture(db, fa_id):
    fa = get_facture(db, fa_id)
    ofc = q(db, "SELECT * FROM of_completed WHERE of_id=%s", (fa['of_id'],), one=True)
    
    # All data is frozen:
    # - ofc.montant_vente_ttc ← Exact invoice amount (never changes)
    # - ofc.cost_materiau_total_ht ← Exact cost paid (never changes)
    # - ofc.marge_brute_pourcentage ← Exact margin % (never changes)
    
    # ✅ Invoice always prints identically, audit trail intact
    return generate_facture_pdf(ofc, fa['numero'])
```

## Implementation Checklist

- [ ] Run `schema_v9_of_completed_snapshot.sql`
- [ ] Add `create_of_completed_snapshot()` function to `database.py`
- [ ] Update `/api/of/{id}/complete` endpoint to call snapshot creation before status change
- [ ] Update facture printing logic to use `of_completed` data
- [ ] Update fiche printing logic to use `of_completed` data
- [ ] Add API endpoint: `GET /api/of/{id}/completed` to retrieve snapshot
- [ ] Update dashboard to show margin % from frozen snapshot (not live calculation)
- [ ] Add migration script to create snapshots for existing COMPLETED OFs (if any)

## Backward Compatibility

If you have existing COMPLETED OFs, create snapshots in bulk:

```python
def backfill_of_completed_snapshots(db):
    """Create snapshots for existing COMPLETED OFs"""
    ofs = q(db, """
        SELECT id FROM ordres_fabrication 
        WHERE statut = 'COMPLETED' 
        AND id NOT IN (SELECT of_id FROM of_completed)
    """)
    
    for of in ofs:
        create_of_completed_snapshot(db, of['id'])
```

## Performance Considerations

- **Indexes** on `of_id`, `client_id`, `produit_id`, `completed_at` for fast lookups
- **View** `v_of_completed_summary` for dashboard queries (aggregations)
- Materials/operations queries should use `index idx_of_completed` for fast filtering

## Security

- ✅ Only users with `MANAGER` or `ADMIN` role can complete OFs (snapshot creation)
- ✅ `audit_log` should track snapshot creation
- ❌ Never allow deletion of `of_completed` records (fiscal requirement)
- ✅ Set up regular database backups (immutable snapshots are critical audit trail)
