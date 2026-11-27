"""Minimal in-memory sliding-window limiter for login brute-force protection.

Per-process (fine for a single uvicorn worker; use Redis if you scale out).

Design notes
- Hard lockouts (HTTP 429) apply per client IP and per account only.
- A *global* failure counter never blocks anyone: it only adds a small delay to every
  login attempt while a distributed guessing attack is in progress. A shared hard
  limit would let anyone lock every real user out with a few dozen bad requests.
- A successful login clears only that account's counter and forgives a single IP
  failure, so holding one valid account does not reset the IP counter between guesses.
- Login is currently PIN-only (no username) on the shop-floor UI, so the per-IP bucket
  is the only key there. Many operators can share one IP (factory NAT): keep
  LIMITS["ip"] comfortably above normal typo rates.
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
LIMITS = {"ip": 12, "user": 8}
GLOBAL_SLOWDOWN_AFTER = 100      # failures in the window before every login gets delayed
GLOBAL_SLOWDOWN_SECONDS = 1.0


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


def _blocking_keys(ip: str, username: str | None):
    keys = [("ip", f"ip:{ip}")]
    if username:
        keys.append(("user", f"user:{username.lower()}"))
    return keys


def check_login_allowed(ip: str, username: str | None = None) -> None:
    """Raise 429 if this IP or this account has too many recent failures."""
    now = time.time()
    with _lock:
        for kind, key in _blocking_keys(ip, username):
            dq = _failures[key]
            _prune(dq, now)
            if len(dq) >= LIMITS[kind]:
                retry = int(WINDOW_SECONDS - (now - dq[0])) + 1
                raise HTTPException(
                    429, f"Trop de tentatives. Réessayez dans {max(retry // 60, 1)} min.",
                    headers={"Retry-After": str(retry)},
                )


def global_delay_seconds() -> float:
    """Delay to apply to every login while many failures are happening app-wide."""
    now = time.time()
    with _lock:
        dq = _failures["global"]
        _prune(dq, now)
        return GLOBAL_SLOWDOWN_SECONDS if len(dq) >= GLOBAL_SLOWDOWN_AFTER else 0.0


def record_login_failure(ip: str, username: str | None = None) -> None:
    now = time.time()
    with _lock:
        for _, key in _blocking_keys(ip, username):
            _failures[key].append(now)
        _failures["global"].append(now)


def reset_login_failures(ip: str, username: str | None = None) -> None:
    """After a successful login: clear that account's counter, forgive ONE IP failure."""
    with _lock:
        if username:
            _failures.pop(f"user:{username.lower()}", None)
        dq = _failures.get(f"ip:{ip}")
        if dq:
            dq.popleft()
            if not dq:
                _failures.pop(f"ip:{ip}", None)
