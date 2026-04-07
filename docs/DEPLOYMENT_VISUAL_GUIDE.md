# SOFEM Deployment Visual Guide

## The Deployment Flow (Very Clear)

```
┌─────────────────────────────────────────────────────────────┐
│ STEP 1: Create Neon PostgreSQL Database                    │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  https://console.neon.tech                                 │
│         ↓                                                   │
│  [Sign up with GitHub button]                              │
│         ↓                                                   │
│  [New Project] → sofem_mes → [Create]                      │
│         ↓                                                   │
│  CONNECTION STRING APPEARS:                                │
│  postgresql://user:pass@ep-abc123.neon.tech/sofem...       │
│         ↓                                                   │
│  📋 COPY THIS STRING                                       │
│                                                             │
└─────────────────────────────────────────────────────────────┘
                         ↓
                      (1 min)
                         ↓
┌─────────────────────────────────────────────────────────────┐
│ STEP 2: Upload Database Schema to Neon                     │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  Same browser: https://console.neon.tech                   │
│         ↓                                                   │
│  [SQL Editor] (left side)                                  │
│         ↓                                                   │
│  Open file: schema_v9_of_completed_snapshot.sql            │
│  Copy ALL                                                  │
│         ↓                                                   │
│  Paste into Neon SQL Editor                                │
│         ↓                                                   │
│  [Execute] (big green button)                              │
│         ↓                                                   │
│  Wait for: "Success!"                                      │
│                                                             │
└─────────────────────────────────────────────────────────────┘
                         ↓
                      (1 min)
                         ↓
┌─────────────────────────────────────────────────────────────┐
│ STEP 3: Deploy Backend to Render                           │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  New browser tab: https://dashboard.render.com             │
│         ↓                                                   │
│  [Sign up with GitHub] (same GitHub account)               │
│         ↓                                                   │
│  [New +] → [Web Service]                                   │
│         ↓                                                   │
│  Search: mahmoudnjeh95/Sofem_TN                            │
│  [Connect this repository]                                 │
│         ↓                                                   │
│  Settings appear:                                          │
│  ┌────────────────────────────────────────┐               │
│  │ Name: sofem-backend                    │               │
│  │ Environment: Python 3                  │               │
│  │ Plan: Free                             │               │
│  │ Build Command: ✓ (already set)         │               │
│  │ Start Command: ✓ (already set)         │               │
│  └────────────────────────────────────────┘               │
│         ↓                                                   │
│  Scroll to: Environment                                    │
│  [Add Environment Variable] ← Click this!                  │
│         ↓                                                   │
│  Add 3 variables:                                          │
│  ┌────────────────────────────────────────┐               │
│  │ Key: DATABASE_URL                      │               │
│  │ Value: [PASTE from Neon]               │               │
│  │ [Add Environment Variable]             │               │
│  │                                        │               │
│  │ Key: API_ENV                           │               │
│  │ Value: production                      │               │
│  │ [Add Environment Variable]             │               │
│  │                                        │               │
│  │ Key: PYTHONUNBUFFERED                  │               │
│  │ Value: 1                               │               │
│  └────────────────────────────────────────┘               │
│         ↓                                                   │
│  [Create Web Service] (blue button, bottom right)          │
│         ↓                                                   │
│  Watch logs scroll... (3 minutes)                          │
│         ↓                                                   │
│  When you see:                                             │
│  "=== deployment live ==="                                 │
│         ↓                                                   │
│  ✅ DEPLOYMENT SUCCESSFUL                                  │
│                                                             │
└─────────────────────────────────────────────────────────────┘
                         ↓
                      (5 min)
                         ↓
┌─────────────────────────────────────────────────────────────┐
│ STEP 4: Verify Everything Works                            │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  Open terminal:                                            │
│  $ curl https://sofem-backend.onrender.com/health          │
│         ↓                                                   │
│  Response should be:                                       │
│  {"status":"ok","version":"9.0"}                           │
│         ↓                                                   │
│  ✅ YOU'RE DONE!                                           │
│                                                             │
│  Your backend is live at:                                  │
│  https://sofem-backend.onrender.com                        │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## Where to Find Things

### In Neon Console (https://console.neon.tech)
```
LEFT SIDEBAR:
  Project Name
    ├─ Dashboard ← See database size, connections
    ├─ SQL Editor ← Upload schema, test queries
    └─ Connection String ← Get connection details

TOP RIGHT:
  [Copy] button next to "Connection string"
```

### In Render Dashboard (https://dashboard.render.com)
```
TOP RIGHT:
  [New +] → [Web Service] ← Start here

AFTER SERVICE CREATED:
  Name: sofem-backend ← Your service name
  URL: sofem-backend.onrender.com ← Your app's live URL
  
  Tabs:
    ├─ Settings ← Change plan, view build command
    ├─ Environment ← Add/edit env vars HERE
    ├─ Logs ← Scroll red errors if something breaks
    └─ Events ← See deploy history
```

---

## Copy-Paste Commands

### Test Your Deployment

```bash
# Test 1: Health check (should return {"status":"ok"})
curl https://sofem-backend.onrender.com/health

# Test 2: Get OF stats (should return data)
curl https://sofem-backend.onrender.com/api/of/stats/margin-analysis

# Test 3: Get single OF
# (Replace 1 with real OF ID)
curl https://sofem-backend.onrender.com/api/of/1/snapshot
```

### Check if Schema Uploaded

```bash
# In Neon SQL Editor, run this:
SELECT table_name FROM information_schema.tables 
WHERE table_schema = 'public' ORDER BY table_name;

# Should show:
# of_completed
# of_completed_materials
# of_completed_operations
# ... etc
```

---

## What Each Part Does

### Neon (Database)
```
Stores your data
├─ OF Completed snapshots (immutable invoices)
├─ Material consumption records
├─ Operation logs
└─ Audit trail
```

### Render (Web Server)
```
Runs your FastAPI backend
├─ Listens for API requests
├─ Queries Neon database
├─ Returns JSON responses
└─ Serves to your frontend
```

### Your render.yaml
```
Tells Render HOW to deploy
├─ Install dependencies (requirements.txt)
├─ Start FastAPI server
└─ Set environment variables
```

---

## Troubleshooting Visual Guide

```
Is health check returning OK?
       ↓
       ├─ YES → ✅ You're good!
       │
       └─ NO → Check Render logs
              ↓
              Is there a database error?
                    ↓
                    ├─ YES → Check DATABASE_URL in env
                    │        Does it match Neon exactly?
                    │
                    └─ NO → Is it a Python error?
                           Copy error, Google it
```

---

## URLs to Remember

```
Neon Console:          https://console.neon.tech
Render Dashboard:      https://dashboard.render.com
Your App (when live):  https://sofem-backend.onrender.com
API Documentation:     https://sofem-backend.onrender.com/docs
```

---

## Timeline

```
Timeline: ~10 minutes total

0:00 - 2:00  | Create Neon account, get connection string
2:00 - 3:00  | Upload schema to Neon
3:00 - 8:00  | Deploy to Render (mostly waiting)
8:00 - 9:00  | Verify with curl command
9:00 - 10:00 | Check logs, celebrate! 🎉
```

---

**Print this page! Reference it while deploying!** 📄
