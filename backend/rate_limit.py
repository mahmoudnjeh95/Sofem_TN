"""Minimal in-memory sliding-window limiter for login brute-force protection.

Per-process (fine for a single uvicorn worker; use Redis if you scale out).
"""
import os
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

_lock = threading.Lock()
_failures: dict[str, deque] = defaultdict(deque)

WINDOW_SECONDS = 600
TRUSTED_PROXY_COUNT = int(os.environ.get("TRUSTED_PROXY_COUNT", "1"))  # 0 = ignore X-Forwarded-For
LIMITS = {"ip": 8, "user": 8, "global": 100}


def client_ip(request: Request | None) -> str:
    if request is None:
        return "unknown"
    # X-Forwarded-For is client-controlled except for the entries appended by OUR
    # proxies. With N trusted proxies (Render = 1) the real client is the N-th
    # entry from the right; anything to its left may be spoofed and is ignored.
    fwd = request.headers.get("x-forwarded-for")
    if fwd and TRUSTED_PROXY_COUNT > 0:
        hops = [h.strip() for h in fwd.split(",") if h.strip()]
        if len(hops) >= TRUSTED_PROXY_COUNT:
            return hops[-TRUSTED_PROXY_COUNT]
    return request.client.host if request.client else "unknown"


def _prune(dq: deque, now: float) -> None:
    while dq and now - dq[0] > WINDOW_SECONDS:
        dq.popleft()


def _keys(ip: str, username: str | None):
    keys = [("ip", f"ip:{ip}"), ("global", "global")]
    if username:
        keys.append(("user", f"user:{username.lower()}"))
    return keys


def check_login_allowed(ip: str, username: str | None = None) -> None:
    """Raise 429 if any bucket is exhausted."""
    now = time.time()
    with _lock:
        for kind, key in _keys(ip, username):
            dq = _failures[key]
            _prune(dq, now)
            if len(dq) >= LIMITS[kind]:
                retry = int(WINDOW_SECONDS - (now - dq[0])) + 1
                raise HTTPException(
                    429, f"Trop de tentatives. Réessayez dans {max(retry // 60, 1)} min.",
                    headers={"Retry-After": str(retry)},
                )


def record_login_failure(ip: str, username: str | None = None) -> None:
    now = time.time()
    with _lock:
        for _, key in _keys(ip, username):
            _failures[key].append(now)


def reset_login_failures(ip: str, username: str | None = None) -> None:
    with _lock:
        _failures.pop(f"ip:{ip}", None)
        if username:
            _failures.pop(f"user:{username.lower()}", None)
