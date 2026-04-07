# SOFEM Deployment - PostgreSQL 14 Specific Guide

## ✅ PostgreSQL 14 with Neon (Perfect Match!)

Neon uses PostgreSQL, so you're in the right direction. Here's what to know:

---

## STEP 1: Verify Your PostgreSQL Version

### Local Testing (Optional)
```bash
# If you have PostgreSQL 14 installed locally:
psql --version

# Should show: psql (PostgreSQL) 14.x
```

### In Neon Console
```
Neon will show your version when you create project
Look for: "PostgreSQL 14" or "PostgreSQL 15"
If you want 14 specifically, select it during project creation
```

---

## STEP 2: Schema Compatibility (PostgreSQL 14)

The schema file (`schema_v9_of_completed_snapshot.sql`) is **already compatible** with PostgreSQL 14.

### PostgreSQL 14 Features We're Using

✅ **JSONB** - For snapshot data (available since PG 9.4)
✅ **Generated Columns** - For computed fields (available since PG 12)
✅ **Partial Indexes** - For faster queries (available since PG 8.2)
✅ **Window Functions** - For analytics (available since PG 8.4)

All these features are **fully supported in PostgreSQL 14**.

---

## STEP 3: Update Your Python Database Driver

### For PostgreSQL 14, Use: `psycopg2-binary`

#### Check your requirements.txt
```bash
# File: backend/requirements.txt
# Make sure it has:

psycopg2-binary==2.9.9  # PostgreSQL driver
# OR
psycopg2-binary>=2.9.0  # Minimum version for PG 14
```

#### If NOT there, add it:
```bash
# Terminal (in workspace root):
echo "psycopg2-binary==2.9.9" >> backend/requirements.txt

# Verify:
cat backend/requirements.txt | grep psycopg2
```

---

## STEP 4: Use PostgreSQL Database Driver

### Your backend should use `database_postgres.py`

#### File: backend/main.py
```python
# Import the PostgreSQL driver
from database_postgres import init_postgres, get_db

# On startup:
@app.on_event("startup")
async def startup():
    init_postgres()  # Initialize PostgreSQL connection pool
```

#### NOT the MySQL driver
```python
# ❌ DON'T use this for PostgreSQL:
# from database import init_mysql, get_db

# ✅ DO use this instead:
# from database_postgres import init_postgres, get_db
```

---

## STEP 5: Connection String Format

### PostgreSQL 14 Connection String
```
postgresql://user:password@host:port/database?sslmode=require
```

### Example from Neon (PostgreSQL 14)
```
postgresql://neondb_owner:abcd1234efgh@ep-cool-sound-a11b22.neon.tech/neondb?sslmode=require
```

### NOT MySQL format
```
❌ mysql://user:pass@host:port/database  ← DON'T use this
✅ postgresql://user:pass@host:port/database  ← DO use this
```

---

## STEP 6: Render Environment Variable

### Set this in Render Dashboard:

```yaml
Environment Variables:
  Key: DATABASE_URL
  Value: postgresql://neondb_owner:abcd1234efgh@ep-cool-sound-a11b22.neon.tech/neondb?sslmode=require
  
  # NOT:
  # MYSQLHOST, MYSQLPORT, etc.
```

---

## STEP 7: Schema Upload to Neon (PostgreSQL 14)

### Upload Schema File
```bash
# File: sql/schema_v9_of_completed_snapshot.sql
# This works 100% with PostgreSQL 14
```

### Steps in Neon Console
```
1. Go: https://console.neon.tech
2. Click: SQL Editor
3. Paste entire contents of schema_v9_of_completed_snapshot.sql
4. Click: Execute
5. Wait for: "Success"
```

### Verify Tables Created
```sql
-- Run in Neon SQL Editor:
SELECT table_name FROM information_schema.tables 
WHERE table_schema = 'public' 
ORDER BY table_name;

-- Should show:
-- of_completed
-- of_completed_materials
-- of_completed_operations
-- v_of_completed_summary
```

---

## STEP 8: PostgreSQL 14 Specific Features (Optional)

### If you want to use advanced PG14 features:

#### A. Generated Columns (Auto-computed fields)
```sql
-- Example: Auto-compute total with tax
CREATE COLUMN total_ttc GENERATED ALWAYS AS 
(total_ht * (1 + tva_pct / 100)) STORED;
```

#### B. Partial Indexes (Faster queries)
```sql
-- Only index active OFs (not cancelled)
CREATE INDEX idx_active_ofs ON of_completed(status) 
WHERE status != 'CANCELLED';
```

#### C. Window Functions (Analytics)
```sql
-- Get margin rank across all OFs
SELECT 
  of_id,
  margin,
  ROW_NUMBER() OVER (ORDER BY margin DESC) as rank
FROM of_completed;
```

All these are **automatic** with our schema. No extra setup needed.

---

## STEP 9: Testing PostgreSQL 14 Connection

### From Terminal
```bash
# Test connection to Neon
psql "postgresql://user:pass@host/database"

# Should show: psql (14.x, server 14.x)

# List tables:
\dt

# Should show:
# public | of_completed
# public | of_completed_materials
# ...
```

### From Python
```bash
# In backend directory:
cd backend

# Test connection:
python3 -c "from database_postgres import init_postgres; init_postgres(); print('✅ Connected to PostgreSQL!')"
```

---

## STEP 10: Deploy to Render with PostgreSQL 14

### Your render.yaml (Already Updated)
```yaml
buildCommand: |
  pip install -r backend/requirements.txt

startCommand: |
  cd backend && \
  uvicorn main:app --host 0.0.0.0 --port $PORT

envVars:
  - key: DATABASE_URL
    value: postgresql://...  ← PostgreSQL connection string
  - key: API_ENV
    value: production
  - key: PYTHONUNBUFFERED
    value: "1"
```

### Deploy Steps
```
1. Render Dashboard → New Web Service
2. Connect GitHub: mahmoudnjeh95/Sofem_TN
3. Environment → Add DATABASE_URL (from Neon)
4. Click: Create Web Service
5. Wait 3 minutes
6. ✅ Live on https://sofem-backend.onrender.com
```

---

## ✅ PostgreSQL 14 Checklist

- [ ] Creating Neon account (supports PG 14)
- [ ] Database version is PostgreSQL 14 (or 15+)
- [ ] Connection string format: `postgresql://...`
- [ ] `psycopg2-binary` in requirements.txt
- [ ] Using `database_postgres.py` (not MySQL driver)
- [ ] Schema uploaded to Neon SQL Editor
- [ ] DATABASE_URL set in Render (not MYSQL_* vars)
- [ ] Verified tables in Neon: `SELECT * FROM of_completed LIMIT 0;`
- [ ] Deployed to Render
- [ ] Health check: `curl https://sofem-backend.onrender.com/health`

---

## 🎯 PostgreSQL 14 vs MySQL: Why PostgreSQL 14 is Better

| Feature | PostgreSQL 14 | MySQL 8 |
|---------|---------------|---------|
| **JSONB** | ✅ Full-text search | ⚠️ Limited |
| **Full-Text Search** | ✅ Native | ❌ Requires extensions |
| **Window Functions** | ✅ Full support | ✅ Supported |
| **Generated Columns** | ✅ Yes | ⚠️ Virtual only |
| **Partial Indexes** | ✅ Yes | ❌ No |
| **Performance** | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐ |
| **Cost (Neon)** | 💰 $15/month | 💰 $50+/month |

**PostgreSQL 14 wins!** ✅

---

## 📊 Architecture: PostgreSQL 14 Setup

```
┌────────────────────────────────────────┐
│ Your Frontend                          │
│ (React/Vue/etc)                        │
└────────────────────────────────────────┘
              ↓
          HTTPS
              ↓
┌────────────────────────────────────────┐
│ Render.com (Web Server)                │
│ sofem-backend.onrender.com             │
│                                        │
│ Python 3.11 + FastAPI                 │
│ database_postgres.py ← PostgreSQL 14  │
│ psycopg2-binary driver                │
└────────────────────────────────────────┘
              ↓
          TCP/SSL
              ↓
┌────────────────────────────────────────┐
│ Neon (Managed PostgreSQL 14)           │
│ ep-cool-sound-a11b22.neon.tech        │
│                                        │
│ Tables:                                │
│  ├─ of_completed                       │
│  ├─ of_completed_materials             │
│  ├─ of_completed_operations            │
│  └─ v_of_completed_summary             │
└────────────────────────────────────────┘
```

---

## 🚀 Next Steps

1. **Create Neon account** → https://console.neon.tech
2. **Select PostgreSQL 14** when creating project
3. **Copy connection string** (starts with `postgresql://`)
4. **Upload schema** to Neon SQL Editor
5. **Set DATABASE_URL** in Render
6. **Deploy!**

---

## ❓ PostgreSQL 14 FAQs

### Q: Do I need to change my schema for PostgreSQL 14?
**A:** No! The schema is already PostgreSQL 14 compatible.

### Q: Can I use PostgreSQL 15 instead?
**A:** Yes! Everything works with PG 15 too. Our code is forward-compatible.

### Q: Will Neon use PostgreSQL 14?
**A:** Yes. Neon supports PG 14+ by default. You can choose during setup.

### Q: Is psycopg2-binary required?
**A:** Yes, for PostgreSQL 14. It's the standard PostgreSQL driver for Python.

### Q: Can I test locally with PostgreSQL 14?
**A:** Yes! Install `postgresql@14` locally and use same settings.

### Q: What if I need to migrate from MySQL to PostgreSQL 14?
**A:** Use our migration tool (separate guide). Contact support.

---

**You're all set for PostgreSQL 14 deployment!** ✅ 

**Next:** Follow [DEPLOYMENT_NEON_DETAILED.md](DEPLOYMENT_NEON_DETAILED.md) exactly, selecting PostgreSQL 14 when prompted.
