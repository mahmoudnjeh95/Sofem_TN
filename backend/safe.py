"""Errors that are ignored ON PURPOSE must still leave a trace.

``except Exception: pass`` around real work (an audit-log write, a derived alert query, a fallback read) hides bugs:
the feature quietly stops working and nobody knows. Inside such an ``except`` block call ``swallow()`` instead of
``pass``: the caller carries on exactly as before, and the ignored error is logged with its traceback and the place
it happened (Sentry's logging integration reports the ERROR ones).

    try:
        log_activity(db, ...)
    except Exception:
        swallow_audit()          # the entry is lost, but the log says so
"""
import logging
import sys
import threading
import time

_log = logging.getLogger("sofem-ignored")

# A place that keeps failing (a derived query polled every minute by every user) must not flood the log:
# each distinct place is logged at most once per REPEAT_AFTER seconds, with the number of repeats it swallowed.
REPEAT_AFTER = 60.0
_seen: dict = {}              # where -> [last logged (monotonic), repeats skipped since]
_seen_lock = threading.Lock()


def _emit(level: int, what: str, audit: bool) -> None:
    f = sys._getframe(2)                                   # the caller of swallow() / swallow_audit()
    where = f"{f.f_globals.get('__name__', '?')}.{f.f_code.co_name}:{f.f_lineno}"
    head = "AUDIT ENTRY LOST" if audit else "ignored error"
    now = time.monotonic()
    with _seen_lock:
        last = _seen.get(where)
        if last is not None and not audit and now - last[0] < REPEAT_AFTER:
            last[1] += 1                                   # same place, just logged: count it, say nothing
            return
        skipped = last[1] if last else 0
        _seen[where] = [now, 0]
    again = f" [+{skipped} more since the last line]" if skipped else ""
    _log.log(level, "%s in %s%s%s", head, where, f" ({what})" if what else "", again, exc_info=True)


def swallow(what: str = "") -> None:
    """Call inside an ``except`` block whose error is deliberately ignored: logs it (WARNING) with its traceback."""
    _emit(logging.WARNING, what, audit=False)


def swallow_audit(what: str = "") -> None:
    """Same, for a failed audit-trail write: logged as an ERROR, because traceability is a feature (ISO 9001)."""
    _emit(logging.ERROR, what, audit=True)
