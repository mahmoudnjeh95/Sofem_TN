"""Breakdown: the work not started goes to another machine; a running operation stays where it is."""
from test_production_purchasing_fixes import Shop, ok, refused


def test_move_waiting_work(pg_app):
    a, s = pg_app, Shop(pg_app)
    down, spare = [ok(a.post("/api/machines", {"code": c, "nom": c}))["id"] for c in ("TR-A", "TR-B")]
    o = s.of(s.prod(), operations=[{"operation_nom": "Coupe", "machine_id": down}, {"operation_nom": "Pliage", "machine_id": down}])
    ok(a.put(f"/api/of/{o}", {"statut": "APPROVED"}))
    ops = ok(a.get(f"/api/machines/{down}/operations"))
    assert [x["operation_nom"] for x in ops] == ["Coupe", "Pliage"]
    first, second = [x["id"] for x in ops]
    a.sql("UPDATE of_operations SET statut='IN_PROGRESS' WHERE id=%s RETURNING id", (first,), one=True)
    ok(a.put(f"/api/machines/{down}", {"statut": "EN_PANNE"}))
    url = f"/api/machines/{down}/transferer"
    refused(a.post(url, {"vers": down, "operation_ids": [second]}), 400)
    refused(a.post(url, {"vers": spare, "operation_ids": [first, second]}))       # one is running: nothing moves
    refused(a.post(url, {"vers": spare, "operation_ids": [second]}, role="FINANCE"), 403)
    assert ok(a.post(url, {"vers": spare, "operation_ids": [second]}))["deplacees"] == 1
    assert [x["id"] for x in ok(a.get(f"/api/machines/{spare}/operations"))] == [second]
    assert [x["id"] for x in ok(a.get(f"/api/machines/{down}/operations"))] == [first]
    refused(a.post(f"/api/machines/{spare}/transferer", {"vers": down, "operation_ids": [second]}))   # broken down
