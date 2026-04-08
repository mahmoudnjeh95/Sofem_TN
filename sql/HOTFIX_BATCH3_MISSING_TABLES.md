# SOFEM Production Hotfix — Missing Tables & Type Casting

## Issues Fixed (Batch 3)

### Issue 1: Missing `operation_types` Table
- **Error:** `relation "operation_types" does not exist`
- **Endpoint:** `GET /api/operation-types/all` and derivatives
- **Fix:** Created `schema_v12_operation_types.sql` with complete table and default data
- **Data:** 12 standard operation types (Usinage, Assemblage, Soudage, etc.)

### Issue 2: Missing `operation_nom` Field in Fiche Query
- **Error:** `KeyError: 'operation_nom'` in fiche generation
- **Root Cause:** Query selected `op.*` but code expected aliased `operation_nom`
- **File:** `backend/routes/of/fiche.py` (line 40)
- **Fix:** Added alias `op.nom AS operation_nom` to SELECT clause

### Issue 3: Type Casting Issue — Float × Decimal
- **Error:** `TypeError: unsupported operand type(s) for *: 'float' and 'decimal.Decimal'`
- **Root Cause:** PostgreSQL returns Decimal for numeric fields; calculations mixed float × Decimal
- **Files:** `backend/routes/facture.py` (lines 263, 335, 364)
- **Fix:** Explicit casting: `float(of.get("quantite") or 1)` before arithmetic

## Deployment Steps (IN ORDER)

### **Step 1: Create Operation Types Table** ⚠️ CRITICAL
```bash
psql -U postgres -d sofem -f sql/schema_v12_operation_types.sql
```

### **Step 2: Deploy Fixed Backend Routes**
Replace files:
```
backend/routes/of/fiche.py
backend/routes/facture.py
```

### **Step 3: Restart Application**
```bash
docker restart sofem-backend
# OR
systemctl restart sofem-backend
```

### **Step 4: Test All Affected Endpoints**
```bash
TOKEN="your_jwt_token"

# Operation Types
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/api/operation-types/all

# OF Fiche (requires completed OF)
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/api/of/1/fiche

# Facture endpoints
curl -H "Authorization: Bearer $TOKEN" "http://localhost:8000/api/facture/1?type=client"
curl -H "Authorization: Bearer $TOKEN" "http://localhost:8000/api/facture/1?type=interne"
```

**All should return 200 OK without errors**

## Summary

| Issue | Component | Status |
|-------|-----------|--------|
| Missing operation_types table | Schema | ✓ Created |
| Missing operation_nom field | fiche.py | ✓ Fixed |
| Decimal/float type mismatch | facture.py | ✓ Fixed |

**Total Changes:** 3 files modified, 1 new schema file

---
**Status:** Ready for production deployment
**Migration Required:** Yes — schema_v12_operation_types.sql  
**Breaking Changes:** None
**Backward Compatible:** Yes
