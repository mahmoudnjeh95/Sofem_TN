"""Idempotency-Key on POST /api/*: replay, scoping per user, mismatch, failure release, concurrency."""
import threading
import uuid


def post(app, body, key=None, role="ADMIN", path="/api/clients"):
    headers = dict(app.h(role))
    if key is not None:
        headers["Idempotency-Key"] = key
    return app.client.post(path, headers=headers, json=body)


def new_key():
    return "test-" + uuid.uuid4().hex


def n_clients(app, nom):
    return app.sql("SELECT COUNT(*) AS n FROM clients WHERE nom = %s", (nom,), one=True)["n"]


def test_same_key_replays_without_running_the_route_again(pg_app):
    nom, key = "Idem Replay SA", new_key()
    first = post(pg_app, {"nom": nom}, key)
    assert first.status_code == 201, first.text
    again = post(pg_app, {"nom": nom}, key)
    assert again.status_code == 201
    assert again.json() == first.json()
    assert again.headers.get("idempotent-replay") == "true"
    assert "idempotent-replay" not in first.headers
    assert n_clients(pg_app, nom) == 1
    # Without a key the route's own duplicate rule answers 409: proof the replay did not re-run the route.
    assert post(pg_app, {"nom": nom}).status_code == 409


def test_no_header_behaves_as_before(pg_app):
    r = post(pg_app, {"nom": "Idem NoKey SA"})
    assert r.status_code == 201
    assert "idempotent-replay" not in r.headers


def test_same_key_different_request_is_rejected(pg_app):
    key = new_key()
    assert post(pg_app, {"nom": "Idem Mismatch A"}, key).status_code == 201
    r = post(pg_app, {"nom": "Idem Mismatch B"}, key)
    assert r.status_code == 422 and r.json()["code"] == "IDEMPOTENCY_KEY_REUSED"
    assert n_clients(pg_app, "Idem Mismatch B") == 0


def test_key_is_scoped_to_the_user(pg_app):
    key, nom = new_key(), "Idem Scope SA"
    a = post(pg_app, {"nom": nom}, key, role="ADMIN")
    assert a.status_code == 201
    # Another user sending the same key neither replays nor is blocked by it: the route runs for them
    # (and answers its own duplicate rule), it is never served ADMIN's stored response.
    b = post(pg_app, {"nom": nom}, key, role="MANAGER")
    assert b.status_code == 409 and "idempotent-replay" not in b.headers
    assert pg_app.sql("SELECT COUNT(*) AS n FROM idempotency_keys WHERE idem_key = %s", (key,), one=True)["n"] == 1


def test_failed_request_releases_the_key(pg_app):
    key = new_key()
    bad = post(pg_app, {"contact": "no name"}, key)               # 422: nom is required
    assert bad.status_code == 422
    assert pg_app.sql("SELECT COUNT(*) AS n FROM idempotency_keys WHERE idem_key = %s", (key,), one=True)["n"] == 0
    good = post(pg_app, {"nom": "Idem Retry SA"}, key)            # the corrected retry runs
    assert good.status_code == 201
    assert "idempotent-replay" not in good.headers


def test_invalid_key_is_refused(pg_app):
    for bad in ("short", "has space in it!", "x" * 129):
        r = post(pg_app, {"nom": "Idem Invalid SA"}, bad)
        assert r.status_code == 400 and r.json()["code"] == "IDEMPOTENCY_KEY_INVALID", bad
    assert n_clients(pg_app, "Idem Invalid SA") == 0


def test_unauthenticated_request_is_not_covered(pg_app):
    r = pg_app.client.post("/api/clients", headers={"Idempotency-Key": new_key()}, json={"nom": "Idem Anon"})
    assert r.status_code in (401, 403)


def test_concurrent_duplicates_run_once(pg_app):
    nom, key = "Idem Concurrent SA", new_key()
    results = []

    def go():
        results.append(post(pg_app, {"nom": nom}, key))

    threads = [threading.Thread(target=go) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert [r.status_code for r in results] == [201] * 4, [r.text for r in results]
    assert len({r.json()["id"] for r in results}) == 1
    assert n_clients(pg_app, nom) == 1
    assert sum(1 for r in results if r.headers.get("idempotent-replay") == "true") == 3


def test_stale_pending_row_is_taken_over(pg_app):
    """A first request that died mid-way leaves a 'pending' row; once older than the TTL the retry takes it over."""
    import hashlib
    key, nom = new_key(), "Idem Stale SA"
    sent = pg_app.client.build_request("POST", "/api/clients", json={"nom": nom}).content   # the exact bytes sent
    h = hashlib.sha256(b"\0".join([b"POST", b"/api/clients", b"", sent])).hexdigest()
    pg_app.sql("""INSERT INTO idempotency_keys (user_id, idem_key, method, path, request_hash, created_at)
                  VALUES (%s, %s, 'POST', '/api/clients', %s, NOW() - INTERVAL '10 minutes')""",
               (pg_app.user_ids["ADMIN"], key, h))
    ok = post(pg_app, {"nom": nom}, key)
    assert ok.status_code == 201, ok.text
    assert n_clients(pg_app, nom) == 1
