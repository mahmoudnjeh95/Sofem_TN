"""Cookie sessions: the JWT in an httpOnly cookie, so a script injected into the page cannot read it.

Opt-in per client. A sign-in sent with the header ``X-Session-Mode: cookie`` (frontend-v2) gets the session as two cookies and
its JSON body carries NO ``token``; every other client (legacy admin, scripts, tests) keeps the bearer token it always had.

* ``sofem_session``  httpOnly, SameSite=Strict, ``Secure`` over https: the JWT itself.
* ``sofem_csrf``     readable by the page: HMAC of the JWT. Every state-changing request authenticated by the cookie must echo
                     it in ``X-CSRF-Token`` (double submit, stateless). SameSite=Strict already stops cross-site sends; this is the second lock.

The middleware turns the cookie back into an ``Authorization: Bearer`` header before anything else reads the request, so every
dependency, the idempotency and rate-limit middleware and the access policy work unchanged. A request that carries its own
``Authorization`` header is never touched (and needs no CSRF token: a browser never adds that header by itself).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
from http.cookies import SimpleCookie

SESSION_COOKIE = "sofem_session"
CSRF_COOKIE = "sofem_csrf"
MODE_HEADER = "x-session-mode"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def wants_cookie(request) -> bool:
    return request is not None and request.headers.get(MODE_HEADER, "").lower() == "cookie"


def csrf_for(token: str) -> str:
    key = hashlib.sha256(b"sofem-csrf-v1|" + os.environ.get("SECRET_KEY", "").encode()).digest()
    return hmac.new(key, token.encode(), hashlib.sha256).hexdigest()[:32]


def _secure(scope) -> bool:
    if os.environ.get("API_ENV", "").lower() == "production":
        return True
    headers = dict(scope.get("headers") or [])
    return scope.get("scheme") == "https" or headers.get(b"x-forwarded-proto", b"").split(b",")[0].strip() == b"https"


def _cookie(name: str, value: str, *, http_only: bool, secure: bool, max_age: int) -> bytes:
    parts = [f"{name}={value}", "Path=/", f"Max-Age={max_age}", "SameSite=Strict"]
    if http_only:
        parts.append("HttpOnly")
    if secure:
        parts.append("Secure")
    return "; ".join(parts).encode("latin-1")


def stage(request, token: str | None) -> None:
    """Called by a route: ``token`` set → issue the cookies, ``None`` → clear them. Sent by the middleware with the response."""
    request.scope.setdefault("state", {})["session_cookie"] = token


def renew(request, token: str) -> dict:
    """Replace the caller's own session (their password just changed). A cookie session gets the new cookies and an empty
    dict; a client that holds its token itself gets it back to store: ``{"token": ...}``."""
    current = _parse_cookies(request.headers.get("cookie", "").encode("latin-1")).get(SESSION_COOKIE) if request is not None else None
    if current and request.headers.get("authorization") == f"Bearer {current}":
        stage(request, token)
        return {}
    return {"token": token}


def _parse_cookies(raw: bytes | None) -> dict[str, str]:
    if not raw:
        return {}
    c = SimpleCookie()
    try:
        c.load(raw.decode("latin-1"))
    except Exception:
        return {}
    return {k: m.value for k, m in c.items()}


class SessionCookieMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        scope.setdefault("state", {})
        headers = list(scope.get("headers") or [])
        names = {k for k, _ in headers}
        path = scope.get("path", "")
        if path.startswith("/api/") and b"authorization" not in names:
            cookies = _parse_cookies(dict(headers).get(b"cookie"))
            token = cookies.get(SESSION_COOKIE)
            if token:
                if scope["method"] not in SAFE_METHODS and path != "/api/auth/logout":   # signing out needs no proof: it can only end a session
                    sent = dict(headers).get(b"x-csrf-token", b"").decode("latin-1")
                    if not sent or not hmac.compare_digest(sent, csrf_for(token)):
                        return await self._csrf_refused(scope, receive, send)
                headers.append((b"authorization", f"Bearer {token}".encode("latin-1")))
                scope["headers"] = headers

        async def send_with_cookies(message):
            if message["type"] == "http.response.start" and "session_cookie" in scope.get("state", {}):
                tok = scope["state"]["session_cookie"]
                secure = _secure(scope)
                from auth import TOKEN_EXPIRE_HOURS
                age = TOKEN_EXPIRE_HOURS * 3600
                out = list(message.get("headers", []))
                if tok:
                    out.append((b"set-cookie", _cookie(SESSION_COOKIE, tok, http_only=True, secure=secure, max_age=age)))
                    out.append((b"set-cookie", _cookie(CSRF_COOKIE, csrf_for(tok), http_only=False, secure=secure, max_age=age)))
                else:
                    out.append((b"set-cookie", _cookie(SESSION_COOKIE, "", http_only=True, secure=secure, max_age=0)))
                    out.append((b"set-cookie", _cookie(CSRF_COOKIE, "", http_only=False, secure=secure, max_age=0)))
                out.append((b"cache-control", b"no-store")) if not any(k == b"cache-control" for k, _ in out) else None
                message = {**message, "headers": out}
            await send(message)

        await self.app(scope, receive, send_with_cookies)

    @staticmethod
    async def _csrf_refused(scope, receive, send):
        body = json.dumps({"detail": "Jeton CSRF manquant ou invalide", "code": "CSRF"}).encode()
        await send({"type": "http.response.start", "status": 403,
                    "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})
