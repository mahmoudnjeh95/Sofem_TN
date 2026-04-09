# Quick Reference: PDF Snapshot Data Sources

## What Gets Snapshotted?

### ✅ FROZEN at OF Completion
- Product name & code
- Selling price (HT)
- Client info (name, address, tax ID)
- Operations performed (actual times, skills)
- Materials consumed (actual quantities & costs)
- Quality metrics (OK/NOK pieces)
- Total costs & margins

### ✅ FROZEN at BR Reception (Procurement)
- Supplier unit prices
- Quantities received
- Material descriptions
- All procurement-side calculations

### ❌ NOT SNAPSHOTTED
- PDF file itself (only data)
- Render-time settings (signatures, logos)
- Document status changes after completion

---

## PDF Routes - Data Source Matrix

| PDF Route | Function | Snapshot Source | Status |
|-----------|----------|-----------------|--------|
| `GET /api/of/{id}/fiche` | `generate_fiche()` | `of_completed` table | ✅ FROZEN |
| `GET /api/facture/{id}` | `get_facture()` | `of_completed` table | ✅ FROZEN |
| `GET /api/bl/{id}/pdf` | `print_bl()` | `of_completed` table | ✅ FROZEN |
| `GET /api/achats/da/{id}/ba` | `print_ba()` | `of_completed` table (context) | ✅ FROZEN |
| `GET /api/achats/bc/{id}/pdf` | `print_bc()` | `of_completed` table (context) | ✅ FROZEN |
| `GET /api/achats/br/{id}/pdf` | `print_br()` | `br_lignes.prix_unitaire_snapshot` | ✅ FROZEN |
| `GET /api/achats/fa/{id}/pdf` | `print_fa()` | `fa_lignes.prix_unitaire_snapshot` | ✅ FROZEN |

---

## Import Statements

All snapshot-using routes include:
```python
from routes.of.of_completed import get_of_completed  # or get_fiche_data_from_snapshot, etc.
```

---

## Snapshot Check Pattern

### Pattern 1: Full-Document Snapshot (Fiche, Facture)
```python
snapshot = get_fiche_data_from_snapshot(db, of_id)
if snapshot:
    of["produit_nom"] = snapshot.get("produit_nom")
    of["prix_vente_ht"] = snapshot.get("prix_unitaire_ht")  # ← FROZEN
```

### Pattern 2: Contextual Snapshot (BL, DA, BC)
```python
if doc.get("of_id"):
    snapshot = get_of_completed(db, doc["of_id"])
    if snapshot:
        doc["produit_nom"] = snapshot.get("produit_nom")  # ← Context added
        doc["_from_snapshot"] = True  # ← Audit flag
```

### Pattern 3: Reception-Time Snapshot (BR, FA)
```python
montant = float(ligne.get("quantite_recue")) * float(ligne.get("prix_unitaire_snapshot"))  # ← FROZEN AT BR
```

---

## Key Functions

### Production Snapshots
- `get_of_completed(db, of_id)` — Full OF snapshot data
- `get_fiche_data_from_snapshot(db, of_id)` — Fiche-optimized subset
- `get_facture_data_from_snapshot(db, of_id)` — Facture-optimized subset

### Procurement Snapshots
- `br_lignes.prix_unitaire_snapshot` — Frozen BR reception prices
- `fa_lignes.prix_unitaire_snapshot` — Frozen FA invoicing prices

---

## Audit Trail

All snapshots capture:
```sql
SELECT 
    of_id,
    created_by,      -- User who marked OF as COMPLETED
    created_at,      -- Exact timestamp
    data             -- Full immutable snapshot as JSON
FROM of_completed
WHERE of_id = ?;
```

---

## Common Scenarios

### Scenario 1: Product Price Changed
```
Situation: OF completed with price 100 HT, user later changes product to 200 HT
Result: 
  - Completed OF snapshot: shows 100 HT ✅
  - New OF: uses 200 HT ✅
  - Printed Facture: shows 100 HT (from snapshot) ✅
```

### Scenario 2: Product Name Changed
```
Situation: BL printed for completed OF named "Motor A", product renamed to "Motor B"
Result:
  - Printed BL: shows "Motor A" ✅ (from snapshot)
  - New BL for same OF: shows "Motor A" ✅ (still from snapshot)
  - New OF: shows "Motor B" ✅ (new snapshot)
```

### Scenario 3: Supplier Price Changed
```
Situation: BR created with supplier price 50 TND, user changes supplier price to 100 TND
Result:
  - BR PDF: shows 50 TND ✅ (frozen at reception)
  - FA PDF: shows 50 TND ✅ (from BR frozen prices)
  - New BR: captures new supplier 100 TND ✅ (new snapshot)
```

### Scenario 4: Pre-v8 Old OF
```
Situation: Printing PDF for OF completed before v8 (no snapshot exists)
Result:
  - Fallback to current product data ✅ (backward compatible)
```

---

## Troubleshooting

#### Q: Why does my PDF show old data?
A: Snapshots capture data at OF/BR completion. This is intentional! PDFs show historical frozen data.

#### Q: How do I see what was in the snapshot?
A:
```sql
SELECT data::jsonb FROM of_completed WHERE of_id = ?;
```

#### Q: Can I regenerate a snapshot?
A: No. Snapshots are immutable audit records. If you need new data, create a new OF/BR.

#### Q: Why is my old pre-v8 PDF using current data?
A: No snapshot existed when it was created. This is backward compatible. New documents always use snapshots.

---

## Testing Quick Checklist

- [ ] Changed product price → old PDF still shows old price
- [ ] Changed product name → BL still shows old name
- [ ] Changed supplier price → BR/FA still shows old price
- [ ] Pre-v8 OF → PDF renders without error (uses current data)
- [ ] New OF → PDF shows snapshot flag `_from_snapshot: true`

---

**Cheat Sheet Version:** 1.0  
**For:** Developers, QA, DevOps  
**Quick Ref Time:** ~5 minutes
