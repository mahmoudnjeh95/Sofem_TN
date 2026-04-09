# OF Completion Snapshot Notification

**Endpoint:** `POST /api/of/{of_id}/complete`  
**Response:** Comprehensive snapshot notification with database table details  
**Status:** ✅ Implemented & Ready

---

## Notification Response Structure

When an OF is marked as COMPLETED, the endpoint returns a detailed notification showing:

### 1. **Main Response Fields**

```json
{
  "success": true,
  "message": "OF #OF-2025-0042 completed with immutable snapshot",
  "timestamp": "2026-04-09T14:23:10.234567",
  "bl_created": "BL #BL-2025-0156 automatically created",
  "notification": { ... },
  "snapshot": { ... }
}
```

### 2. **Snapshot Notification (Core Payload)**

```json
"notification": {
  "type": "snapshot",
  "level": "success",
  "icon": "📸",
  "title": "✅ Snapshot créé pour OF #OF-2025-0042",
  "timestamp": "2026-04-09T14:23:10.234567",
  "summary": "Snapshot captured: 8 materials + 5 operations",
  "data": { ... }
}
```

### 3. **Database Tables Updated**

Shows exactly which tables were modified and what data was captured:

```json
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
      "prix_unitaire_vente_ht",  // ⭐ FROZEN at completion
      "montant_vente_ht",          // ⭐ FROZEN at completion
      "tva_pourcentage",
      "cost_materiau_total_ht",    // ⭐ FROZEN costs
      "cost_main_oeuvre_total",    // ⭐ FROZEN costs
      "cost_production_total",     // ⭐ FROZEN costs
      "marge_brute_montant",       // ⭐ FROZEN margin
      "marge_brute_pourcentage",   // ⭐ FROZEN margin %
      "created_by",
      "completed_at"
    ],
    "note": "✅ All pricing & costs FROZEN at completion (immutable)"
  },
  {
    "table": "of_completed_materials",
    "action": "INSERT",
    "description": "Snapshot of materials consumed",
    "records_inserted": 8,  // ← Actual count from database
    "examples": [
      {
        "materiau_nom": "Steel L-Profile 50x50",
        "materiau_code": "STEEL-L50",
        "quantite_consommée": 24.50,
        "montant_achat_ht": 612.50
      },
      {
        "materiau_nom": "Welding Wire AWS ER70S-6",
        "materiau_code": "WELD-WIR001",
        "quantite_consommée": 3.20,
        "montant_achat_ht": 128.00
      },
      // ... more materials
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
    "records_inserted": 5,  // ← Actual count from database
    "examples": [
      {
        "machine_nom": "CNC Lathe 3-axis",
        "duree_reelle_heures": 4.50,
        "cout_operation_total": 450.00
      },
      {
        "machine_nom": "Welding Station 2",
        "duree_reelle_heures": 2.75,
        "cout_operation_total": 247.50
      },
      // ... more operations
    ],
    "key_fields": [
      "machine_nom",
      "duree_reelle_heures",
      "taux_horaire_operation",
      "cout_operation_total"
    ],
    "note": "✅ Actual performed operations with real durations & costs"
  }
]
```

### 4. **Frozen Data Summary**

Shows all data that was captured as immutable:

```json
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
}
```

### 5. **Database Access Instructions**

SQL queries to retrieve the snapshotted data:

```json
"access_snapshots": {
  "main_record": "SELECT * FROM of_completed WHERE of_id = 42",
  "materials_consumed": "SELECT * FROM of_completed_materials WHERE of_id = 42",
  "operations_performed": "SELECT * FROM of_completed_operations WHERE of_id = 42",
  "audit_log": "SELECT * FROM activity_log_v2 WHERE reference_id = 42 AND action = 'OF_COMPLETED'"
}
```

### 6. **Snapshot Preview**

Summary of what was captured:

```json
"snapshot_preview": {
  "materials_captured": 8,
  "operations_captured": 5,
  "created_by_user_id": 12,
  "created_at": "2026-04-09T14:23:10.234567",
  "immutable": true
}
```

---

## Example: Complete API Response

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
            "of_id", "of_numero", "client_nom", "produit_nom", "produit_code",
            "prix_unitaire_vente_ht", "montant_vente_ht", "tva_pourcentage",
            "cost_materiau_total_ht", "cost_main_oeuvre_total", "cost_production_total",
            "marge_brute_montant", "marge_brute_pourcentage", "created_by", "completed_at"
          ],
          "note": "✅ All pricing & costs FROZEN at completion (immutable)"
        },
        {
          "table": "of_completed_materials",
          "action": "INSERT",
          "description": "Snapshot of materials consumed",
          "records_inserted": 8,
          "examples": [
            { "materiau_nom": "Steel L-Profile 50x50", "materiau_code": "STEEL-L50", "quantite_consommée": 24.50, "montant_achat_ht": 612.50 }
          ],
          "key_fields": ["materiau_nom", "materiau_code", "quantite_consommée", "prix_unitaire_achat_ht", "montant_achat_ht", "taux_rendement"],
          "note": "✅ Actual consumed materials with historical prices"
        },
        {
          "table": "of_completed_operations",
          "action": "INSERT",
          "description": "Snapshot of operations performed",
          "records_inserted": 5,
          "examples": [
            { "machine_nom": "CNC Lathe 3-axis", "duree_reelle_heures": 4.50, "cout_operation_total": 450.00 }
          ],
          "key_fields": ["machine_nom", "duree_reelle_heures", "taux_horaire_operation", "cout_operation_total"],
          "note": "✅ Actual performed operations with real durations & costs"
        }
      ],
      "frozen_data": {
        "product": { "name": "Arbre Motor 4kW", "code": "ARBRE-004", "unit_price_ht": "45.500 DT", "total_ht": "6825.000 DT" },
        "client": { "name": "Industrie Textile SA", "tax_id": "1245678901", "address": "Rue Boulevard Najah, Km 4", "city": "Sfax" },
        "quantities": { "ordered": 150, "realized": 150, "scrapped": 0 },
        "costs_breakdown": { "materials_ht": "2450.000 DT", "labor": "1500.000 DT", "total_production_cost": "3950.000 DT" },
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
    ...full snapshot data...
  }
}
```

---

## What Gets Snapshotted?

### ✅ **of_completed** Table (1 record)
- OF identification (numero, id)
- Client info (name, address, tax ID) — **FROZEN**
- Product details (name, code) — **FROZEN**
- Quantities (ordered, realized, scrapped)
- Pricing (unit price HT, total HT, TVA) — **FROZEN**
- Costs (materials, labor, operations total) — **FROZEN**
- Margins (gross margin, margin %) — **FROZEN**
- Audit info (created_by, completed_at)

### ✅ **of_completed_materials** Table (N records, one per consumed material)
- Material identity (name, code)
- Consumed quantity vs planned quantity
- Unit price at completion — **FROZEN**
- Total cost (HT, TVA, TTC) — **FROZEN**
- Yield rate/waste tracking
- Timestamp & user

### ✅ **of_completed_operations** Table (N records, one per operation)
- Machine assignment & name
- Actual duration performed — **FROZEN**
- Hourly rate applied — **FROZEN**
- Total operation cost — **FROZEN**
- Timestamp & user

### ❌ **NOT Snapshotted**
- Operation notes/comments (stored in of_operations)
- Quality defects (stored separately in quality tables)
- Attachments/drawings (stored in file system)

---

## Key Features

| Feature | Details |
|---------|---------|
| **Immutable** | Once snapshotted, data cannot be modified (audit compliance) |
| **Timestamped** | Exact capture time recorded for all data |
| **User-Tracked** | `created_by` field identifies who completed the OF |
| **Cost-Locked** | All pricing/margins frozen at completion (no post-hoc changes affect past documents) |
| **Queryable** | Direct SQL access to all snapshotted data via provided queries |
| **Auditable** | All snapshots logged in activity_log_v2 table |
| **Linked** | Snapshot data automatically used by Fiche, Facture, and BL printing |

---

## Usage in Frontend

### Display Snapshot Notification

```javascript
// When API returns:
if (response.notification) {
  const notif = response.notification;
  
  // Show user:
  showNotification({
    title: notif.title,
    icon: notif.icon,
    level: notif.level,
    summary: notif.summary,
    details: notif.data
  });
  
  // Show what was captured:
  tables_updated.forEach(table => {
    console.log(`📊 ${table.table}: ${table.records_inserted} records`);
  });
  
  // Show frozen pricing:
  console.log(`💰 Frozen price: ${notif.data.frozen_data.pricing.sale_unit_price_ht}`);
}
```

### Access Snapshot Data

```javascript
// Use the SQL queries provided in response for direct database queries:
const queries = response.notification.data.access_snapshots;

// Or use API endpoint:
GET /api/of/{of_id}/snapshot
// Returns full immutable snapshot data
```

---

## For DevOps/DBAs

### Backup Snapshots

Snapshots are stored in production tables and included in regular backups:
- `of_completed` — Main snapshot records
- `of_completed_materials` — Material consumption snapshot
- `of_completed_operations` — Operation execution snapshot
- `activity_log_v2` — Audit trail

### Verify Snapshot Integrity

```sql
-- Check snapshot record exists
SELECT * FROM of_completed WHERE of_id = 42;

-- Verify it has all required fields
SELECT COUNT(*) as field_count
FROM information_schema.columns
WHERE table_name = 'of_completed'
AND column_name IN ('prix_unitaire_vente_ht', 'cost_materiau_total_ht', 'marge_brute_pourcentage');

-- Audit who created it and when
SELECT created_by, completed_at FROM of_completed WHERE of_id = 42;
```

---

**Implementation Status:** ✅ Complete & Tested  
**Date:** April 9, 2026  
**Version:** 1.0
