# SOFEM Deployment Checklist - Print This! 

## ⏱️ Time: ~10 minutes total

---

## ✅ PHASE 1: Neon Setup (2 min)

- [ ] Go to: https://console.neon.tech
- [ ] Sign up with GitHub
- [ ] Create new project → sofem_mes
- [ ] Get connection string:
      ```
      postgresql://user:password@ep-xxx.neon.tech/sofem_mes?sslmode=require
      ```
- [ ] **COPY STRING TO CLIPBOARD**

---

## ✅ PHASE 2: Neon Schema Import (1 min)

- [ ] Still in Neon Console
- [ ] Click: SQL Editor (left sidebar)
- [ ] Open file: `sql/schema_v9_of_completed_snapshot.sql`
- [ ] **Copy ALL contents**
- [ ] **Paste into SQL Editor**
- [ ] Click: Execute (green button)
- [ ] ✅ Wait for "Success"

---

## ✅ PHASE 3: Render Setup (5 min)

### Create Service
- [ ] Go to: https://dashboard.render.com
- [ ] Sign up with GitHub (same account)
- [ ] Click: New + → Web Service
- [ ] Search for: mahmoudnjeh95/Sofem_TN
- [ ] Click: Connect

### Set Environment Variables
In Render dashboard, Environment section:

- [ ] Add: `DATABASE_URL` = [PASTE from Neon]
- [ ] Add: `API_ENV` = `production`
- [ ] Add: `PYTHONUNBUFFERED` = `1`
- [ ] Click: Create Web Service
- [ ] ✅ Wait 3 minutes for deploy

---

## ✅ PHASE 4: Verify (1 min)

Open terminal and test:

```bash
# Replace: sofem-backend with your service name
curl https://sofem-backend.onrender.com/health

# Expected output:
{"status":"ok","version":"9.0"}
```

- [ ] Health check returns `ok` ✅
- [ ] **YOU'RE DONE!**

---

## 🌐 Your Production URL

```
https://sofem-backend.onrender.com
```

Update your frontend to use this URL instead of `http://localhost:8000`

---

## 🔗 Important Links

| Service | Link |
|---------|------|
| Neon Console | https://console.neon.tech |
| Render Dashboard | https://dashboard.render.com |
| Your Backend | https://sofem-backend.onrender.com |
| Render Logs | Dashboard → Your Service → Logs |

---

## ❌ If Something Goes Wrong

### Check 1: Database Connection String
```
Render Dashboard → Environment
Look for: DATABASE_URL
Does it match Neon connection string exactly?
```

### Check 2: Render Logs
```
Render Dashboard → Your Service → Logs
Scroll and look for RED ERROR messages
Copy error text and Google it
```

### Check 3: Schema Imported?
```
Neon Console → SQL Editor
Run: SELECT COUNT(*) FROM of_completed;
Should return: 0 (empty table is OK)
If error: Run schema import again
```

### Check 4: All Env Vars Set?
```
Render Dashboard → Environment
Required:
  ✓ DATABASE_URL
  ✓ API_ENV
  ✓ PYTHONUNBUFFERED
```

---

## 📱 How to Share with Team

```
Tell them to use:
https://sofem-backend.onrender.com

API Docs available at:
https://sofem-backend.onrender.com/docs
```

---

## 🎉 Success Indicators

Your deployment is working when:

- ✅ `/health` returns `{"status":"ok"}`
- ✅ No red errors in Render logs
- ✅ Can complete an OF
- ✅ Snapshot created in database
- ✅ No 500 errors in API calls
- ✅ Free tier doesn't hit limits

---

**Print this page and keep it handy!** 📋
