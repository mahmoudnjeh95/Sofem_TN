"""Shared input validation for money / quantity fields and request bodies.

Why: many routes take ``data: dict`` and call ``float(...)`` directly. That
accepted "abc" (silently 0), negative amounts, and NaN/Infinity, which were
committed and then broke every list that serialised the row. Use ``num()`` for
any amount or quantity read from a dict body.
"""
from __future__ import annotations

import json
import math
import re

from fastapi import HTTPException

# Largest absolute value accepted for an amount / quantity (NUMERIC(15,3) range).
MAX_ABS = 1e11

_SPACES = re.compile(r"[\s  ]")


def num(value, field: str, *, default=None, min_value: float | None = None,
        gt: float | None = None, max_value: float = MAX_ABS, required: bool = False) -> float | None:
    """Parse a number from user input or raise HTTP 400 with a readable message.

    Accepts ints, floats and strings using a comma or a dot as the decimal
    separator ("1 250,500"). Rejects text, NaN/Infinity and out-of-range values.
    Empty / None returns ``default`` (or 400 when ``required``).
    """
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise HTTPException(400, f"{field} : valeur requise")
        return default
    if isinstance(value, bool):
        raise HTTPException(400, f"{field} : nombre attendu")
    if isinstance(value, str):
        s = _SPACES.sub("", value).replace(",", ".")
        try:
            out = float(s)
        except ValueError:
            raise HTTPException(400, f"{field} : « {value[:40]} » n'est pas un nombre")
    else:
        try:
            out = float(value)
        except (TypeError, ValueError):
            raise HTTPException(400, f"{field} : nombre attendu")
    if not math.isfinite(out):
        raise HTTPException(400, f"{field} : nombre invalide")
    if abs(out) > max_value:
        raise HTTPException(400, f"{field} : valeur trop grande")
    if min_value is not None and out < min_value:
        raise HTTPException(400, f"{field} : doit être supérieur ou égal à {min_value:g}")
    if gt is not None and out <= gt:
        raise HTTPException(400, f"{field} : doit être supérieur à {gt:g}")
    return out


def _reject_constant(name):
    raise ValueError(name)


def has_non_finite_json(body: bytes) -> bool:
    """True when a JSON body contains the NaN / Infinity / -Infinity literals
    (Python's json accepts them; PostgreSQL NUMERIC stores them; JSON output then fails)."""
    try:
        json.loads(body, parse_constant=_reject_constant)
    except ValueError as e:
        return str(e) in ("NaN", "Infinity", "-Infinity")
    except Exception:
        return False
    return False


class RejectNonFiniteJSON:
    """Pure ASGI middleware: 400 for JSON request bodies holding NaN/Infinity literals."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope.get("method") not in ("POST", "PUT", "PATCH"):
            return await self.app(scope, receive, send)
        headers = dict(scope.get("headers") or [])
        if b"application/json" not in headers.get(b"content-type", b""):
            return await self.app(scope, receive, send)

        chunks, more = [], True
        while more:
            msg = await receive()
            if msg["type"] != "http.request":
                break
            chunks.append(msg.get("body", b""))
            more = msg.get("more_body", False)
        body = b"".join(chunks)

        if body and (b"NaN" in body or b"Infinity" in body) and has_non_finite_json(body):
            payload = json.dumps({"ok": False, "error": "Nombre invalide (NaN/Infinity)",
                                  "detail": "Nombre invalide (NaN/Infinity)", "code": "HTTP_400"}).encode()
            await send({"type": "http.response.start", "status": 400,
                        "headers": [(b"content-type", b"application/json"),
                                    (b"content-length", str(len(payload)).encode())]})
            await send({"type": "http.response.body", "body": payload})
            return

        sent = False

        async def replay():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        return await self.app(scope, replay, send)
