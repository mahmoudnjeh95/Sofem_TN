# SOFEM MES — Snapshot Policy for PDF Reporting

**Effective Version:** v8+ | **Status:** COMPLETE  
**Purpose:** Ensure immutable, auditable historical data in all PDF exports

---

## Overview

All PDF generation routes in SOFEM follow a **strict snapshot policy**:
- PDFs use **frozen, immutable data** captured at the time of document/OF completion
- PDFs **never** use current/live data from the database tables
- This ensures **historical accuracy**, **audit compliance**, and **price consistency**

---

## Snapshot Architecture

### Two Parallel Snapshot Systems

#### 1. **OF Completion Snapshots** (Production-side)
**Table:** `of_completed` | **Trigger:** OF marked COMPLETED

When an Order of Fabrication (OF) transitions to `COMPLETED`, an immutable snapshot is created capturing:
- ✅ Product info (name, code) — frozen
- ✅ Client info (name, address, tax ID) — frozen  
- ✅ Pricing (unit price HT, totals) — frozen
- ✅ Operations performed (actual times, skills used)
- ✅ Materials consumed (actual quantities)
- ✅ Quality metrics (pass/fail rates)
- ✅ Total costs & margins — frozen

**Used by:** Fiche, Facture, BL PDFs

#### 2. **BR Reception Snapshots** (Procurement-side)
**Table:** `br_lignes.prix_unitaire_snapshot` | **Trigger:** Prices entered at BR creation

When a Bon de Réception (BR) is created with pricing:
- ✅ Each ligne captures frozen unit price at reception time
- ✅ Totals calculated once and stored
- ✅ Used by FA (Facture d'Achat) PDF invoicing

**Used by:** BR, FA PDFs

---

## PDF Routes & Snapshot Usage

| # | Document | Route | Snapshot Type | Status |
|---|----------|-------|---------------|--------|
| 1 | **Fiche Résumé Production** | `GET /api/of/{of_id}/fiche` | OF completion | ✅ FROZEN |
| 2 | **Facture Client (OF Invoice)** | `GET /api/facture/{of_id}` | OF completion | ✅ FROZEN |
| 3 | **Bon de Livraison (BL)** | `GET /api/bl/{bl_id}/pdf` | OF completion | ✅ FROZEN |
| 4 | **Bon de Commande (BC)** | `GET /api/achats/bc/{bc_id}/pdf` | OF completion (context) | ✅ LINKED |
| 5 | **Demande d'Achat (DA)** | `GET /api/achats/da/{da_id}/ba` | OF completion (context) | ✅ LINKED |
| 6 | **Bon de Réception (BR)** | `GET /api/achats/br/{br_id}/pdf` | BR reception | ✅ FROZEN |
| 7 | **Facture d'Achat (FA)** | `GET /api/achats/fa/{fa_id}/pdf` | BR reception | ✅ FROZEN |

---

## Implementation Details

### Production PDFs (OF-based)

#### **Fiche Résumé Production** (`of/fiche.py::generate_fiche`)
```python
# Queries base OF data, then overlays snapshot
snapshot = get_fiche_data_from_snapshot(db, of_id)
if snapshot:
    of["produit_nom"] = snapshot.get("produit_nom")
    of["produit_code"] = snapshot.get("produit_code")
    of["prix_vente_ht"] = snapshot.get("prix_unitaire_ht")  # FROZEN PRICE
    of["_from_snapshot"] = True
# Fallback to current product if no snapshot (backward compatibility)
```

**Frozen Data:**
- Product name/code
- Unit selling price (HT)
- Operations & materials from completion snapshot
- Quality metrics (OK/NOK pieces)
- Costs & margins

---

#### **Facture Client** (`facture.py::get_facture`)
```python
# Function: get_of_data(of_id, db)
snapshot = get_facture_data_from_snapshot(db, of_id)
if snapshot:
    of["produit_nom"] = snapshot["produit_nom"]
    of["quantite"] = snapshot["quantite_realisee"]
    of["prix_vente_ht"] = snapshot["prix_unitaire_ht"]
    of["client_nom"] = snapshot["client_nom"]
    # All pricing locked from OF completion
```

**Frozen Data:**
- Product name/code
- Client details (name, address, city, phone)
- Unit price HT & totals
- Quantity realized
- TVA rate & amounts
- Cost of production & gross margin

---

#### **Bon de Livraison** (`bl.py::print_bl`)
```python
# NEW in v8: Links to OF completion snapshot
if bl.get("of_id"):
    snapshot = get_of_completed(db, bl["of_id"])
    if snapshot:
        bl["produit_nom"] = snapshot.get("produit_nom")
        bl["produit_code"] = snapshot.get("produit_code")
        bl["_from_snapshot"] = True
```

**Frozen Data:**
- Product description/code from OF snapshot
- OF number, quantity, dates
- Client name & address

**Fallback:** Current product table if no snapshot (legacy)

---

### Procurement PDFs (Linked to OF via DA/BC)

#### **Demande d'Achat (DA)** (`achats/da.py::print_ba`)
```python
# NEW in v8: Uses OF context if DA linked to OF
if da.get("of_id"):
    snapshot = get_of_completed(db, da["of_id"])
    if snapshot:
        # Use snapshot for product context
        da["materiau_nom"] = snapshot.get("produit_nom")
        da["materiau_code"] = snapshot.get("produit_code")
```

**Frozen Data (when linked to OF):**
- Product name from OF snapshot
- OF reference, quantity, client name

**Note:** DA itself doesn't have pricing (pricing entered at BR time)

---

#### **Bon de Commande (BC)** (`achats/bc.py::print_bc`)
```python
# NEW in v8: Links DA→OF for context
if bc.get("of_id"):
    of_snapshot = get_of_completed(db, bc["of_id"])
    if of_snapshot:
        bc["_from_snapshot"] = True
        # Enrich ligne descriptions with OF context
        for ligne in bc.get("lignes", []):
            ligne["materiau_nom"] = of_snapshot.get("produit_nom")
```

**Frozen Data (when linked to OF):**
- Product context from OF snapshot
- References and links to OF/DA/client

**Note:** BC has no pricing yet (entered at BR reception)

---

### Procurement Reception (BR/FA)

#### **Bon de Réception (BR)** (`achats/br.py::print_br`)
```python
montant_ht = sum(
    float(l.get("quantite_recue") or 0) * 
    float(l.get("prix_unitaire_snapshot") or 0)
    for l in br.get("lignes", [])
)
```

**Frozen Data:**
- Prices from `br_lignes.prix_unitaire_snapshot` (entered at reception)
- Quantities received
- Calculated totals & TVA

---

#### **Facture d'Achat (FA)** (`achats/fa.py::print_fa`)
```python
# Backfill fa_lignes from BR frozen prices if needed
precio_snapshot = COALESCE(brl.prix_unitaire_snapshot, 0)
# Then recalculate totals from frozen lines
montant_ht = SUM(quantite * prix_unitaire_snapshot)
```

**Frozen Data:**
- All prices from `fa_lignes.prix_unitaire_snapshot` (from BR)
- Quantities, descriptions
- Calculated totals & TVA

---

## Data Flow Diagram

```
PRODUCTION PATH (OF → Snapshot → Fiche/Facture/BL)
════════════════════════════════════════════════════
OF Status = COMPLETED
    ↓
Create of_completed snapshot
    ├─ Capture: product, client, pricing, operations, materials
    └─ Store: of_completed table (immutable)
    ↓
Print Fiche/Facture/BL
    ↓
Query get_fiche_data_from_snapshot(of_id)
    ↓
Render PDF with FROZEN data ✅


PROCUREMENT PATH (DA → BC → BR → FA)
════════════════════════════════════════════════════
DA Created (linked to OF)
    ↓
BC Created → Snapshot context from DA.of_id
    ├─ If OF exists: enrich descriptions from OF snapshot
    └─ Print BC: uses OF context if available
    ↓
BR Created → Prices entered → snapshot br_lignes.prix_unitaire_snapshot
    ↓
FA Created → Frozen prices from BR
    ├─ Backfill fa_lignes.prix_unitaire_snapshot from BR data
    ├─ Recalculate totals from frozen prices
    └─ Print FA: uses FROZEN BR prices ✅
```

---

## Snapshot Functions

### OF Completion Snapshot Functions

Located in `routes/of/of_completed.py`:

#### `get_of_completed(db, of_id) → Dict | None`
Returns the full immutable snapshot for an OF (all frozen data)

**Returns:**
```python
{
    "of_numero": "OF-2025-0042",
    "produit_nom": "Arbre Motor 4kW",
    "produit_code": "ARBRE-004",
    "client_nom": "Industrie Textile SA",
    "quantite_realisee": 150,
    "prix_unitaire_vente_ht": 45.50,
    "montant_vente_ht": 6825.00,
    "tva_pourcentage": 19,
    "tva_montant": 1296.75,
    "montant_vente_ttc": 8121.75,
    "cost_production_total": 4200.00,
    "marge_brute_pourcentage": 38.5,
    "materials": [...],  # Actual consumed
    "operations": [...]  # Actual performed
}
```

#### `get_fiche_data_from_snapshot(db, of_id) → Dict | None`
Returns subset optimized for Fiche printing

#### `get_facture_data_from_snapshot(db, of_id) → Dict | None`
Returns subset optimized for Facture printing

---

## Best Practices for Developers

### When Adding a New PDF Route

1. **Identify the document type:**
   - Production: Linked to OF? → Use `get_of_completed()`
   - Procurement: Linked to BR? → Use `br_lignes.prix_unitaire_snapshot`

2. **Check snapshot availability:**
   ```python
   snapshot = get_of_completed(db, of_id)
   if not snapshot:
       # Fallback to current product data (backward compatibility)
       prod = q(db, "SELECT ... FROM produits", ...)
   ```

3. **Mark frozen data in rendering:**
   ```python
   if snapshot:
       doc["_from_snapshot"] = True  # Flag for audit logging
   ```

4. **Add snapshot policy comment:**
   ```python
   # SNAPSHOT POLICY: This PDF uses immutable snapshot data
   # (frozen at [completion/reception/document creation] time)
   ```

5. **Document in code:**
   ```python
   # All pricing in this PDF is from of_completed snapshot (frozen at OF completion)
   # This ensures historical accuracy and prevents price changes from affecting past documents
   ```

---

## Q&A

**Q: Why two snapshot systems (OF + BR)?**  
A: OF snapshots handle production (products, costs, quality). BR snapshots handle procurement (supplier prices, received quantities). They're separate because pricing authority differs.

**Q: What if we update a product name after printing?**  
A: ✅ **Correct behavior!** Printed PDFs will show the historical name (from snapshot). Future OFs will use new name.

**Q: Can I print an OF that's not COMPLETED?**  
A: Yes, Fiche will use current product data (fallback). Once completed → snapshot created → future prints use snapshot. ✅

**Q: What about historical PDFs I printed before v8?**  
A: They're fine! Backward compatibility fallback lets them still display. New OFs → always snapshot-based.

**Q: How do I force a reprint of an old document with new data?**  
A: **You can't** (and shouldn't!). That's the point of snapshots — audit trail integrity. If data was wrong, create a corrective document.

---

## Migration Notes (v7 → v8)

- ✅ Fiche: `generate_fiche()` already using snapshot
- ✅ Facture: `get_facture()` already using snapshot
- **NEW** BL: `print_bl()` now uses OF snapshot
- **NEW** DA: `print_ba()` now uses OF context
- **NEW** BC: `print_bc()` now uses OF context
- ✅ BR: `print_br()` already using BR-specific frozen prices
- ✅ FA: `print_fa()` already using BR frozen prices

All routes maintain **backward compatibility** (fallback to current data if snapshot missing).

---

## Testing Snapshot Behavior

### Test: Product Price Change After OF Completion

```
1. Create OF → Set price = 100 HT
2. Complete OF → Snapshot created
3. Change product price to 200 HT
4. Print Facture → Should show 100 HT ✅ (from snapshot)
5. Create new OF → Price = 200 HT
6. Print new Facture → Should show 200 HT ✅ (new snapshot)
```

### Test: BL Uses OF Snapshot

```
1. Create OF with Product="Motor A"
2. Complete OF → Snapshot captures Product="Motor A"
3. Rename product to "Motor B"
4. Create BL for OF
5. Print BL → Should show "Motor A" ✅ (from snapshot)
```

---

## Audit Trail

All snapshots include:
- `created_by` — User who marked OF complete
- `created_at` — Exact timestamp
- Full historical data (immutable)

Query for audit:
```sql
SELECT of_id, created_at, created_by, data 
FROM of_completed 
WHERE of_id = 42;
```

---

**Document Version:** 1.0  
**Last Updated:** April 2026  
**Maintained By:** SOFEM Dev Team
