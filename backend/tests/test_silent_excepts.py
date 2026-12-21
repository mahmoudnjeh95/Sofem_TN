"""No broad ``except Exception: pass`` around real work: an ignored error must leave a trace (safe.swallow()).

Allowed silent handlers: those guarding CLEANUP of a connection that may already be broken (rollback, close, ROLLBACK TO
SAVEPOINT, advisory unlock, unlink), and narrow ones (``except ValueError: pass`` as a parse fallback). Anything else
calls ``swallow()`` / ``swallow_audit()`` from ``safe`` so the log says what was ignored and where.
"""
import ast
import logging
import os
import re

import pytest

BACKEND = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CLEANUP = re.compile(r"\.rollback\(|\.close\(\)|ROLLBACK TO SAVEPOINT|RELEASE SAVEPOINT|pg_advisory_unlock|unlink\(")

# file -> reason it may stay silent on every request or call
KEPT_SILENT = {
    "request_context.py": "optional Sentry import and tag on every request: logging would write a line per request",
}


def _broad(t):
    if t is None:
        return True
    names = [ast.unparse(e) for e in t.elts] if isinstance(t, ast.Tuple) else [ast.unparse(t)]
    return any(n in ("Exception", "BaseException") for n in names)


def silent_handlers():
    found = []
    for root, _, files in os.walk(BACKEND):
        if any(x in root for x in ("tests", "__pycache__", "migrations", "venv")):
            continue
        for f in files:
            if not f.endswith(".py"):
                continue
            rel = os.path.relpath(os.path.join(root, f), BACKEND).replace(os.sep, "/")
            if rel in KEPT_SILENT:
                continue
            src = open(os.path.join(root, f), encoding="utf-8").read()
            for tr in (n for n in ast.walk(ast.parse(src)) if isinstance(n, ast.Try)):
                body = "\n".join(ast.get_source_segment(src, s) or "" for s in tr.body)
                for h in tr.handlers:
                    if len(h.body) == 1 and isinstance(h.body[0], ast.Pass) and _broad(h.type) and not CLEANUP.search(body):
                        found.append(f"{rel}:{h.lineno}")
    return found


def test_no_broad_handler_ignores_an_error_without_a_trace():
    assert silent_handlers() == [], (
        "`except Exception: pass` around real work hides bugs. Call safe.swallow() (or swallow_audit() for an audit-log "
        "write) instead of `pass`, or, if it only cleans up a connection, keep it to a rollback/close call.")


def test_swallow_logs_what_was_ignored_and_where(caplog):
    from safe import swallow, swallow_audit

    def somewhere():
        try:
            raise KeyError("boom")
        except Exception:
            swallow("reading the optional thing")

    def audit_somewhere():
        try:
            raise ValueError("bad summary")
        except Exception:
            swallow_audit()

    with caplog.at_level(logging.WARNING, logger="sofem-ignored"):
        somewhere()
        audit_somewhere()
    first, second = caplog.records[-2:]
    assert first.levelno == logging.WARNING and "somewhere" in first.getMessage() and "reading the optional thing" in first.getMessage()
    assert first.exc_info and first.exc_info[0] is KeyError                      # the traceback travels with it
    assert second.levelno == logging.ERROR and "AUDIT ENTRY LOST" in second.getMessage() and "audit_somewhere" in second.getMessage()


def test_a_place_that_keeps_failing_is_logged_once_a_minute_but_an_audit_loss_always(caplog, monkeypatch):
    import safe
    monkeypatch.setattr(safe, "_seen", {})

    def poll():
        try:
            raise OSError("table missing")
        except Exception:
            safe.swallow()

    def audit():
        try:
            raise OSError("insert failed")
        except Exception:
            safe.swallow_audit()

    with caplog.at_level(logging.WARNING, logger="sofem-ignored"):
        for _ in range(5):
            poll()
            audit()
        assert len([r for r in caplog.records if "poll" in r.getMessage()]) == 1          # 4 repeats swallowed silently
        assert len([r for r in caplog.records if "audit" in r.getMessage()]) == 5         # a lost audit entry is never hidden
        monkeypatch.setattr(safe, "REPEAT_AFTER", 0.0)                                    # the minute has passed
        poll()
        again = [r for r in caplog.records if "poll" in r.getMessage()][-1].getMessage()
        assert "+4 more" in again


def test_the_caller_carries_on_after_swallow():
    from safe import swallow
    done = []
    try:
        raise RuntimeError("x")
    except Exception:
        swallow()
    done.append("still running")
    assert done == ["still running"]
