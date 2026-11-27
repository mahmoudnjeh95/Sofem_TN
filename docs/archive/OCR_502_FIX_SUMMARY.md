# OCR 502 Bad Gateway Error - Fix Summary

## Problem Diagnosed
```
POST https://sofem-tn.onrender.com/api/tresorerie/extract-scan 502 (Bad Gateway)
OCR extraction error: Error: Erreur OCR
Progress: 67.8% Complete
```

### Root Causes:
1. **No timeout configuration** - Uvicorn defaulting to 60s, OCR processing exceeds this
2. **Resource constraints on Render free tier** - Not enough CPU/memory for EasyOCR
3. **Missing error recovery** - Server crashes without proper error handling
4. **No execution time monitoring** - Can't diagnose why requests are timing out

---

## Solutions Implemented ✅

### 1. **Updated render.yaml** - Increased Uvicorn Timeout
```yaml
# BEFORE:
startCommand: cd backend && uvicorn main:app --host 0.0.0.0 --port $PORT

# AFTER:
startCommand: cd backend && \
  uvicorn main:app --host 0.0.0.0 --port $PORT --timeout-keep-alive 120 --timeout-notify 120
```
**Effect:** Allows 120 seconds for OCR processing before killing the connection

---

### 2. **Added TimeoutMiddleware** in backend/main.py
```python
# Monitors OCR requests and prevents 502 errors
- Extends timeout to 120 seconds for /extract-scan endpoint
- Returns JSON 504 errors instead of 502 crashes
- Graceful timeout handling
```

**HTTP Status Code Changes:**
- `502 Bad Gateway` (server crash) → **`504 Gateway Timeout`** (informative error)
- User gets actionable message: "Traitement trop long. Essayez un fichier plus petit"

---

### 3. **Enhanced OCR Error Detection** in backend/routes/tresorerie.py

#### In `get_ocr_reader()`:
- Added timing measurements for OCR initialization
- Better error logging with dual fallback (en+fr → en only)
- Logs exactly how long initialization takes

#### In `extract_ocr_text()`:
- **Execution timing** at each stage:
  - Image parsing (milliseconds)
  - Image resizing (if needed)
  - EasyOCR processing (30-120 seconds)
  - Total processing time
- **Specific error handling**:
  - Timeout errors → `504` with suggestion to use smaller file
  - Memory errors → `503` service unavailable
  - Generic errors → `500` with truncated error message

#### In `extract_document_scan()`:
- Request-level timing tracking
- Better logging with emoji indicators for clarity
- Tracks total request time end-to-end

**Error Response Examples:**
```
Timeout → 504: "Traitement OCR trop long. Veuillez réessayer avec un fichier plus petit (max 5MB)."
Memory → 503: "Service OCR temporairement indisponible. Veuillez réessayer plus tard."
Other → 500: "Erreur lors du traitement du document. Veuillez réessayer plus tard."
```

---

### 4. **Improved Frontend Error UX** in frontend/admin/js/tresorerie.js
```javascript
// Different messages based on HTTP status code:
504 → ⏱️  "Traitement trop long. Essayez un fichier plus petit (<5MB)"
503 → 🔧  "Service OCR temporairement indisponible. Réessayez dans quelques minutes"
502 → ⚠️  "Serveur surchargé. Veuillez réessayer plus tard"
413 → 📦  "Fichier trop volumineux (max 10MB)"
400 → 📄  "Format de fichier non supporté (PNG, JPG, PDF)"

// Error display now shows for 5 seconds instead of 3 for readability
```

---

## Server Logs - What to Look For 📊

After deployment, check logs for:

### Success Messages (✅):
```
[INFO] 📄 Starting OCR extraction for file scan.jpg (2450123 bytes)
[INFO] Image parsed in 0.23s. Dimensions: 3000x2000
[INFO] Image resized in 0.18s to 2000x1333
[INFO] Starting EasyOCR text extraction...
[INFO] ✅ EasyOCR completed in 45.32s. Text lines: 127
[INFO] ✅ OCR extraction complete in 45.73s. Text length: 8542 chars
[INFO] ✅ Document scan completed in 46.21s with confidence 85%
```

### Timeout Messages (⚠️):
```
[ERROR] ❌ Request timeout for /api/tresorerie/extract-scan
```
*Usually means file is too large or server resources exhausted*

### Initialization (Once per server startup):
```
[INFO] Initializing EasyOCR reader (first time - may take 30-60 seconds)
[INFO] ✅ OCR reader initialized in 52.34s
```

---

## Performance Recommendations 🚀

### For Free Tier (Current):
- Keep file size limit at **10MB max**
- Recommend users upload **<5MB files**
- Images should be **max 2000px** on largest dimension
- Consider displaying warning in UI about processing time

### For Production/Paid Tier:
1. **Upgrade Render Plan** (doesn't affect code, just resource allocation)
2. **Consider GPU Support** - Add `gpu=True` to EasyOCR reader:
   ```python
   # Current: _ocr_reader = easyocr.Reader(['en', 'fr'], gpu=False)
   # Production: _ocr_reader = easyocr.Reader(['en', 'fr'], gpu=True)  # 3-5x faster
   ```
3. **Alternative Solutions**:
   - Use cloud OCR services (Google Vision API, Azure Computer Vision)
   - Implement background job queue (Celery + Redis)
   - Cache OCR reader across requests (already implemented with `_ocr_reader` global)

---

## Testing Checklist ✓

```
□ Deploy changes to Render
□ Test with small file (1-2MB) → should work in <60 seconds
□ Test with medium file (5-10MB) → should take 60-120 seconds
□ Test with oversized file (>10MB) → should return 413
□ Test with wrong format → should return 400
□ Check server logs for timing information
□ Verify no more 502 errors appear
□ Monitor error rates in Render dashboard
```

---

## Files Modified

| File | Changes |
|------|---------|
| `render.yaml` | Added timeout parameters to uvicorn command |
| `backend/main.py` | Added TimeoutMiddleware for graceful error handling |
| `backend/routes/tresorerie.py` | Enhanced logging, timing, and error detection |
| `frontend/admin/js/tresorerie.js` | Better error messages based on HTTP status codes |

---

## Deployment Instructions 🚀

1. **Push changes to main branch**
   ```bash
   git add render.yaml backend/main.py backend/routes/tresorerie.py frontend/admin/js/tresorerie.js
   git commit -m "Fix OCR 502 Bad Gateway: Add timeout middleware and improved error handling"
   git push origin main
   ```

2. **Render will auto-deploy** (check build logs for success)

3. **Monitor Render Logs**
   - Dashboard: https://dashboard.render.com
   - Watch for new OCR extraction attempts
   - Verify ✅ messages in logs

4. **Clear browser cache** and test again with tresorerie upload

---

## Additional Notes

- **First OCR startup** will initialize EasyOCR reader (30-60 seconds) - this only happens once per server restart
- **Lazy loading** means OCR reader is created on first use, not at startup
- **Language support** defaults to English+French, with automatic fallback to English only if needed
- **Raw text included** in response for debugging: `extracted.raw_text` contains full OCR output

---

**Last Updated:** May 12, 2026
**Status:** Ready for deployment ✅
