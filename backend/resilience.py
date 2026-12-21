"""Timeouts, retries and circuit breakers for calls to outside services (TTN, SMTP, SSO).

Three rules decide what is safe:

* A request that provably never left (connection refused, DNS failure, connect timeout) can always be
  repeated. A request that MAY have reached the service (read timeout, reset, a 5xx answer) is only
  repeated when the operation is read-only or idempotent. Never "just retry" a deposit or a one-time code.
* A circuit breaker counts consecutive failures of the SERVICE (not refusals such as a wrong password).
  After ``threshold`` of them it opens: calls fail at once, without waiting for a timeout, for
  ``reset_seconds``; then ONE probe call is let through (half-open) and its outcome closes or re-opens it.
* State is per process (each web worker keeps its own view); it is a protection, not a shared fact.
"""
import json
import logging
import random
import threading
import time
import urllib.error
import urllib.request
from typing import Callable, Dict, List, Optional

logger = logging.getLogger("sofem-resilience")


class CircuitOpenError(RuntimeError):
    def __init__(self, name: str, retry_after: float):
        self.name = name
        self.retry_after = max(1, int(retry_after + 0.999))
        super().__init__(f"{name}: circuit open, retry in {self.retry_after} s")


class CircuitBreaker:
    def __init__(self, name: str, threshold: int = 5, reset_seconds: float = 30.0, clock: Callable[[], float] = time.monotonic):
        self.name, self.threshold, self.reset_seconds, self._clock = name, threshold, reset_seconds, clock
        self._lock = threading.Lock()
        self._failures = 0
        self._opened_at: Optional[float] = None
        self._probing = False

    @property
    def state(self) -> str:
        with self._lock:
            if self._opened_at is None:
                return "closed"
            return "half_open" if self._clock() - self._opened_at >= self.reset_seconds else "open"

    def _before(self):
        with self._lock:
            if self._opened_at is None:
                return
            waited = self._clock() - self._opened_at
            if waited < self.reset_seconds:
                raise CircuitOpenError(self.name, self.reset_seconds - waited)
            if self._probing:                       # one probe at a time: the others keep failing fast
                raise CircuitOpenError(self.name, 1)
            self._probing = True

    def record_success(self):
        with self._lock:
            if self._opened_at is not None:
                logger.warning("circuit %s closed again", self.name)
            self._failures, self._opened_at, self._probing = 0, None, False

    def record_failure(self):
        with self._lock:
            self._failures += 1
            if self._probing or self._failures >= self.threshold:
                if self._opened_at is None or self._probing:
                    logger.error("circuit %s OPEN after %d failures: failing fast for %.0f s",
                                 self.name, self._failures, self.reset_seconds)
                self._opened_at, self._probing = self._clock(), False

    def call(self, fn: Callable, counts_as_failure: Callable[[BaseException], bool] = lambda e: True):
        """Run ``fn`` through the breaker. An exception that does not count as a failure of the service
        (a refusal: the service answered) still proves the service is up."""
        self._before()
        try:
            result = fn()
        except Exception as e:  # noqa: BLE001
            if counts_as_failure(e):
                self.record_failure()
            else:
                self.record_success()
            raise
        self.record_success()
        return result

    def snapshot(self) -> dict:
        with self._lock:
            opened = self._opened_at
            state = "closed" if opened is None else ("half_open" if self._clock() - opened >= self.reset_seconds else "open")
            return {"name": self.name, "state": state, "failures": self._failures,
                    "retry_in": max(0, int(self.reset_seconds - (self._clock() - opened))) if state == "open" else 0}


_breakers: Dict[str, CircuitBreaker] = {}
_registry_lock = threading.Lock()


def get_breaker(name: str, threshold: int = 5, reset_seconds: float = 30.0) -> CircuitBreaker:
    with _registry_lock:
        if name not in _breakers:
            _breakers[name] = CircuitBreaker(name, threshold, reset_seconds)
        return _breakers[name]


def snapshot() -> List[dict]:
    with _registry_lock:
        return sorted((b.snapshot() for b in _breakers.values()), key=lambda s: s["name"])


def reset_all():
    with _registry_lock:
        _breakers.clear()
    _cache.clear()


def retry(fn: Callable, delays=(0.5, 1.5), should_retry: Callable[[BaseException], bool] = lambda e: True,
          sleep: Callable[[float], None] = time.sleep, jitter: float = 0.2):
    """Call ``fn``; on an error ``should_retry`` accepts, wait ``delays[i]`` (+-jitter) and try again."""
    for i in range(len(delays) + 1):
        try:
            return fn()
        except CircuitOpenError:
            raise
        except Exception as e:  # noqa: BLE001
            if i == len(delays) or not should_retry(e):
                raise
            sleep(delays[i] * (1 + random.uniform(-jitter, jitter)))


# ── HTTP ─────────────────────────────────────────────────────────────────────────────────────

class ExternalServiceError(Exception):
    """An outside service could not be used. ``transient``: worth trying again later.
    ``maybe_sent``: the request may have reached the service."""

    def __init__(self, message: str, transient: bool, maybe_sent: bool = True, status: Optional[int] = None):
        super().__init__(message)
        self.transient, self.maybe_sent, self.status = transient, maybe_sent, status


def classify_network_error(e: BaseException) -> bool:
    """True if the request MAY have reached the server (False: it provably did not leave)."""
    # urlopen wraps failures of the connect phase (DNS, refused, connect timeout) in URLError;
    # a timeout or reset while reading the answer surfaces unwrapped.
    return not isinstance(e, urllib.error.URLError) or isinstance(e, urllib.error.HTTPError)


# url -> (stored_at, value): fresh for ttl, usable as a fallback for stale_ttl when the service is down
_cache: Dict[str, tuple] = {}


def fetch_json(url: str, *, name: str, data: Optional[bytes] = None, headers: Optional[dict] = None,
               timeout: float = 10, repeatable: bool = True, delays=(0.5, 1.5),
               cache_ttl: float = 0, stale_ttl: float = 0, bypass_cache: bool = False,
               breaker_threshold: int = 5, breaker_reset: float = 30.0):
    """GET (or POST with ``data``) a JSON document with a timeout, bounded retries and a circuit breaker.

    ``repeatable=False`` (one-time codes): only a request that never left may be repeated.
    With ``cache_ttl``: a fresh answer is reused; if the service is down, an answer younger than
    ``stale_ttl`` is served instead of failing (stale-if-error)."""
    now = time.monotonic()
    cached = _cache.get(url) if (cache_ttl or stale_ttl) and data is None else None
    if cached and not bypass_cache and now - cached[0] < cache_ttl:
        return cached[1]

    breaker = get_breaker(name, breaker_threshold, breaker_reset)

    def once():
        req = urllib.request.Request(url, data=data, headers=headers or {}, method="POST" if data is not None else "GET")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:  # noqa: S310 (URL set by an administrator)
                raw = res.read()
        except urllib.error.HTTPError as e:
            if e.code in (500, 502, 503, 504):
                raise ExternalServiceError(f"{name}: HTTP {e.code}", transient=True, status=e.code)
            raise ExternalServiceError(f"{name}: HTTP {e.code}", transient=False, status=e.code)
        except Exception as e:  # noqa: BLE001  (URLError, timeouts, resets...)
            raise ExternalServiceError(f"{name} injoignable ({e.__class__.__name__})", transient=True,
                                       maybe_sent=classify_network_error(e))
        try:
            return json.loads(raw.decode("utf-8"))
        except ValueError:
            raise ExternalServiceError(f"{name}: réponse illisible", transient=False)

    def should_retry(e):
        return isinstance(e, ExternalServiceError) and e.transient and (repeatable or not e.maybe_sent)

    try:
        value = retry(lambda: breaker.call(once, counts_as_failure=lambda e: isinstance(e, ExternalServiceError) and e.transient),
                      delays=delays, should_retry=should_retry)
    except (ExternalServiceError, CircuitOpenError) as e:
        if cached and now - cached[0] < stale_ttl:
            logger.warning("%s unavailable (%s): serving the answer cached %.0f s ago", name, e, now - cached[0])
            return cached[1]
        if isinstance(e, CircuitOpenError):
            raise ExternalServiceError(f"{name} indisponible : nouvel essai possible dans {e.retry_after} s",
                                       transient=True, maybe_sent=False)
        raise
    if (cache_ttl or stale_ttl) and data is None:
        _cache[url] = (time.monotonic(), value)
    return value
