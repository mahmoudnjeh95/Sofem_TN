"""The React app (frontend/app) is served at /app with an SPA fallback."""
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
