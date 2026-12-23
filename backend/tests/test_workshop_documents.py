"""An operator opens the drawings chosen for the workshop, on the orders he works on, and nothing else."""
import base64

import auth

PDF = base64.b64encode(b"%PDF-1.4\n%%EOF\n").decode()


def _order(app, n, op):
    p = app.sql("INSERT INTO produits (nom, code, prix_vente_ht) VALUES (%s,%s,50) RETURNING id", (f"Plan {n}", f"PLAN-{n}"), one=True)["id"]
    of = app.sql("""INSERT INTO ordres_fabrication (numero, produit_id, quantite, statut, date_echeance, atelier)
                    VALUES (%s,%s,1,'APPROVED',CURRENT_DATE,'A') RETURNING id""", (f"OF-PLAN-{n}", p), one=True)["id"]
    o = app.sql("INSERT INTO of_operations (of_id, nom, ordre, statut) VALUES (%s,'Tournage',1,'PENDING') RETURNING id", (of,), one=True)["id"]
    app.sql("INSERT INTO op_operateurs (of_operation_id, operateur_id) VALUES (%s,%s) RETURNING operateur_id", (o, op), one=True)
    return of


def _operator(app, n):
    op = app.post("/api/operateurs", {"nom": f"Plan{n}", "prenom": "Op", "specialite": "Tournage", "taux_horaire": 7}).json()["id"]
    uid = app.sql("""INSERT INTO users (username, nom, prenom, role, actif, operateur_id)
                     VALUES (%s,'P','O','OPERATOR',TRUE,%s) RETURNING id""", (f"plan_{n}", op), one=True)["id"]
    return op, {"Authorization": "Bearer " + auth.create_token(uid, "OPERATOR", "P", "O", operateur_id=op)}


def test_operators_open_only_the_files_chosen_for_the_workshop(pg_app):
    a, c = pg_app, pg_app.client
    op, mine = _operator(a, 1)
    _, other = _operator(a, 2)
    of = _order(a, 1, op)
    up = lambda name: a.post(f"/api/of/{of}/documents", {"filename": name, "content_type": "application/pdf", "file_data": PDF}).json()["id"]
    plan, offre = up("plan.pdf"), up("offre-client.pdf")
    assert c.get(f"/api/of/{of}/plans", headers=mine).json() == [], "a new file is hidden until somebody chooses it"
    assert a.put(f"/api/of/{of}/documents/{plan}", {"pour_atelier": True}).status_code == 200

    r = c.get(f"/api/of/{of}/plans", headers=mine)
    assert r.status_code == 200 and [(x["id"], x["filename"]) for x in r.json()] == [(plan, "plan.pdf")]
    r = c.get(f"/api/of/{of}/plans/{plan}/download", headers=mine)
    assert r.status_code == 200 and r.content.startswith(b"%PDF")
    # hidden file, other person's order, office route
    assert c.get(f"/api/of/{of}/plans/{offre}/download", headers=mine).status_code == 404
    assert c.get(f"/api/of/{of}/plans", headers=other).status_code == 403
    assert c.get(f"/api/of/{of}/plans/{plan}/download", headers=other).status_code == 403
    assert c.get(f"/api/of/{of}/documents", headers=mine).status_code == 403
    assert c.put(f"/api/of/{of}/documents/{offre}", headers=mine, json={"pour_atelier": True}).status_code == 403

    assert a.put(f"/api/of/{of}/documents/{plan}", {"pour_atelier": False}).status_code == 200
    assert c.get(f"/api/of/{of}/plans", headers=mine).json() == []
    assert {x["id"]: x["pour_atelier"] for x in a.get(f"/api/of/{of}/documents").json()} == {plan: False, offre: False}
    assert a.put(f"/api/of/{of}/documents/999999", {"pour_atelier": True}).status_code == 404
