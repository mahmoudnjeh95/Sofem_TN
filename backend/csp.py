"""Content-Security-Policy of the React app (/app) and the endpoint browsers report violations to.

The policy is STRICT and was measured in a real browser (frontend-v2/scripts/csp-probe.mjs: every page, dialog and
drawer, zero violations): scripts, styles, fonts, images, workers and connections come from this origin only.
No 'unsafe-inline', no 'unsafe-eval', no third-party host; the only inline style allowed is the one carrying the
per-response nonce (the dialog library's scroll lock). The fonts and the colour tokens are built into the bundle
(frontend-v2/src/fonts.ts, vite.config.ts); do not add a CDN, an inline <style> or an inline script to the app.

Violations are reported to POST /api/csp-report (public by necessity: the browser sends it without a session). The
endpoint is deliberately dumb: body capped, always 204, and it only LOGS, throttled, so it cannot be used to flood anything.
"""
import json
import logging
import re
import threading
import time

from fastapi import FastAPI, Request, Response

REPORT_PATH = "/api/csp-report"
REPORTING_ENDPOINTS = f'csp="{REPORT_PATH}"'

NONCE_PLACEHOLDER = "__CSP_NONCE__"      # in frontend-v2/index.html; spa.py replaces it with a fresh value on every response


def app_csp(nonce: str = None) -> str:
    """The policy. ``nonce``: the value stamped into THIS response's index.html. It lets the UI library tag the one
    <style> it injects when a modal opens (scroll lock); any other inline style, including an injected one, is refused."""
    return _POLICY.replace("style-src 'self';", f"style-src 'self' 'nonce-{nonce}';" if nonce else "style-src 'self';", 1)


_POLICY = (
    "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; "
    "img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; "
    # Installable app: its service worker (/app/sw.js) and manifest; also the PDF viewer's worker.
    "worker-src 'self'; manifest-src 'self'; base-uri 'self'; form-action 'self'; "
    f"report-uri {REPORT_PATH}; report-to csp"
)
APP_CSP = app_csp()                          # without a nonce (assets, API): style-src 'self'

logger = logging.getLogger("sofem-csp")

MAX_BODY = 8 * 1024
REPEAT_AFTER = 600.0          # seconds: the same violation is logged at most once per this time
MAX_KEYS = 500                # distinct violations remembered; beyond that new ones are dropped, not stored
_seen: dict = {}
_lock = threading.Lock()
_CLEAN = re.compile(r"[^\x20-\x7e]")


def _clip(value, n=200) -> str:
    return _CLEAN.sub("?", str(value if value is not None else ""))[:n]


def _origin(uri: str) -> str:
    """Keep only what identifies the kind of violation, not the path (which may carry data)."""
    m = re.match(r"^([a-z][a-z0-9+.-]*:(?://[^/?#]*)?)", uri or "", re.I)
    return m.group(1) if m else uri


def parse_reports(raw: bytes) -> list:
    """The two wire formats: report-uri ({"csp-report": {...}}) and report-to ([{"type": "csp-violation", "body": {...}}])."""
    try:
        doc = json.loads(raw.decode("utf-8", "replace"))
    except ValueError:
        return []
    items = doc if isinstance(doc, list) else [doc]
    out = []
    for it in items:
        if not isinstance(it, dict):
            continue
        body = it.get("csp-report") if "csp-report" in it else it.get("body")
        if not isinstance(body, dict):
            continue
        out.append({
            "directive": _clip(body.get("effective-directive") or body.get("effectiveDirective") or body.get("violated-directive") or body.get("violatedDirective"), 60),
            "blocked": _clip(_origin(str(body.get("blocked-uri") or body.get("blockedURL") or "")), 120),
            "page": _clip((body.get("document-uri") or body.get("documentURL") or "").split("?")[0].split("#")[0], 160),
            "source": _clip((body.get("source-file") or body.get("sourceFile") or "").split("/")[-1], 80),
        })
    return out


def log_report(rep: dict, now=None) -> bool:
    """Log one violation unless the same one was logged recently. True if a line was written."""
    now = time.monotonic() if now is None else now
    key = (rep["directive"], rep["blocked"])
    with _lock:
        last = _seen.get(key)
        if last is not None and now - last[0] < REPEAT_AFTER:
            last[1] += 1
            return False
        if last is None and len(_seen) >= MAX_KEYS:
            return False
        skipped = last[1] if last else 0
        _seen[key] = [now, 0]
    logger.warning("CSP violation: %s blocked %s on %s%s%s", rep["directive"] or "?", rep["blocked"] or "?", rep["page"] or "?",
                   f" (from {rep['source']})" if rep["source"] else "", f" [+{skipped} more]" if skipped else "")
    return True


def register_report_route(app: FastAPI) -> None:
    @app.post(REPORT_PATH, include_in_schema=False, status_code=204)
    async def csp_report(request: Request):
        raw = b""
        async for chunk in request.stream():
            raw += chunk
            if len(raw) > MAX_BODY:
                return Response(status_code=204)                 # too big to be a real report: ignore it
        for rep in parse_reports(raw)[:5]:
            log_report(rep)
        return Response(status_code=204)
