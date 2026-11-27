# 📊 Backup Download Progress & Logging Guide

## Overview
Added **animated progress bar** and **detailed logging** for backup operations (download & local save).

---

## 🎨 Frontend Progress Bar

### UI Components

**Progress Container** (hidden by default):
```plain
┌────────────────────────────────────────────────┐
│ ⏳ Préparation de la sauvegarde...              │
├────────────────────────────────────────────────┤
│ [████░░░░░░░░░░░░░░░░░░░░░░░░░] 45%          │
└────────────────────────────────────────────────┘
```

**Status States:**
- 🔄 → Initializing
- ⏳ → Processing/Creating
- 📥 → Downloading
- ✅ → Completed
- ❌ → Error

### Helper Functions (JavaScript)

```javascript
showBackupProgress(show: boolean)        // Toggle progress bar visibility
setBackupStatus(message, spinner)        // Update status text + emoji
disableBackupButtons(disabled: boolean)  // Lock/unlock action buttons
```

### User Flow

1. **Click "Télécharger" or "Créer locale"**
   - Progress bar appears
   - Status: "🔄 Préparation..."
   - Buttons disabled (prevents double-click)

2. **During backup creation**
   - Status: "⏳ Création de la sauvegarde..."
   - Backend logs file operations

3. **Download/Save starts**
   - Status: "📥 Téléchargement en cours..." (for download)
   - Progress bar animates smoothly

4. **Complete**
   - Status: "✅ Téléchargement complété: backup_20260529_143022.sql"
   - After 2 seconds: progress bar hides
   - Buttons re-enabled
   - Toast confirmation shows

---

## 📝 Backend Logging

### Log Levels & Emojis

| Emoji | Level | Example |
|-------|-------|---------|
| 📥 | INFO | Request received |
| 🔄 | INFO | Processing started |
| 📊 | INFO | File size, duration |
| ✅ | INFO | Operation completed |
| ⚠️ | WARNING | Configuration missing |
| ❌ | ERROR | Operation failed |
| ⏱️ | ERROR | Timeout (>5min) |

### Log Examples

**Successful Download:**
```log
2026-05-29 14:30:22 - INFO - 📥 Download backup requested
2026-05-29 14:30:22 - INFO - 🔄 Starting backup: sofem_backup_20260529_143022.sql
2026-05-29 14:30:28 - INFO - ✅ Backup completed: 245.32MB in 6.2s → /tmp/sofem_backups/sofem_backup_20260529_143022.sql
2026-05-29 14:30:28 - INFO - 📦 Backup ready for download: 245.32MB - sofem_backup_20260529_143022.sql
```

**Local Backup Creation:**
```log
2026-05-29 14:31:05 - INFO - 💾 Local backup (run) requested
2026-05-29 14:31:05 - INFO - 🔄 Starting backup: sofem_backup_20260529_143105.sql
2026-05-29 14:31:11 - INFO - ✅ Backup completed: 245.32MB in 6.0s → C:\SOFEM_BACKUPS\sofem_backup_20260529_143105.sql
2026-05-29 14:31:11 - INFO - ✅ Local backup created: 245.32MB → C:\SOFEM_BACKUPS\sofem_backup_20260529_143105.sql
```

**Error Scenarios:**

Missing pg_dump:
```log
2026-05-29 14:32:00 - ERROR - pg_dump not found in PATH
2026-05-29 14:32:00 - ERROR - Backup failed: pg_dump introuvable
```

Backup timeout:
```log
2026-05-29 14:35:00 - ERROR - Backup timeout (5min exceeded)
```

Missing backup path:
```log
2026-05-29 14:36:00 - WARNING - Backup path not configured
```

---

## 🔑 Key Implementation Details

### Backend (`backup_utils.py`)
```python
# Added logging
import logging
logger = logging.getLogger(__name__)

def create_backup(output_path, database_url=None):
    start_time = datetime.now()
    logger.info(f"🔄 Starting backup: {target.name}")
    
    # ... backup creation ...
    
    file_size = target.stat().st_size
    duration = (datetime.now() - start_time).total_seconds()
    size_mb = file_size / (1024 * 1024)
    
    logger.info(f"✅ Backup completed: {size_mb:.2f}MB in {duration:.1f}s → {target}")
```

### Backend Routes (`admin_backup.py`)
```python
@router.get("/download")
def download_backup(db=Depends(get_db)):
    try:
        logger.info("📥 Download backup requested")
        create_backup(output_path)
        file_size = output_path.stat().st_size
        logger.info(f"📦 Backup ready for download: {file_size / (1024*1024):.2f}MB")
        return FileResponse(...)
    except Exception as e:
        logger.error(f"❌ Download backup error: {str(e)}")
        raise HTTPException(500, ...)
```

### Frontend (`settings.js`)
```javascript
async function downloadBackupNow() {
  showBackupProgress(true);
  setBackupStatus('Préparation de la sauvegarde...', '🔄');
  disableBackupButtons(true);
  
  // ... fetch and download ...
  
  setBackupStatus('✅ Téléchargement complété', '✅');
  await new Promise(r => setTimeout(r, 2000));
  showBackupProgress(false);
}
```

---

## 🔍 Monitoring & Debugging

### View Backend Logs
```bash
# Docker container logs
docker logs <container_id> | grep -E "🔄|✅|❌"

# Local development (FastAPI)
# Logs appear in console where server is running
```

### Test Progress Flow (Frontend)
```javascript
// Open browser DevTools Console
// Manually test the helpers:
showBackupProgress(true);
setBackupStatus('Test message', '🧪');
```

---

## ✨ Features

✅ **Real-time visual feedback** — Animated progress bar  
✅ **Status tracking** — 5 stages (Initialize → Process → Download → Complete/Error)  
✅ **Prevent double-clicks** — Buttons disabled during operation  
✅ **Auto-dismiss** — Progress hides after 2 seconds on success  
✅ **Error persistence** — Error messages stay 3 seconds for user to read  
✅ **Detailed logging** — Complete audit trail with timestamps & file sizes  
✅ **Emoji indicators** — Quick visual recognition in logs  
✅ **Duration tracking** — Shows how long backup took  

---

## 🚀 Next Steps

- Monitor production logs for usage patterns
- Consider adding file size limit warnings (> 1GB)
- Add progress streaming for very large databases (future enhancement)
- Create backup retention dashboard (show last 10 backups)
