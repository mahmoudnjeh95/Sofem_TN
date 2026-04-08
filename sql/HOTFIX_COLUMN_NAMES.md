# SOFEM Production Hotfix — Column Name Corrections

## Issues Fixed (Batch 2)

### Column Name Discrepancies
Production database uses `numero` for purchase order numbers, not `bc_numero` or `br_numero`.

**Fixed Files:**
- `backend/routes/achats/br.py` — Updated 2 queries (list & PDF)
- `backend/routes/achats/fa.py` — Updated 2 queries (detail & PDF)
- All other routes previously fixed to use `numero`

**Error Pattern:** 
```
HINT: Perhaps you meant to reference the column "bc.numero".
```

### Deployment Checklist

**CRITICAL:** Before deploying code fixes, run the settings table migration:

```bash
# Step 1: CREATE SETTINGS TABLE (MUST RUN FIRST)
psql -U postgres -d sofem -f sql/schema_v11_settings_fix.sql

# Step 2: Deploy fixed backend routes
# - Replace all files in backend/routes/achats/
# - Replace backend/routes/dossier.py
# - Replace backend/routes/analytics.py
# - Replace backend/routes/fournisseurs.py

# Step 3: Restart application
docker restart sofem-backend
# OR
systemctl restart sofem-backend
```

**Verify:**
```bash
# Test purchase order routes
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/api/achats/bc
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/api/achats/br
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/api/achats/da
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/api/achats/br
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/api/achats/fa

# Test settings access
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/api/settings
```

**All should return 200 OK without "column does not exist" errors**

---
**Status:** Ready for deployment
**Affected Components:** Purchasing module (achats)
**Breaking Changes:** None
**Migration Required:** Yes — schema_v11_settings_fix.sql
