"""Request IDs and structured logs.

Every HTTP request gets an id (the client's ``X-Request-ID`` when it is a sane value, else a fresh one):

* returned in the ``X-Request-ID`` response header (also on 500s, see main.generic_exception_handler);
* put on every log record as ``request_id`` (text format ``[abc123]``, or JSON with ``LOG_FORMAT=json``);
* tagged on Sentry events, so an error report and the log lines of that request can be matched.

The id lives in a ContextVar. Sync routes run in the threadpool, which copies the context, so their
log lines carry it too. It is deliberately never reset: each request runs in its own task, and
Starlette's catch-all 500 handler runs after this middleware has returned and still needs the id.
"""
import contextvars
import json
import logging
import os
import re
import uuid

request_id_var: contextvars.ContextVar = contextvars.ContextVar("request_id", default="-")

_ID_RE = re.compile(r"^[A-Za-z0-9_.:\-]{8,64}$")


# SQL cut-off (milliseconds) for the current request, set by heavy_limits and applied by database_postgres.get_db.
statement_timeout_var: contextvars.ContextVar = contextvars.ContextVar("statement_timeout_ms", default=0)


def current_request_id() -> str:
    return request_id_var.get()


def new_request_id() -> str:
    return uuid.uuid4().hex[:16]


class RequestIdMiddleware:
    """Pure ASGI. Added LAST so it is the outermost user middleware (it sees every response)."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        incoming = None
        for k, v in scope.get("headers") or []:
            if k == b"x-request-id":
                incoming = v.decode("latin-1").strip()
                break
        rid = incoming if incoming and _ID_RE.match(incoming) else new_request_id()
        request_id_var.set(rid)
        try:
            import sentry_sdk
            sentry_sdk.set_tag("request_id", rid)
        except Exception:
            pass

        async def send_with_id(message):
            if message["type"] == "http.response.start":
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() != b"x-request-id"]
                headers.append((b"x-request-id", rid.encode()))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_with_id)


# ── logging ──────────────────────────────────────────────────────────────────────────────────

_factory_installed = False


def _install_record_factory():
    """Stamp ``request_id`` on every LogRecord, whatever handler or formatter ends up using it."""
    global _factory_installed
    if _factory_installed:
        return
    previous = logging.getLogRecordFactory()

    def factory(*args, **kwargs):
        record = previous(*args, **kwargs)
        record.request_id = request_id_var.get()
        return record

    logging.setLogRecordFactory(factory)
    _factory_installed = True


class JsonFormatter(logging.Formatter):
    """One JSON object per line: easy to search in Render / any log service."""

    def format(self, record: logging.LogRecord) -> str:
        doc = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "logger": record.name,
            "request_id": getattr(record, "request_id", "-"),
            "msg": record.getMessage(),
        }
        if record.exc_info:
            doc["exc"] = self.formatException(record.exc_info)
        return json.dumps(doc, ensure_ascii=False)


TEXT_FORMAT = "%(asctime)s %(levelname)s [%(request_id)s] %(name)s: %(message)s"


def setup_logging(level=logging.INFO):
    """Replaces ``logging.basicConfig``: same default handler, plus the request id in every line.
    ``LOG_FORMAT=json`` switches to JSON lines (default stays readable text)."""
    _install_record_factory()
    logging.basicConfig(level=level)
    formatter = (JsonFormatter() if os.environ.get("LOG_FORMAT", "").lower() == "json"
                 else logging.Formatter(TEXT_FORMAT))
    for handler in logging.getLogger().handlers:
        if type(handler) is logging.StreamHandler:        # leave pytest / third-party handlers alone
            handler.setFormatter(formatter)
