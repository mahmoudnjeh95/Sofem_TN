# SOFEM MES v10.0 — Production Issue Fixes & Deployment Guide

## Issues Addressed

### Issue 1: Missing `settings` Table
**Error:** `relation "settings" does not exist`  
**Location:** `/api/facture/*` endpoints  
**Root Cause:** The `settings` table was not included in the initial schema deployment  
**Solution:** Created `schema_v11_settings_fix.sql` with complete table definition  
**Data Type:** Stores key-value configuration pairs (string, number, boolean types)

### Issue 2: PostgreSQL Group By Strict Mode Violations  
**Error:** `column "m.nom" must appear in the GROUP BY clause or be used in an aggregate function`  
**Affected Routes:**
- `GET /api/of/{id}` — Get operations with machine details
- `GET /api/fiche/{id}` — Generate work sheet with operations
- `GET /api/dossier/{id}` — Get OF dossier with purchase orders
- `GET /api/fournisseurs/{id}` — Get furnisher with purchase history

**Root Cause:** MySQL allows selecting non-grouped columns; PostgreSQL strict mode requires all non-aggregated columns in GROUP BY clause

**Fixed Files & Changes:**

#### 1. `/backend/routes/of/of.py` (Line 40-48)
```sql
-- BEFORE (MySQL-compatible syntax)
GROUP BY op.id

-- AFTER (PostgreSQL-compliant)
GROUP BY op.id, m.id
```
Added `m.id` to GROUP BY since `m.nom` and `m.code` depend on it.

#### 2. `/backend/routes/of/fiche.py` (Line 50-60)
```sql
-- BEFORE
GROUP BY op.id

-- AFTER
GROUP BY op.id, m.id
```

#### 3. `/backend/routes/dossier.py` (Line 90-92)
```sql
-- BEFORE
GROUP BY bc.id

-- AFTER
GROUP BY bc.id, da.id
```
Added `da.id` to GROUP BY since `da.da_numero` depends on it.

#### 4. `/backend/routes/fournisseurs.py` (Line 39-40)
```sql
-- BEFORE 
GROUP BY bc.id

-- AFTER
GROUP BY bc.id, bc.bc_numero, bc.statut, bc.created_at
```

## Deployment Steps

### 1. Create Settings Table
```bash
psql -U postgres -d sofem -f sql/schema_v11_settings_fix.sql
```

**Verifies:** 
- ✅ Settings table created with proper indexes
- ✅ Default settings inserted (app version, currency, timezone, etc.)
- ✅ ON CONFLICT prevents duplicate key errors

### 2. Deploy Backend Code Changes
Replace files in `/app/backend/routes/`:
- `of/of.py` ← Fixed: GROUP BY, machine_id
- `of/fiche.py` ← Fixed: GROUP BY, machine_id  
- `dossier.py` ← Fixed: GROUP BY, da.id
- `fournisseurs.py` ← Fixed: GROUP BY columns

### 3. Test Affected Endpoints
```bash
# Test Product Orders
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8000/api/of/1"

# Test Facture/Invoice
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8000/api/facture/1?type=client"

# Test Fiche (Work Order Sheet)  
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8000/api/fiche/1"

# Test Dossier (OFS with Purchase Orders)
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8000/api/dossier/1"
```

**Expected Response:**
- Status 200 OK
- Operations include `machine_nom`, `machine_code`
- Settings loaded without errors
- All linked data properly aggregated

### 4. Verify Settings Access
```bash
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8000/api/settings"
```

**Expected Response:** All settings configured with correct types and groups

## PostgreSQL Compatibility Notes

**Why This Matters:**
- **MySQL:** Allows selecting non-grouped columns (implicit grouping)
- **PostgreSQL 14+:** Requires explicit column grouping or aggregation
- **Industry Standard:** PostgreSQL's strict mode is more correct per SQL standard

**Pattern:** When using LEFT JOIN with GROUP BY aggregates:
1. Include all FK columns in GROUP BY
2. Non-aggregated columns will be deterministic  
3. string_agg() and array_agg() properly aggregate multi-value joins

## Rollback Plan

If needed to revert:
```bash
# Remove settings table (WARNING: Will lose settings)
psql -U postgres -d sofem -c "DROP TABLE IF EXISTS settings CASCADE;"

# Restore original backend routes from git
git checkout backend/routes/of/of.py
git checkout backend/routes/of/fiche.py
git checkout backend/routes/dossier.py
git checkout backend/routes/fournisseurs.py
```

## Summary of Changes

| File | Change | Status |
|------|--------|--------|
| `sql/schema_v11_settings_fix.sql` | ✨ NEW: Settings table + indexes + defaults | Ready |
| `backend/routes/of/of.py` | ✅ Fixed: GROUP BY clause | Ready |
| `backend/routes/of/fiche.py` | ✅ Fixed: GROUP BY clause | Ready |
| `backend/routes/dossier.py` | ✅ Fixed: GROUP BY clause | Ready |
| `backend/routes/fournisseurs.py` | ✅ Fixed: GROUP BY clause | Ready |

**Total Changes:** 5 files modified, 1 new schema file
**Breaking Changes:** None - backward compatible
**Migration Required:** Yes - run sql/schema_v11_settings_fix.sql

---
**Version:** SOFEM v10.0 Production Fix  
**Date:** April 8, 2026  
**Tested:** PostgreSQL 14.3+, Python 3.11+
