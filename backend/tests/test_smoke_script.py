"""scripts/smoke.py against the real app (in-process): healthy passes, and each kind of breakage is named."""
import importlib.util
import pathlib

import pytest

# The app shell check needs the built React app (frontend/app, produced by `npm run build`); the backend CI job does not build it.
BUILT = (pathlib.Path(__file__).resolve().parents[2] / "frontend" / "app" / "index.html").exists()
needs_build = pytest.mark.skipif(not BUILT, reason="frontend-v2 is not built (npm run build)")

SPEC = importlib.util.spec_from_file_location("smoke", pathlib.Path(__file__).resolve().parents[2] / "scripts" / "smoke.py")
smoke = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(smoke)


def fetcher(app, tweak=None):
    def fetch(base, path, method="GET", body=None, headers=None, timeout=0):
        r = app.client.request(method, path, content=body, headers=headers or {})
        out = (r.status_code, dict(r.headers), r.content)
        return tweak(path, *out) if tweak else out
    return fetch


@needs_build
def test_a_healthy_app_passes(pg_app):
    assert smoke.run_checks("http://x", fetch=fetcher(pg_app)) == []


@needs_build
def test_the_live_commit_is_compared(pg_app, monkeypatch):
    monkeypatch.setattr("main.DEPLOYED_COMMIT", "abc1234def5678")
    assert smoke.run_checks("http://x", commit="abc1234ffffffff", fetch=fetcher(pg_app)) == []
    assert any("live commit" in b for b in smoke.run_checks("http://x", commit="9999999", fetch=fetcher(pg_app)))


def test_wrong_commit_database_down_and_open_api_are_reported(pg_app):
    bad = smoke.run_checks("http://x", commit="deadbeefdeadbeef", fetch=fetcher(pg_app))
    assert any("live commit" in b for b in bad)

    def down(path, st, h, b):
        return (503, h, b) if path == "/api/health" else (st, h, b)
    assert any("database unreachable" in b for b in smoke.run_checks("http://x", fetch=fetcher(pg_app, down)))

    def open_api(path, st, h, b):
        return (200, h, b) if path == "/api/auth/me" else (st, h, b)
    assert any("anonymous" in b for b in smoke.run_checks("http://x", fetch=fetcher(pg_app, open_api)))

    def weak_csp(path, st, h, b):
        if path == "/app/":
            h = {k: v.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'") for k, v in h.items()}
        return st, h, b
    assert any("Content-Security-Policy" in b for b in smoke.run_checks("http://x", fetch=fetcher(pg_app, weak_csp)))


def test_a_missing_app_shell_is_reported(pg_app):
    def no_shell(path, st, h, b):
        return (503, h, b) if path == "/app/" else (st, h, b)
    assert any("app shell" in b for b in smoke.run_checks("http://x", fetch=fetcher(pg_app, no_shell)))
