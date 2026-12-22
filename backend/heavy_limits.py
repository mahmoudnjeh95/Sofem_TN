"""Per-user rate limits and time limits for the expensive endpoints.

Categories (see RULES): PDF / fiches, OCR, imports, analytics, CSV / XLSX exports.

* Rate limit: at most LIMITS[category] requests per user and per minute, counted in PostgreSQL
  (table api_rate_hits, one upsert per request) so every worker and instance shares the count.
  Over the limit: 429 ``RATE_LIMITED`` with ``Retry-After``. The limits are far above normal use
  (a person opens a few documents a minute); they stop scripts and runaway loops.
* Time limit: a response that has not started after TIMEOUTS[category] seconds becomes a 504
  ``REQUEST_TIMEOUT``. Python cannot kill the worker thread of a sync route, so for analytics the
  database also gets a ``statement_timeout`` (see database_postgres.get_db), which does stop the SQL.
* Requests without a valid token are not counted (the route rejects them before any heavy work).
* If the counter cannot be read or written the request goes through: a database hiccup never blocks users.
* ``HEAVY_LIMITS=off`` disables the whole thing.
"""
import asyncio
import logging
import os
import random
import re
from urllib.parse import parse_qs

from starlette.concurrency import run_in_threadpool

from idempotency import IdempotencyMiddleware, _with_conn, _json_response, _send_simple
from request_context import current_request_id, statement_timeout_var

logger = logging.getLogger(__name__)

# (category, path regex, methods)
RULES = [
    ("ocr",       re.compile(r"^/api/tresorerie/extract-scan$"), {"POST"}),
    ("import",    re.compile(r"^/api/import/[^/]+/(analyser|importer)$|^/api/tresorerie/comptes/[^/]+/releve-import$"), {"POST"}),
    ("analytics", re.compile(r"^/api/analytics(/|$)"), {"GET"}),
    ("pdf",       re.compile(r"/(pdf|pdf-stock|pdf-bulk|fiche|imprimer)$|\.(pdf|zip)$"), {"GET", "POST"}),
    ("export",    re.compile(r"\.csv$|/cnss/xlsx$|^/api/efacture/export$"), {"GET", "POST"}),
]
LIMITS = {"pdf": 60, "ocr": 10, "import": 10, "analytics": 180, "export": 30}       # requests / user / minute
TIMEOUTS = {"pdf": 90, "ocr": 120, "import": 180, "analytics": 40, "export": 90}    # seconds
STATEMENT_TIMEOUT_MS = {"analytics": 30_000}                                         # SQL cut-off (read-only GETs)
PRUNE_PROBABILITY = 0.02

LABELS = {"pdf": "documents PDF", "ocr": "lecture de scans", "import": "imports", "analytics": "tableaux de bord",
          "export": "exports"}


def classify(method: str, path: str):
    if not path.startswith("/api/"):
        return None
    for category, rx, methods in RULES:
        if method in methods and rx.search(path):
            return category
    return None


def hit(bucket: str):
    """Count this request; returns (count in the current minute, seconds until the minute ends)."""
    def run(cur):
        if random.random() < PRUNE_PROBABILITY:
            cur.execute("DELETE FROM api_rate_hits WHERE window_start < NOW() - INTERVAL '1 hour'")
        cur.execute(
            """INSERT INTO api_rate_hits (bucket, window_start, n) VALUES (%s, date_trunc('minute', NOW()), 1)
               ON CONFLICT (bucket, window_start) DO UPDATE SET n = api_rate_hits.n + 1
               RETURNING n, GREATEST(1, CEIL(60 - EXTRACT(EPOCH FROM (NOW() - window_start))))""",
            (bucket,))
        n, wait = cur.fetchone()
        return int(n), int(wait)
    return _with_conn(run)


class HeavyLimitsMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or os.environ.get("HEAVY_LIMITS", "on").lower() == "off":
            return await self.app(scope, receive, send)
        category = classify(scope.get("method", ""), scope.get("path", ""))
        if category is None:
            return await self.app(scope, receive, send)

        user_id = self._user_id(scope)
        if user_id is not None:
            try:
                n, wait = await run_in_threadpool(hit, f"{category}:{user_id}")
            except Exception as e:
                logger.warning("heavy limits: counter unavailable (%s); letting the request through", e)
            else:
                if n > LIMITS[category]:
                    logger.warning("rate limited: user %s, %s, %d/%d per minute [%s]", user_id, category, n,
                                   LIMITS[category], current_request_id())
                    msg = (f"Trop de demandes ({LABELS[category]}) : limite de {LIMITS[category]} par minute. "
                           f"Réessayez dans {wait} s.")
                    st, hd, body = _json_response(429, "RATE_LIMITED", msg, [(b"retry-after", str(wait).encode())])
                    return await _send_simple(send, st, hd, body)

        if category in STATEMENT_TIMEOUT_MS:
            statement_timeout_var.set(STATEMENT_TIMEOUT_MS[category])

        started = False

        async def tracking_send(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await asyncio.wait_for(self.app(scope, receive, tracking_send), timeout=TIMEOUTS[category])
        except asyncio.TimeoutError:
            logger.error("timeout: %s %s after %ss [%s]", scope.get("method"), scope.get("path"),
                         TIMEOUTS[category], current_request_id())
            if started:                       # headers already sent: nothing sensible left to say
                return
            st, hd, body = _json_response(
                504, "REQUEST_TIMEOUT",
                f"Traitement trop long (plus de {TIMEOUTS[category]} s). Réduisez la période ou le volume, ou réessayez.")
            await _send_simple(send, st, hd, body)

    @staticmethod
    def _user_id(scope):
        headers = {k: v for k, v in (scope.get("headers") or [])}
        uid = IdempotencyMiddleware._user_id(headers.get(b"authorization"))
        if uid is None and os.environ.get("ALLOW_QUERY_TOKEN", "1") == "1":     # legacy ?token= document links
            tok = parse_qs(scope.get("query_string", b"").decode("latin-1")).get("token")
            if tok:
                uid = IdempotencyMiddleware._user_id(b"Bearer " + tok[0].encode("latin-1"))
        return uid
