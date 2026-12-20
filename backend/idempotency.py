"""Idempotency-Key support for POST /api/*.

A client that sends ``Idempotency-Key: <opaque 8-128 chars>`` on a POST gets at-most-once execution:

* first request with a key: runs normally; a 2xx JSON response is stored under (user, key);
* same key again with the same request (double click, retry after a lost response): the stored
  response is replayed with ``Idempotent-Replay: true`` and the route does NOT run again;
* same key while the first request is still running: waits for it (up to WAIT_SECONDS), then replays;
* same key with a different method, path, query or body: 422 ``IDEMPOTENCY_KEY_REUSED``;
* first request failed (non-2xx, exception, non-JSON or oversized response): the key is released so
  a retry runs again.

Without the header nothing changes. The key is scoped to the authenticated user (the JWT ``sub``),
so one user can never read or block another user's keys. ``/api/auth/*`` is never covered.
Pure ASGI (like validation.RejectNonFiniteJSON), so request/response bodies are not re-streamed.
"""
import asyncio
import hashlib
import json
import logging
import random
import re

import psycopg2.extras
from starlette.concurrency import run_in_threadpool

logger = logging.getLogger(__name__)

KEY_RE = re.compile(r"^[A-Za-z0-9_.:\-]{8,128}$")
MAX_BODY = 1_000_000          # request and stored response size limits (bytes)
PENDING_TTL = 120             # a pending row older than this (s) is considered abandoned and taken over
WAIT_SECONDS = 15             # how long a duplicate waits for the first request to finish
POLL_SECONDS = 0.1
RETENTION_HOURS = 48
PRUNE_PROBABILITY = 0.02


# ── storage (blocking psycopg2, always run in the threadpool) ───────────────────────────────

def _with_conn(fn):
    import database_postgres as dbp
    if dbp.connection_pool is None:
        dbp.init_postgres()
    conn = dbp.getconn_waiting(timeout=5)
    try:
        cur = conn.cursor(cursor_factory=psycopg2.extras.DictCursor)
        try:
            result = fn(cur)
            conn.commit()
            return result
        finally:
            cur.close()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        dbp.release(conn)


def claim(user_id, key, method, path, req_hash):
    """('owner',) | ('replay', row) | ('wait',) | ('mismatch',)"""
    def run(cur):
        if random.random() < PRUNE_PROBABILITY:
            cur.execute("DELETE FROM idempotency_keys WHERE created_at < NOW() - make_interval(hours => %s)",
                        (RETENTION_HOURS,))
        cur.execute(
            """INSERT INTO idempotency_keys (user_id, idem_key, method, path, request_hash)
               VALUES (%s, %s, %s, %s, %s) ON CONFLICT (user_id, idem_key) DO NOTHING RETURNING 1""",
            (user_id, key, method, path, req_hash))
        if cur.fetchone():
            return ("owner",)
        cur.execute(
            """SELECT state, request_hash, response_status, response_type, response_body,
                      created_at < NOW() - make_interval(secs => %s) AS stale
               FROM idempotency_keys WHERE user_id = %s AND idem_key = %s FOR UPDATE""",
            (PENDING_TTL, user_id, key))
        row = cur.fetchone()
        if row is None:                       # pruned between the two statements: try once more as owner
            return ("retry",)
        if row["request_hash"] != req_hash:
            return ("mismatch",)
        if row["state"] == "done":
            return ("replay", dict(row))
        if row["stale"]:                      # the first request died without finishing: take over
            cur.execute("UPDATE idempotency_keys SET created_at = NOW() WHERE user_id = %s AND idem_key = %s",
                        (user_id, key))
            return ("owner",)
        return ("wait",)
    return _with_conn(run)


def finish(user_id, key, status, ctype, body):
    def run(cur):
        cur.execute(
            """UPDATE idempotency_keys SET state = 'done', response_status = %s, response_type = %s,
                      response_body = %s WHERE user_id = %s AND idem_key = %s""",
            (status, ctype, psycopg2.Binary(body), user_id, key))
    _with_conn(run)


def release_key(user_id, key):
    def run(cur):
        cur.execute("DELETE FROM idempotency_keys WHERE user_id = %s AND idem_key = %s AND state = 'pending'",
                    (user_id, key))
    try:
        _with_conn(run)
    except Exception as e:                    # a stuck 'pending' row expires by itself after PENDING_TTL
        logger.warning("idempotency: could not release key: %s", e)


# ── middleware ──────────────────────────────────────────────────────────────────────────────

def _json_response(status, code, message, extra_headers=()):
    payload = json.dumps({"ok": False, "error": message, "detail": message, "code": code}).encode()
    headers = [(b"content-type", b"application/json"), (b"content-length", str(len(payload)).encode())]
    headers.extend(extra_headers)
    return status, headers, payload


async def _send_simple(send, status, headers, payload):
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": payload})


class IdempotencyMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope.get("method") != "POST":
            return await self.app(scope, receive, send)
        path = scope.get("path", "")
        if not path.startswith("/api/") or path.startswith("/api/auth/"):
            return await self.app(scope, receive, send)
        headers = {k: v for k, v in (scope.get("headers") or [])}
        raw_key = headers.get(b"idempotency-key")
        if raw_key is None:
            return await self.app(scope, receive, send)

        key = raw_key.decode("latin-1").strip()
        if not KEY_RE.match(key):
            st, hd, body = _json_response(400, "IDEMPOTENCY_KEY_INVALID",
                                          "Idempotency-Key invalide (8 à 128 caractères : lettres, chiffres, _ - . :)")
            return await _send_simple(send, st, hd, body)

        user_id = self._user_id(headers.get(b"authorization"))
        if user_id is None:                   # not authenticated: the route answers 401/403 as usual
            return await self.app(scope, receive, send)

        chunks, more = [], True
        while more:
            msg = await receive()
            if msg["type"] != "http.request":
                break
            chunks.append(msg.get("body", b""))
            more = msg.get("more_body", False)
        body = b"".join(chunks)

        sent = False

        async def replay_receive():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        if len(body) > MAX_BODY:              # big uploads are not covered: run normally
            return await self.app(scope, replay_receive, send)

        req_hash = hashlib.sha256(
            b"\0".join([b"POST", path.encode(), scope.get("query_string", b""), body])).hexdigest()

        try:
            outcome = await self._acquire(user_id, key, path, req_hash)
        except Exception as e:                # storage trouble must never block a business action
            logger.warning("idempotency: storage unavailable (%s); running without it", e)
            return await self.app(scope, replay_receive, send)

        if outcome[0] == "mismatch":
            st, hd, pl = _json_response(422, "IDEMPOTENCY_KEY_REUSED",
                                        "Cette Idempotency-Key a déjà servi pour une requête différente")
            return await _send_simple(send, st, hd, pl)
        if outcome[0] == "busy":
            st, hd, pl = _json_response(409, "IDEMPOTENCY_IN_PROGRESS",
                                        "Une requête identique est déjà en cours : réessayez dans un instant",
                                        [(b"retry-after", b"1")])
            return await _send_simple(send, st, hd, pl)
        if outcome[0] == "replay":
            row = outcome[1]
            hd = [(b"content-type", (row["response_type"] or "application/json").encode()),
                  (b"content-length", str(len(row["response_body"])).encode()),
                  (b"idempotent-replay", b"true")]
            return await _send_simple(send, row["response_status"], hd, bytes(row["response_body"]))

        await self._run_owned(scope, replay_receive, send, user_id, key)

    @staticmethod
    def _user_id(authorization):
        if not authorization:
            return None
        parts = authorization.decode("latin-1").split(None, 1)
        if len(parts) != 2 or parts[0].lower() != "bearer":
            return None
        try:
            from auth import decode_token
            uid = decode_token(parts[1].strip()).get("id")
        except Exception:                     # invalid / expired token: let the route reject it
            return None
        return uid if isinstance(uid, int) else None

    @staticmethod
    async def _acquire(user_id, key, path, req_hash):
        deadline = asyncio.get_running_loop().time() + WAIT_SECONDS
        retried = False
        while True:
            res = await run_in_threadpool(claim, user_id, key, "POST", path, req_hash)
            if res[0] == "retry" and not retried:
                retried = True
                continue
            if res[0] != "wait":
                return res if res[0] != "retry" else ("owner",)
            if asyncio.get_running_loop().time() >= deadline:
                return ("busy",)
            await asyncio.sleep(POLL_SECONDS)

    async def _run_owned(self, scope, receive, send, user_id, key):
        """Run the route, forwarding the response untouched while capturing it for storage."""
        start = None
        parts = []
        size = 0
        overflow = False
        done = False

        async def capture_send(message):
            nonlocal start, size, overflow, done
            if message["type"] == "http.response.start":
                start = message
            elif message["type"] == "http.response.body":
                chunk = message.get("body", b"")
                size += len(chunk)
                if size > MAX_BODY:
                    overflow = True
                elif not overflow:
                    parts.append(chunk)
                if not message.get("more_body", False):
                    done = True
            await send(message)

        try:
            await self.app(scope, receive, capture_send)
        except BaseException:
            await run_in_threadpool(release_key, user_id, key)
            raise

        ctype = b""
        if start is not None:
            for k, v in start.get("headers", []):
                if k.lower() == b"content-type":
                    ctype = v
        storable = (start is not None and done and not overflow and 200 <= start["status"] < 300
                    and b"json" in ctype.lower())
        if not storable:
            await run_in_threadpool(release_key, user_id, key)
            return
        try:
            await run_in_threadpool(finish, user_id, key, start["status"], ctype.decode("latin-1"), b"".join(parts))
        except Exception as e:
            logger.warning("idempotency: could not store response: %s", e)
            await run_in_threadpool(release_key, user_id, key)
