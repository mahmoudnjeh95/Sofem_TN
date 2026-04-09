# Test: OF Completion Snapshot Notification System

## Overview
The snapshot notification system shows users exactly what data was captured and frozen when they complete an OF.

## Test Scenario

**Setup:**
- OF #OF-2025-0042 with 150 units of "Arbre Motor 4kW"
- Client: "Industrie Textile SA"
- 8 materials consumed (steel, welding wire, etc.)
- 5 operations performed (CNC lathe, welding, etc.)

**Action:**
```bash
curl -X POST http://localhost:8000/api/of/42/complete \
  -H "Authorization: Bearer {TOKEN}" \
  -H "Content-Type: application/json"
```

## Expected Response

### Status Code: 200 OK

### Response Body (Formatted):
```json
{
  "success": true,
  "message": "OF #OF-2025-0042 completed with immutable snapshot",
  "timestamp": "2026-04-09T14:23:10.234567",
  "bl_created": "BL #BL-2025-0156 automatically created",
  
  "notification": {
    "type": "snapshot",
    "level": "success",
    "icon": "📸",
    "title": "✅ Snapshot créé pour OF #OF-2025-0042",
    "timestamp": "2026-04-09T14:23:10.234567",
    "summary": "Snapshot captured: 8 materials + 5 operations",
    
    "data": {
      "of_numero": "OF-2025-0042",
      "captured_at_completion": true,
      
      "tables_updated": [
        {
          "table": "of_completed",
          "action": "INSERT",
          "description": "Main snapshot record with frozen pricing & costs",
          "records_inserted": 1,
          "key_fields": [
            "of_id",
            "of_numero",
            "client_nom",
            "produit_nom",
            "produit_code",
            "prix_unitaire_vente_ht",
            "montant_vente_ht",
            "tva_pourcentage",
            "cost_materiau_total_ht",
            "cost_main_oeuvre_total",
            "cost_production_total",
            "marge_brute_montant",
            "marge_brute_pourcentage",
            "created_by",
            "completed_at"
          ],
          "note": "✅ All pricing & costs FROZEN at completion (immutable)"
        },
        
        {
          "table": "of_completed_materials",
          "action": "INSERT",
          "description": "Snapshot of materials consumed",
          "records_inserted": 8,
          "examples": [
            {
              "materiau_nom": "Steel L-Profile 50x50",
              "materiau_code": "STEEL-L50",
              "quantite_consommée": 24.50,
              "prix_unitaire_achat_ht": 25.00,
              "montant_achat_ht": 612.50,
              "taux_rendement": 0.95
            },
            {
              "materiau_nom": "Welding Wire AWS ER70S-6",
              "materiau_code": "WELD-WIR001",
              "quantite_consommée": 3.20,
              "prix_unitaire_achat_ht": 40.00,
              "montant_achat_ht": 128.00,
              "taux_rendement": 0.98
            },
            {
              "materiau_nom": "Fasteners M10 Grade 8.8",
              "materiau_code": "FAST-M10",
              "quantite_consommée": 150.00,
              "prix_unitaire_achat_ht": 2.50,
              "montant_achat_ht": 375.00,
              "taux_rendement": 1.00
            }
          ],
          "key_fields": [
            "materiau_nom",
            "materiau_code",
            "quantite_consommée",
            "prix_unitaire_achat_ht",
            "montant_achat_ht",
            "taux_rendement"
          ],
          "note": "✅ Actual consumed materials with historical prices"
        },
        
        {
          "table": "of_completed_operations",
          "action": "INSERT",
          "description": "Snapshot of operations performed",
          "records_inserted": 5,
          "examples": [
            {
              "machine_nom": "CNC Lathe 3-axis",
              "duree_reelle_heures": 4.50,
              "taux_horaire_operation": 100.00,
              "cout_operation_total": 450.00
            },
            {
              "machine_nom": "Welding Station 2",
              "duree_reelle_heures": 2.75,
              "taux_horaire_operation": 90.00,
              "cout_operation_total": 247.50
            },
            {
              "machine_nom": "Assembly Workbench 1",
              "duree_reelle_heures": 3.25,
              "taux_horaire_operation": 50.00,
              "cout_operation_total": 162.50
            }
          ],
          "key_fields": [
            "machine_nom",
            "duree_reelle_heures",
            "taux_horaire_operation",
            "cout_operation_total"
          ],
          "note": "✅ Actual performed operations with real durations & costs"
        }
      ],
      
      "frozen_data": {
        "product": {
          "name": "Arbre Motor 4kW",
          "code": "ARBRE-004",
          "unit_price_ht": "45.500 DT",
          "total_ht": "6825.000 DT"
        },
        
        "client": {
          "name": "Industrie Textile SA",
          "tax_id": "1245678901",
          "address": "Rue Boulevard Najah, Km 4",
          "city": "Sfax"
        },
        
        "quantities": {
          "ordered": 150,
          "realized": 150,
          "scrapped": 0
        },
        
        "costs_breakdown": {
          "materials_ht": "2450.000 DT",
          "labor": "1500.000 DT",
          "total_production_cost": "3950.000 DT"
        },
        
        "pricing": {
          "sale_unit_price_ht": "45.500 DT",
          "tva_rate": "19%",
          "tva_amount": "1296.750 DT",
          "total_ttc": "8121.750 DT",
          "gross_margin": "2875.000 DT (42.08%)"
        }
      },
      
      "access_snapshots": {
        "main_record": "SELECT * FROM of_completed WHERE of_id = 42",
        "materials_consumed": "SELECT * FROM of_completed_materials WHERE of_id = 42",
        "operations_performed": "SELECT * FROM of_completed_operations WHERE of_id = 42",
        "audit_log": "SELECT * FROM activity_log_v2 WHERE reference_id = 42 AND action = 'OF_COMPLETED'"
      },
      
      "snapshot_preview": {
        "materials_captured": 8,
        "operations_captured": 5,
        "created_by_user_id": 12,
        "created_at": "2026-04-09T14:23:10.234567",
        "immutable": true
      }
    }
  },
  
  "snapshot": {
    "of_numero": "OF-2025-0042",
    "produit_nom": "Arbre Motor 4kW",
    "client_nom": "Industrie Textile SA",
    "prix_unitaire_vente_ht": "45.500",
    "montant_vente_ht": "6825.000",
    "tva_pourcentage": 19,
    "cost_materiau_total_ht": "2450.000",
    "cost_main_oeuvre_total": "1500.000",
    "cost_production_total": "3950.000",
    "marge_brute_montant": "2875.000",
    "marge_brute_pourcentage": "42.08",
    "created_by": 12,
    "completed_at": "2026-04-09T14:23:10.234567"
  }
}
```

---

## Frontend Integration Example

### How to Display the Notification
```javascript
// When OF completion succeeds:
const response = await api.post(`/api/of/${of_id}/complete`);

if (response.data.notification) {
  const notif = response.data.notification;
  
  // Show main notification
  showNotification({
    title: notif.title,
    icon: notif.icon,
    level: notif.level,
    message: notif.summary,
    duration: 5000
  });
  
  // Show detailed table breakdown
  notif.data.tables_updated.forEach(table => {
    console.log(`📊 ${table.table}: ${table.records_inserted} records`);
    console.log(`   Key fields: ${table.key_fields.join(', ')}`);
    console.log(`   ${table.note}`);
  });
  
  // Show frozen pricing
  const pricing = notif.data.frozen_data.pricing;
  console.log(`💰 Frozen Pricing:`);
  console.log(`   Unit Price: ${pricing.sale_unit_price_ht}`);
  console.log(`   Total (TTC): ${pricing.total_ttc}`);
  console.log(`   Margin: ${pricing.gross_margin}`);
}
```

### Advanced: Display Snapshot Data Modal
```javascript
function showSnapshotModal(notification) {
  const modal = document.createElement('div');
  modal.className = 'snapshot-modal';
  
  // Title
  modal.innerHTML = `
    <div class="modal-header">
      <h2>${notification.title}</h2>
      <p>${notification.summary}</p>
    </div>
    <div class="modal-content">
      <div class="tables-section">
        <h3>📋 Snapshot Tables</h3>
        ${notification.data.tables_updated.map(table => `
          <div class="table-card">
            <h4>${table.table}</h4>
            <p>${table.description}</p>
            <p class="record-count">✓ ${table.records_inserted} records</p>
            <p class="table-note">${table.note}</p>
            ${table.examples ? `
              <details>
                <summary>Show examples (${table.examples.length})</summary>
                <pre>${JSON.stringify(table.examples, null, 2)}</pre>
              </details>
            ` : ''}
          </div>
        `).join('')}
      </div>
      
      <div class="frozen-data-section">
        <h3>🔒 Frozen Data</h3>
        <div class="frozen-fields">
          <strong>Product:</strong> ${notification.data.frozen_data.product.name}
          <strong>Price (HT):</strong> ${notification.data.frozen_data.pricing.sale_unit_price_ht}
          <strong>Total (TTC):</strong> ${notification.data.frozen_data.pricing.total_ttc}
          <strong>Margin:</strong> ${notification.data.frozen_data.pricing.gross_margin}
        </div>
      </div>
      
      <div class="access-section">
        <h3>🔍 Access Snapshots</h3>
        ${Object.entries(notification.data.access_snapshots).map(([key, query]) => `
          <button onclick="copyToClipboard('${query.replace(/'/g, "\\'")}')" class="copy-btn">
            📋 Copy: ${key}
          </button>
          <code>${query}</code>
        `).join('')}
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
}
```

---

## Verification Checklist

### ✅ API Response Fields
- [ ] `success` = true
- [ ] `message` contains OF number
- [ ] `notification.type` = "snapshot"
- [ ] `notification.data.tables_updated` has 3 tables
- [ ] `notification.data.frozen_data` has pricing info
- [ ] `notification.data.access_snapshots` has 4 SQL queries
- [ ] `snapshot_preview.immutable` = true

### ✅ Database State After Completion
```sql
-- Verify snapshot was created
SELECT COUNT(*) FROM of_completed WHERE of_id = 42;
-- Expected: 1 record

-- Verify materials were captured
SELECT COUNT(*) FROM of_completed_materials WHERE of_id = 42;
-- Expected: 8 records (matches materials_captured count)

-- Verify operations were captured
SELECT COUNT(*) FROM of_completed_operations WHERE of_id = 42;
-- Expected: 5 records (matches operations_captured count)

-- Verify audit log entry
SELECT * FROM activity_log_v2 WHERE reference_id = 42 AND action = 'OF_COMPLETED';
-- Expected: 1 entry with timestamp
```

### ✅ Data Integrity
```sql
-- Verify pricing is frozen (no dynamic calculations)
SELECT 
  prix_unitaire_vente_ht,
  montant_vente_ht,
  cost_materiau_total_ht,
  marge_brute_pourcentage
FROM of_completed 
WHERE of_id = 42;
-- Expected: All values are static, not formulas

-- Verify materials have historical prices
SELECT 
  materiau_nom,
  prix_unitaire_achat_ht,
  montant_achat_ht
FROM of_completed_materials 
WHERE of_id = 42 
LIMIT 3;
-- Expected: Prices match what was active at completion time

-- Verify operations have real durations
SELECT 
  machine_nom,
  duree_reelle_heures,
  cout_operation_total
FROM of_completed_operations 
WHERE of_id = 42 
LIMIT 3;
-- Expected: Duration and costs are actual values, not defaults
```

---

## Testing Notes

**Performance:**
- Response time should be < 500ms (includes DB queries for statistics)
- Helper function `_get_snapshot_statistics()` queries 3 tables (fast)
- Example data limited to 3 records per table (scalable)

**Edge Cases:**
- If no materials consumed: `materials_count` = 0, `examples` = None
- If no operations performed: `operations_count` = 0, `examples` = None
- If pricing fields missing: Uses defaults (0.0 for numbers, "—" for text)

**Security:**
- Only managers/admins can call this endpoint
- User ID logged in `created_by_user_id`
- Immutable snapshot prevents unauthorized modifications
- Audit train in `activity_log_v2`

---

## Status
✅ **Implementation Complete**  
✅ **Syntax Validated**  
✅ **Helper Function Verified**  
⏳ **Pending: Functional Testing**

---

**File:** `backend/routes/of/completion.py`  
**Function:** `complete_of()`  
**Helper:** `_get_snapshot_statistics(db, of_id)`  
**Response Field:** `notification`  
**Date:** April 9, 2026  
**Version:** 1.0-Snapshot-Complete
