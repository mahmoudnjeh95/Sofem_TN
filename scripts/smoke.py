#!/usr/bin/env python3
"""Post-deploy smoke test: is the release that just went live actually serving?  (stdlib only)

    python scripts/smoke.py https://sofem-tn.onrender.com [--commit <sha>] [--wait 300]

Checks, without any credentials: the health endpoint (database reachable, and the live commit when --commit is given),
the React app shell and its security headers, that an anonymous API call is refused, and that the CSP report endpoint answers.
Retries until --wait seconds so a service that is still starting does not fail the run. Exit code 1 = not healthy.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request


def get(base: str, path: str, method: str = "GET", body: bytes | None = None, headers: dict | None = None, timeout: int = 40):
    req = urllib.request.Request(base.rstrip("/") + path, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


def run_checks(base: str, commit: str | None = None, fetch=get) -> list[str]:
    """Returns the list of failures (empty = healthy)."""
    bad: list[str] = []

    def check(ok: bool, what: str):
        if not ok:
            bad.append(what)

    st, _, body = fetch(base, "/api/health")
    check(st == 200, f"/api/health answered {st} (503 = database unreachable)")
    if st == 200:
        try:
            info = json.loads(body)
        except ValueError:
            info = {}
        check(info.get("status") in (None, "ok", "healthy"), f"/api/health status is {info.get('status')!r}")
        if commit:
            live = info.get("commit") or ""
            check(bool(live) and live[:7] == commit[:7], f"live commit is {live[:7] or '?'}, expected {commit[:7]}")
    st, h, body = fetch(base, "/app/")
    low = {k.lower(): v for k, v in h.items()}
    check(st == 200 and b"<div id=\"root\"" in body.replace(b"'", b'"'), f"/app/ did not serve the app shell ({st})")
    directives = {d.split()[0]: d for d in low.get("content-security-policy", "").split(";") if d.strip()}
    check("script-src" in directives and "unsafe-inline" not in directives.get("script-src", "") and "unsafe-inline" not in directives.get("style-src", ""),
          "/app/ is missing the strict Content-Security-Policy")
    check(low.get("x-content-type-options", "").lower() == "nosniff", "/app/ is missing X-Content-Type-Options")
    st, _, _ = fetch(base, "/api/auth/me")
    check(st in (401, 403), f"an anonymous /api/auth/me answered {st}, expected 401")
    st, _, _ = fetch(base, "/api/csp-report", "POST", b"{}", {"Content-Type": "application/csp-report"})
    check(st == 204, f"/api/csp-report answered {st}, expected 204")
    return bad


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("base_url")
    ap.add_argument("--commit", help="the git commit that must be live")
    ap.add_argument("--wait", type=int, default=0, help="keep retrying for this many seconds")
    a = ap.parse_args(argv)
    deadline = time.time() + a.wait
    while True:
        try:
            bad = run_checks(a.base_url, a.commit)
        except Exception as e:   # connection refused while the service restarts
            bad = [f"{type(e).__name__}: {e}"]
        if not bad or time.time() >= deadline:
            break
        print(f"not ready ({bad[0]}); retrying in 15 s", flush=True)
        time.sleep(15)
    for b in bad:
        print("FAIL", b)
    print("smoke:", "FAILED" if bad else "ok")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
