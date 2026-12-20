"""Request ids: response header, log records (sync routes included), JSON log format, 500 bodies."""
import json
import logging

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import request_context as rc


def mini_app():
    app = FastAPI()
    log = logging.getLogger("rid-test")

    @app.get("/sync")
    def sync_route():                      # runs in the threadpool
        log.warning("hello from a sync route")
        return {"rid": rc.current_request_id()}

    @app.get("/async")
    async def async_route():
        log.warning("hello from an async route")
        return {"rid": rc.current_request_id()}

    app.add_middleware(rc.RequestIdMiddleware)
    return app


@pytest.fixture()
def client():
    rc._install_record_factory()
    return TestClient(mini_app())


def test_generates_an_id_and_returns_it(client):
    r = client.get("/sync")
    rid = r.headers["x-request-id"]
    assert len(rid) == 16 and r.json()["rid"] == rid
    assert client.get("/sync").headers["x-request-id"] != rid


def test_keeps_a_sane_client_id_and_replaces_a_bad_one(client):
    assert client.get("/async", headers={"X-Request-ID": "abc-12345678"}).headers["x-request-id"] == "abc-12345678"
    for bad in ("short", "has space in it", "x" * 65, "line\tbreak-id1"):
        got = client.get("/async", headers={"X-Request-ID": bad}).headers["x-request-id"]
        assert got != bad and len(got) == 16


@pytest.mark.parametrize("route", ["/sync", "/async"])
def test_log_records_carry_the_request_id(client, caplog, route):
    with caplog.at_level(logging.WARNING, logger="rid-test"):
        r = client.get(route)
    recs = [x for x in caplog.records if x.name == "rid-test"]
    assert recs and recs[-1].request_id == r.headers["x-request-id"]


def test_log_outside_a_request_has_a_dash():
    rc._install_record_factory()
    rc.request_id_var.set("-")
    rec = logging.getLogger("rid-test").makeRecord("rid-test", logging.INFO, __file__, 1, "x", (), None)
    assert rec.request_id == "-"


def test_json_formatter_is_one_parsable_line_with_the_id():
    rc._install_record_factory()
    rc.request_id_var.set("abcd1234efgh5678")
    try:
        raise ValueError("boom é")
    except ValueError:
        import sys
        rec = logging.getLogger("x").makeRecord("x", logging.ERROR, __file__, 1, "failed %s", ("now",), sys.exc_info())
    line = rc.JsonFormatter().format(rec)
    doc = json.loads(line)
    assert "\n" not in line
    assert doc["request_id"] == "abcd1234efgh5678" and doc["level"] == "ERROR" and doc["msg"] == "failed now"
    assert "ValueError: boom é" in doc["exc"]


def test_setup_logging_picks_json_from_the_environment(monkeypatch):
    root = logging.getLogger()
    plain = logging.StreamHandler()
    root.addHandler(plain)
    try:
        monkeypatch.setenv("LOG_FORMAT", "json")
        rc.setup_logging()
        assert isinstance(plain.formatter, rc.JsonFormatter)
        monkeypatch.delenv("LOG_FORMAT")
        rc.setup_logging()
        assert "request_id" in plain.formatter._fmt
    finally:
        root.removeHandler(plain)


def test_real_app_sends_the_header_on_success_and_on_a_handled_error(pg_app):
    ok = pg_app.get("/api/health")
    assert len(ok.headers["x-request-id"]) == 16
    denied = pg_app.client.get("/api/clients")                       # 401: through the HTTPException handler
    assert denied.status_code in (401, 403) and "x-request-id" in denied.headers


def test_unhandled_error_returns_the_same_id_in_header_and_body(pg_app, monkeypatch):
    from fastapi.testclient import TestClient as TC
    import main
    import routes.clients as clients
    monkeypatch.setattr(clients, "_migrate", lambda db: (_ for _ in ()).throw(RuntimeError("kaboom")))
    c = TC(main.app, raise_server_exceptions=False, base_url="http://localhost")   # no `with`: no second startup
    r = c.post("/api/clients", headers={**pg_app.h("ADMIN"), "X-Request-ID": "trace-me-0001"}, json={"nom": "Boom SA"})
    assert r.status_code == 500
    assert r.headers["x-request-id"] == "trace-me-0001"
    assert r.json()["request_id"] == "trace-me-0001" and r.json()["code"] == "INTERNAL_ERROR"
    assert "kaboom" not in r.text                                    # the cause stays in the logs
