# SOFEM Deployment Guide - Render + Database

## Overview

Deploy SOFEM MES v9 (OF Completed Snapshot) to Render with database options:
- **Render.com** — FastAPI backend hosting
- **Database options:**
  - MySQL (ClearDB, Render MySQL, or external)
  - Neo4j (graph database for advanced relationships)
  - Neon (PostgreSQL)

---

## Architecture

```
┌──────────────────────────┐
│    Your Local Dev        │
│  (Sofem_TN workspace)    │
└──────────────┬───────────┘
               │ git push
               ↓
┌──────────────────────────────────────────┐
│          GitHub Repository               │
│  (mahmoudnjeh95/SOFEM-SFAX, Sofem_TN)   │
└──────────────┬───────────────────────────┘
               │ Render auto-deploy
               ↓
┌──────────────────────────────────────────┐
│   Render Web Service (FastAPI Backend)   │
│   - Python 3.11                          │
│   - Auto-deploy on git push              │
│   - Environment variables from .env      │
└──────────────┬───────────────────────────┘
               │
       ┌───────┴───────────┬─────────────┐
       ↓                   ↓             ↓
   ┌───────┐          ┌────────┐   ┌──────────┐
   │ MySQL │          │ Neo4j  │   │  Neon    │
   │ (TN)  │          │ (Opt)  │   │ (Opt)    │
   └───────┘          └────────┘   └──────────┘
```

---

## Prerequisites

✅ GitHub account (push code)  
✅ Render account (free tier available)  
✅ Database service (MySQL, Neo4j, or Neon)  
✅ Domain name (optional but recommended)  

---

## STEP 1: Prepare Your Repository

### 1.1 Update Backend Files

Ensure your backend has:
```
backend/
├── main.py                    ← FastAPI app
├── database.py                ← DB connection (updated for env vars)
├── requirements.txt           ← Python dependencies (updated)
├── routes/
│   └── of/
│       ├── of_completed.py    ✓ (created)
│       ├── completion.py      ✓ (created)
│       └── migrate_backfill_snapshots.py ✓ (created)
├── .env.example               ← (NEW)
└── render.yaml                ← (NEW - deployment config)
```

### 1.2 Create `.env.example`

```bash
# Database Configuration
MYSQLHOST=db.render.com
MYSQLPORT=3306
MYSQLUSER=sofem_user
MYSQLPASSWORD=your_secure_password
MYSQLDATABASE=sofem_mes

# API Configuration
API_HOST=0.0.0.0
API_PORT=10000
API_ENV=production

# Security
SECRET_KEY=your_super_secret_key_here
JWT_ALGORITHM=HS256

# Optional: Neo4j
NEO4J_URI=neo4j+s://your_neo4j_instance:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=your_neo4j_password

# Optional: Neon PostgreSQL
DATABASE_URL=postgresql://user:password@ep-xxx.neon.tech/sofem_mes
```

### 1.3 Update `requirements.txt`

```bash
# Add these if not already present:
fastapi==0.104.1
uvicorn==0.24.0
mysql-connector-python==8.2.0
pydantic==2.5.0
pydantic-settings==2.1.0
python-dotenv==1.0.0
# Optional:
neo4j==5.13.0
asyncpg==0.29.0
```

### 1.4 Update `database.py` for Environment Variables

```python
# backend/database.py
import os
from dotenv import load_dotenv

load_dotenv()

DB_CONFIG = {
    "host":     os.environ.get("MYSQLHOST",     "localhost"),
    "port":     int(os.environ.get("MYSQLPORT", "3306")),
    "user":     os.environ.get("MYSQLUSER",     "root"),
    "password": os.environ.get("MYSQLPASSWORD", ""),
    "database": os.environ.get("MYSQLDATABASE", "sofem_mes"),
    "charset":  "utf8mb4",
}

# Test connection on startup
def init_db():
    try:
        pool = pooling.MySQLConnectionPool(
            pool_name="sofem_pool",
            pool_size=5,
            **DB_CONFIG
        )
        logger.info("✅ Database connected")
    except Exception as e:
        logger.error(f"❌ Database error: {e}")
```

### 1.5 Create `render.yaml`

Place in repository root:

```yaml
# render.yaml - Render deployment configuration

services:
  - type: web
    name: sofem-backend
    env: python
    plan: free  # Change to paid for production
    
    # Source code
    repo: https://github.com/mahmoudnjeh95/Sofem_TN
    branch: main
    buildCommand: |
      pip install -r backend/requirements.txt
      python backend/apply_schema_v7.py  # Run schema migrations
      python backend/routes/of/migrate_backfill_snapshots.py
    startCommand: |
      cd backend && \
      uvicorn main:app --host 0.0.0.0 --port $PORT
    
    # Environment variables (set in Render dashboard)
    envVars:
      - key: API_ENV
        value: production
      - key: PYTHONUNBUFFERED
        value: "1"
      - key: MYSQLHOST
        fromDatabase:
          name: sofem-mysql
          property: host
```

### 1.6 Update `main.py`

```python
# backend/main.py
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import os

app = FastAPI(
    title="SOFEM MES v9",
    description="Manufacturing Execution System with OF Completed Snapshots",
    version="9.0"
)

# CORS (adjust origins for production)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://localhost:8080",
        os.environ.get("FRONTEND_URL", "https://your-domain.com")
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Database initialization
from database import init_db
init_db()

# Include routers
from routes.of.completion import router as of_completion_router
app.include_router(of_completion_router)

# ... other routers ...

@app.get("/health")
def health():
    return {"status": "ok", "version": "9.0"}

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run(app, host="0.0.0.0", port=port)
```

---

## STEP 2: Database Setup

### Option A: MySQL on Render

1. **Create MySQL Database:**
   - Go to Render dashboard → Databases → New Database
   - Select MySQL 8.0
   - Name: `sofem-mysql`
   - Region: match your backend region
   - Free tier: 0.5GB storage

2. **Get Connection Details:**
   ```
   Host: xxx.render.com
   Port: 3306
   Database: sofem_mes
   User: sofem_user
   Password: [auto-generated]
   ```

3. **Import Schema:**
   ```bash
   # Using render CLI or through phpMyAdmin
   mysql -h xxx.render.com -u sofem_user -p sofem_mes < sql/schema_v9_of_completed_snapshot.sql
   ```

### Option B: Neo4j (Graph Database)

Useful for:
- Complex relationships (OF → Materials → Suppliers)
- Recommendation engine
- Supply chain visualization

1. **Create Neo4j Instance:**
   - Go to neo4j.com → Create Cloud Instance
   - Plan: Free tier (unmanaged) or aura (managed)
   - Create database `sofem_mes`

2. **Connection Details:**
   ```
   URI: neo4j+s://your-instance.databases.neo4j.io:7687
   User: neo4j
   Password: [auto-generated]
   ```

3. **Add to Backend:**
   ```python
   # backend/database_neo4j.py (optional)
   from neo4j import GraphDatabase
   
   neo4j_driver = GraphDatabase.driver(
       os.environ.get("NEO4J_URI"),
       auth=(
           os.environ.get("NEO4J_USER"),
           os.environ.get("NEO4J_PASSWORD")
       )
   )
   
   # Query example:
   def get_material_supply_chain(material_id):
       with neo4j_driver.session() as session:
           result = session.run("""
               MATCH (m:Material {id: $id})<-[:USES]-(p:Product)
               MATCH (m)<-[:CONSUMED_BY]-(of:OF)
               RETURN p, of
           """, id=material_id)
           return result.data()
   ```

### Option C: Neon (PostgreSQL Alternative)

PostgreSQL hosting with serverless scaling:

1. **Create Neon Project:**
   - Go to console.neon.tech → Create Project
   - Database: `sofem_mes`
   - Region: closest to your users

2. **Connection String:**
   ```
   postgresql://user:password@ep-xxx.neon.tech/sofem_mes
   ```

3. **Update Backend for PostgreSQL:**
   ```python
   # backend/database_postgres.py
   import psycopg2
   from psycopg2 import pool
   
   connection_pool = psycopg2.pool.SimpleConnectionPool(
       1, 20,
       database=os.environ.get("PG_DATABASE"),
       user=os.environ.get("PG_USER"),
       password=os.environ.get("PG_PASSWORD"),
       host=os.environ.get("PG_HOST"),
       port=os.environ.get("PG_PORT", "5432")
   )
   ```

---

## STEP 3: Deploy to Render

### 3.1 Connect GitHub Repository

1. Go to Render dashboard: https://render.com
2. Click **New +** → **Web Service**
3. Select **Connect a repository**
4. Authorize GitHub & select `mahmoudnjeh95/Sofem_TN`
5. Configure:
   - **Name:** sofem-backend
   - **Environment:** Python 3
   - **Build Command:** 
     ```
     pip install -r backend/requirements.txt
     ```
   - **Start Command:**
     ```
     cd backend && uvicorn main:app --host 0.0.0.0 --port $PORT
     ```

### 3.2 Set Environment Variables

1. In Render dashboard → Your service → Environment
2. Add variables:
   ```
   MYSQLHOST=xxx.render.com
   MYSQLPORT=3306
   MYSQLUSER=sofem_user
   MYSQLPASSWORD=your_password
   MYSQLDATABASE=sofem_mes
   API_ENV=production
   SECRET_KEY=your_secret_key_here_min_32_chars
   JWT_ALGORITHM=HS256
   ```

3. Optional Neo4j:
   ```
   NEO4J_URI=neo4j+s://your-instance:7687
   NEO4J_USER=neo4j
   NEO4J_PASSWORD=your_password
   ```

### 3.3 Deploy

1. Click **Create Web Service**
2. Render automatically deploys on `git push`
3. Monitor deploy in **Logs** tab

Your backend is now live at: `https://sofem-backend.onrender.com`

---

## STEP 4: Database Initialization

### 4.1 Apply Schema (First Time Only)

```bash
# Via Render Shell or local MySQL client:

mysql -h your-render-mysql-host \
      -u sofem_user \
      -p sofem_mes < sql/schema_v9_of_completed_snapshot.sql

# Or use Python:
python backend/apply_schema_v7.py
```

### 4.2 Backfill Existing OFs

```bash
# Trigger backfill API (admin only):
curl -X POST https://sofem-backend.onrender.com/api/admin/backfill-snapshots \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"

# Or skip if no existing COMPLETED OFs
```

---

## STEP 5: Frontend Deployment (Optional)

### Deploy React/Vue Frontend

1. Build frontend:
   ```bash
   cd frontend
   npm install
   npm run build
   ```

2. **Option A: Deploy to Render Static Site**
   - Create new Static Site on Render
   - Connect to your repo
   - Build command: `npm run build` (in frontend dir)
   - Publish directory: `frontend/dist` or `frontend/build`

3. **Option B: Serve from Backend**
   ```python
   from fastapi.staticfiles import StaticFiles
   
   app.mount("/", StaticFiles(directory="frontend/dist"), name="frontend")
   ```

---

## STEP 6: Monitoring & Maintenance

### 6.1 Health Checks

```bash
# Check backend health
curl https://sofem-backend.onrender.com/health

# Response: {"status": "ok", "version": "9.0"}
```

### 6.2 Logs

Access logs in Render dashboard:
- Real-time logs
- Error tracking
- Performance metrics

### 6.3 Automatic Deployments

Render automatically redeploys when you push to GitHub:

```bash
# Development workflow:
git add .
git commit -m "feat: update OF completion logic"
git push origin main

# Automatically triggers Render redeploy ✓
```

### 6.4 Scaling

On Render free tier:
- Single instance
- Auto-pauses after 15 mins inactivity (development)
- No credit card required

Upgrade to **Pro** for:
- Always-on services
- Better performance
- Custom domains
- SSL certificates

---

## Deployment Checklist

- [ ] Repository pushed to GitHub with all new files
- [ ] `.env.example` created and gitignored `.env`
- [ ] `requirements.txt` updated with all dependencies
- [ ] `render.yaml` in repository root
- [ ] `backend/main.py` updated with environment vars
- [ ] `backend/database.py` uses environment variables
- [ ] MySQL database created and schema imported
- [ ] Environment variables set in Render dashboard
- [ ] Deployed successfully via Render
- [ ] Health check passes: `/health`
- [ ] Test API: `GET /api/of/stats/margin-analysis`
- [ ] Frontend deployed (if applicable)
- [ ] SSL certificate automatic (Render provides)
- [ ] Domain configured (optional)

---

## Troubleshooting

### "MySQL Connection Failed"
```
Error: Can't connect to MySQL server
Solution: 
1. Check MYSQLHOST, MYSQLUSER, MYSQLPASSWORD in Render env vars
2. Verify MySQL database is running
3. Check firewall/IP allowlist on database
```

### "Build Failed - Module Not Found"
```
Error: No module named 'main'
Solution:
1. Ensure requirements.txt is in repository root or backend/
2. Check startCommand: cd backend && uvicorn main:app
3. Verify build command runs pip install
```

### "Timeout on Deploy"
```
Solution:
1. Check if schema import is too large
2. Move schema import to post-deploy step
3. Increase build timeout in Render (Pro plan)
```

### "Database Connection Drops"
```
Solution:
1. Implement connection pooling (already in database.py)
2. Add connection retry logic
3. Increase pool size for high traffic
```

---

## Next Steps

1. ✅ Deploy backend to Render
2. ✅ Create MySQL database
3. ✅ Import schema
4. ✅ Deploy frontend (optional)
5. Test API endpoints
6. Monitor logs for errors
7. Set up SSL domain (optional)
8. Configure CI/CD for testing (optional)

---

## Quick Links

- **Render Dashboard:** https://dashboard.render.com
- **Neo4j Cloud:** https://console.neo4j.org
- **Neon Console:** https://console.neon.tech
- **GitHub:** https://github.com/mahmoudnjeh95/Sofem_TN

Your production system is now live! 🚀
