"""The /app Content-Security-Policy is strict and enforced; violations are reported to a safe, logs-only endpoint."""
import json
import logging
import re

import pytest

import csp


def directives(policy):
    return {d.strip().split(" ")[0]: d.strip().split(" ")[1:] for d in policy.split(";") if d.strip()}


# ── the policy ───────────────────────────────────────────────────────────────────────────────

def nonce_in_header(r):
    m = re.search(r"style-src 'self' 'nonce-([A-Za-z0-9_-]{16,})';", r.headers["content-security-policy"])
    return m.group(1) if m else None


@pytest.mark.parametrize("path", ["/app/", "/app", "/app/sales/quotes", "/app/assets/missing.js"])
def test_the_app_is_served_with_the_strict_enforced_policy(pg_app, path):
    r = pg_app.client.get(path)
    assert r.headers["content-security-policy"] == csp.app_csp(nonce_in_header(r))   # the policy, plus at most the nonce
    assert "content-security-policy-report-only" not in r.headers                    # enforced, not report-only
    assert r.headers["reporting-endpoints"] == 'csp="/api/csp-report"'


def test_a_page_carries_a_fresh_nonce_in_its_header_and_in_its_html(pg_app):
    a, b = pg_app.client.get("/app/"), pg_app.client.get("/app/sales/quotes")
    if 'name="csp-nonce"' not in a.text:
        pytest.skip("frontend not built here: no page to stamp (covered with a fake build in test_spa.py)")
    for r in (a, b):
        nonce = nonce_in_header(r)
        assert nonce and f'<meta name="csp-nonce" content="{nonce}"' in r.text           # the same value in both places
        assert csp.NONCE_PLACEHOLDER not in r.text
    assert nonce_in_header(a) != nonce_in_header(b)                                      # new on every response
    asset = pg_app.client.get("/app/assets/missing.js")
    assert nonce_in_header(asset) is None                                                # only pages that carry it allow it


def test_the_policy_allows_nothing_but_this_origin():
    d = directives(csp.APP_CSP)
    for name in ("default-src", "script-src", "style-src", "font-src", "connect-src", "worker-src", "manifest-src", "base-uri", "form-action"):
        assert d[name] == ["'self'"], (name, d[name])
    assert d["frame-ancestors"] == ["'none'"] and d["object-src"] == ["'none'"]
    assert set(d["img-src"]) == {"'self'", "data:", "blob:"} and set(d["frame-src"]) == {"'self'", "blob:"}
    assert not re.search(r"https?://|'unsafe-inline'|'unsafe-eval'|\*", csp.APP_CSP), "no third-party host, no unsafe keyword, no wildcard"
    assert d["report-uri"] == ["/api/csp-report"] and d["report-to"] == ["csp"]


def test_the_nonce_is_the_only_inline_style_allowance():
    with_nonce = directives(csp.app_csp("AbCdEf0123456789xyz"))
    assert with_nonce["style-src"] == ["'self'", "'nonce-AbCdEf0123456789xyz'"]
    assert csp.app_csp("n1234567890123456") != csp.APP_CSP
    # nothing else changes with a nonce
    assert {k: v for k, v in with_nonce.items() if k != "style-src"} == {k: v for k, v in directives(csp.APP_CSP).items() if k != "style-src"}
    assert "'unsafe-inline'" not in csp.app_csp("n1234567890123456")


def test_only_the_legacy_screens_stay_report_only(pg_app):
    r = pg_app.client.get("/admin")
    assert "content-security-policy" not in r.headers and "content-security-policy-report-only" in r.headers
    assert "'unsafe-inline'" in r.headers["content-security-policy-report-only"]   # inline handlers: until the legacy UI goes


# ── the report endpoint ──────────────────────────────────────────────────────────────────────

OLD = {"csp-report": {"document-uri": "https://erp.example/app/sales?token=SECRET#x", "violated-directive": "style-src-elem",
                      "effective-directive": "style-src-elem", "blocked-uri": "https://evil.example/x.css?leak=1",
                      "source-file": "https://erp.example/app/assets/index-abc.js"}}
NEW = [{"type": "csp-violation", "body": {"documentURL": "https://erp.example/app/", "effectiveDirective": "script-src-elem",
                                          "blockedURL": "inline", "sourceFile": "https://erp.example/app/assets/x.js"}}]


@pytest.fixture(autouse=True)
def fresh_throttle(monkeypatch):
    monkeypatch.setattr(csp, "_seen", {})


def post(app, body, ctype="application/csp-report"):
    raw = body if isinstance(body, (bytes, str)) else json.dumps(body)
    return app.client.post("/api/csp-report", content=raw, headers={"Content-Type": ctype})     # no Authorization: browsers send none


def test_a_browser_report_is_accepted_without_a_session_and_logged(pg_app, caplog):
    with caplog.at_level(logging.WARNING, logger="sofem-csp"):
        assert post(pg_app, OLD).status_code == 204
        assert post(pg_app, NEW, "application/reports+json").status_code == 204
    lines = [r.getMessage() for r in caplog.records if r.name == "sofem-csp"]
    assert len(lines) == 2
    assert "style-src-elem blocked https://evil.example on https://erp.example/app/sales" in lines[0]
    assert "script-src-elem blocked inline" in lines[1]
    joined = "\n".join(lines)
    assert "SECRET" not in joined and "leak=1" not in joined and "#x" not in joined      # query strings and fragments never reach the log


def test_the_same_violation_is_logged_once_and_counted(pg_app, caplog, monkeypatch):
    with caplog.at_level(logging.WARNING, logger="sofem-csp"):
        for _ in range(5):
            post(pg_app, OLD)
        assert len([r for r in caplog.records if r.name == "sofem-csp"]) == 1
        monkeypatch.setattr(csp, "REPEAT_AFTER", 0.0)
        post(pg_app, OLD)
    assert "[+4 more]" in [r.getMessage() for r in caplog.records if r.name == "sofem-csp"][-1]


def test_garbage_oversized_and_forged_bodies_are_harmless(pg_app, caplog):
    with caplog.at_level(logging.WARNING, logger="sofem-csp"):
        assert post(pg_app, b"not json at all").status_code == 204
        assert post(pg_app, b"\xff\xfe\x00").status_code == 204
        assert post(pg_app, {"csp-report": "nope"}).status_code == 204
        assert post(pg_app, json.dumps(OLD) + " " * csp.MAX_BODY).status_code == 204          # too big: ignored
        forged = {"csp-report": {"effective-directive": "x\nERROR fake log line\r\x1b[31m", "blocked-uri": "evil\n\nINJECT"}}
        assert post(pg_app, forged).status_code == 204
    lines = [r.getMessage() for r in caplog.records if r.name == "sofem-csp"]
    assert len(lines) == 1 and "\n" not in lines[0] and "\r" not in lines[0] and "\x1b" not in lines[0]


def test_the_memory_of_seen_violations_is_bounded(monkeypatch):
    monkeypatch.setattr(csp, "MAX_KEYS", 3)
    wrote = [csp.log_report({"directive": "img-src", "blocked": f"https://h{i}.example", "page": "p", "source": ""}, now=1.0) for i in range(6)]
    assert wrote == [True, True, True, False, False, False] and len(csp._seen) == 3


def test_only_post_is_allowed(pg_app):
    assert pg_app.client.get("/api/csp-report").status_code == 405
