"""The React app (frontend/app) is served at /app with an SPA fallback."""
import re
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from spa import register_spa  # noqa: E402


@pytest.fixture()
def client(tmp_path):
    dist = tmp_path / "app"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>SPA</html>", encoding="utf-8")
    (dist / "assets" / "main.js").write_text("console.log(1)", encoding="utf-8")
    (dist / "favicon.svg").write_text("<svg/>", encoding="utf-8")
    (dist / "sw.js").write_text("self.addEventListener('fetch', () => {})", encoding="utf-8")
    (dist / "manifest.webmanifest").write_text('{"name": "SOFEM"}', encoding="utf-8")
    (tmp_path / "secret.txt").write_text("nope", encoding="utf-8")
    app = FastAPI()

    @app.get("/api/ping")
    def ping():
        return {"ok": True}

    register_spa(app, dist)
    return TestClient(app)


def test_app_root_serves_index_without_cache(client):
    r = client.get("/app/")
    assert r.status_code == 200 and "SPA" in r.text
    assert "no-store" in r.headers["cache-control"]


def test_bare_app_path_serves_index(client):
    assert "SPA" in client.get("/app").text


def test_client_side_route_falls_back_to_index(client):
    r = client.get("/app/sales/quotes")
    assert r.status_code == 200 and "SPA" in r.text


def test_hashed_assets_are_served_and_cacheable(client):
    r = client.get("/app/assets/main.js")
    assert r.status_code == 200 and "console.log" in r.text
    assert "immutable" in r.headers["cache-control"]


def test_root_level_static_file_is_served(client):
    assert client.get("/app/favicon.svg").text == "<svg/>"


def test_missing_asset_is_404_not_index(client):
    assert client.get("/app/assets/missing.js").status_code == 404


def test_path_traversal_cannot_escape_dist(client):
    r = client.get("/app/..%2Fsecret.txt")
    assert "nope" not in r.text


def test_api_routes_are_untouched(client):
    assert client.get("/api/ping").json() == {"ok": True}


def test_unbuilt_app_returns_503_with_hint(tmp_path):
    app = FastAPI()
    register_spa(app, tmp_path / "missing")
    r = TestClient(app).get("/app/")
    assert r.status_code == 503 and "npm run build" in r.text


def test_service_worker_is_never_cached(client):
    # A cached service worker would keep installed apps on an old version after a deploy.
    r = client.get("/app/sw.js")
    assert r.status_code == 200 and "addEventListener" in r.text
    assert r.headers["content-type"].startswith("text/javascript")
    assert "no-store" in r.headers["cache-control"]
    assert r.headers["service-worker-allowed"] == "/app/"


def test_manifest_served_as_web_app_manifest(client):
    r = client.get("/app/manifest.webmanifest")
    assert r.status_code == 200 and r.json()["name"] == "SOFEM"
    assert r.headers["content-type"].startswith("application/manifest+json")


# ── the per-response nonce (csp.py): same value in the page and in the Content-Security-Policy ──

@pytest.fixture()
def nonce_client(tmp_path):
    dist = tmp_path / "app"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text('<html><head><meta name="csp-nonce" content="__CSP_NONCE__" /></head>SPA</html>', encoding="utf-8")
    app = FastAPI()
    seen = []

    @app.middleware("http")
    async def record(request, call_next):
        resp = await call_next(request)
        seen.append(getattr(request.state, "csp_nonce", None))        # what main.SecurityHeadersMiddleware reads
        return resp

    register_spa(app, dist)
    return TestClient(app), seen


def test_every_page_response_gets_a_fresh_nonce_in_the_html_and_in_request_state(nonce_client):
    client, seen = nonce_client
    pages = [client.get(p) for p in ("/app/", "/app", "/app/sales/quotes", "/app/")]
    metas = [re.search(r'content="([^"]+)"', r.text).group(1) for r in pages]
    assert "__CSP_NONCE__" not in "".join(r.text for r in pages)
    assert len(set(metas)) == 4 and all(len(m) >= 16 for m in metas)       # unguessable and never reused
    assert seen == metas                                                    # the header builder is handed the very same value
    assert "no-store" in pages[0].headers["cache-control"]                  # a page with a nonce is never cached


def test_assets_get_no_nonce(nonce_client):
    client, seen = nonce_client
    client.get("/app/assets/missing.js")
    assert seen == [None]


def test_an_index_without_the_placeholder_is_served_untouched(client):
    r = client.get("/app/")
    assert r.text == "<html>SPA</html>"
