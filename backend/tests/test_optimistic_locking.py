"""Optimistic locking: version column + trigger, If-Match on the edit routes, two people editing one document."""
import pytest

DEVIS_BODY = lambda client_id, qty=1: {"client_id": client_id, "lignes": [
    {"designation": "Tôle", "quantite": qty, "prix_unitaire_ht": 50}]}


@pytest.fixture(scope="module")
def client_id(pg_app):
    r = pg_app.post("/api/clients", {"nom": "Verrou Optimiste SA"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def put(app, path, body, version=None, role="ADMIN"):
    headers = dict(app.h(role))
    if version is not None:
        headers["If-Match"] = version if isinstance(version, str) else f'"{version}"'
    return app.client.put(path, headers=headers, json=body)


def new_devis(app, client_id, qty=1):
    r = app.post("/api/devis", DEVIS_BODY(client_id, qty))
    assert r.status_code in (200, 201), r.text
    return r.json()["id"]


def version_of(app, doc_path):
    return app.get(doc_path).json()["version"]


# ── schema ───────────────────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("table", ["devis", "commandes_client", "bons_commande", "factures", "ordres_fabrication"])
def test_every_document_table_has_a_version_and_the_trigger(pg_app, table):
    col = pg_app.sql("""SELECT column_default, is_nullable FROM information_schema.columns
                        WHERE table_name = %s AND column_name = 'version'""", (table,), one=True)
    assert col and col["column_default"] == "1" and col["is_nullable"] == "NO"
    trg = pg_app.sql("""SELECT 1 AS x FROM pg_trigger WHERE tgrelid = %s::regclass AND tgname = 'trg_bump_version'""",
                     (table,), one=True)
    assert trg


def test_the_version_goes_up_on_every_update_and_can_be_set_explicitly(pg_app, client_id):
    did = new_devis(pg_app, client_id)
    v0 = version_of(pg_app, f"/api/devis/{did}")
    pg_app.sql("UPDATE devis SET notes = 'a' WHERE id = %s", (did,))
    pg_app.sql("UPDATE devis SET notes = 'b' WHERE id = %s", (did,))
    assert version_of(pg_app, f"/api/devis/{did}") == v0 + 2
    pg_app.sql("UPDATE devis SET version = 40 WHERE id = %s", (did,))             # an explicit value is kept
    assert version_of(pg_app, f"/api/devis/{did}") == 40


# ── the edit form: two people, one quote ─────────────────────────────────────────────────────

def test_the_second_person_to_save_is_told_instead_of_overwriting(pg_app, client_id):
    did = new_devis(pg_app, client_id, qty=1)
    opened_by_a = version_of(pg_app, f"/api/devis/{did}")
    opened_by_b = version_of(pg_app, f"/api/devis/{did}")
    assert opened_by_a == opened_by_b

    a = put(pg_app, f"/api/devis/{did}", DEVIS_BODY(client_id, qty=5), opened_by_a)
    assert a.status_code == 200, a.text
    assert a.json()["version"] > opened_by_a                                       # the answer carries the new version

    b = put(pg_app, f"/api/devis/{did}", DEVIS_BODY(client_id, qty=9), opened_by_b, role="MANAGER")
    assert b.status_code == 409, b.text
    body = b.json()
    assert body["code"] == "HTTP_409" and body["error"]["code"] == "VERSION_CONFLICT"
    assert body["error"]["current_version"] == a.json()["version"] and body["error"]["your_version"] == opened_by_b
    assert "modifié par quelqu'un d'autre" in body["error"]["error"]
    lines = pg_app.get(f"/api/devis/{did}").json()["lignes"]
    assert [float(l["quantite"]) for l in lines] == [5.0]                          # A's work is intact

    again = put(pg_app, f"/api/devis/{did}", DEVIS_BODY(client_id, qty=9), a.json()["version"], role="MANAGER")
    assert again.status_code == 200                                                # after reloading B can save


def test_a_client_that_sends_no_version_behaves_as_before(pg_app, client_id):
    did = new_devis(pg_app, client_id)
    assert put(pg_app, f"/api/devis/{did}", DEVIS_BODY(client_id, 2)).status_code == 200
    assert put(pg_app, f"/api/devis/{did}", DEVIS_BODY(client_id, 3)).status_code == 200


def test_if_match_formats(pg_app, client_id):
    did = new_devis(pg_app, client_id)
    for fmt in ('"{v}"', 'W/"{v}"', "{v}", "*"):
        v = version_of(pg_app, f"/api/devis/{did}")
        r = put(pg_app, f"/api/devis/{did}", DEVIS_BODY(client_id), fmt.format(v=v))
        assert r.status_code == 200, (fmt, r.text)
    for bad in ('"abc"', '"1.5"', '"-3"', '"12345678901"'):
        assert put(pg_app, f"/api/devis/{did}", DEVIS_BODY(client_id), bad).status_code == 400, bad


def test_a_stale_version_is_refused_before_any_other_rule(pg_app, client_id):
    did = new_devis(pg_app, client_id)
    stale = version_of(pg_app, f"/api/devis/{did}")
    pg_app.sql("UPDATE devis SET notes = 'someone else' WHERE id = %s", (did,))
    r = put(pg_app, f"/api/devis/{did}", {"client_id": client_id, "lignes": []}, stale)   # would also be a 400
    assert r.status_code == 409 and r.json()["error"]["code"] == "VERSION_CONFLICT"


def test_unknown_document_is_still_a_404(pg_app, client_id):
    assert put(pg_app, "/api/devis/99999999", DEVIS_BODY(client_id), 1).status_code == 404


# ── status changes ───────────────────────────────────────────────────────────────────────────

def test_status_change_with_a_stale_version_is_refused(pg_app, client_id):
    did = new_devis(pg_app, client_id)
    v = version_of(pg_app, f"/api/devis/{did}")
    pg_app.sql("UPDATE devis SET notes = 'edited meanwhile' WHERE id = %s", (did,))
    stale = put(pg_app, f"/api/devis/{did}/statut", {"statut": "ENVOYE"}, v)
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "VERSION_CONFLICT"
    fresh = put(pg_app, f"/api/devis/{did}/statut", {"statut": "ENVOYE"}, version_of(pg_app, f"/api/devis/{did}"))
    assert fresh.status_code == 200, fresh.text


def test_order_status_is_guarded_too(pg_app, client_id):
    did = new_devis(pg_app, client_id)
    for st in ("ENVOYE", "ACCEPTE"):
        assert put(pg_app, f"/api/devis/{did}/statut", {"statut": st}).status_code == 200
    r = pg_app.post(f"/api/devis/{did}/convert")
    assert r.status_code in (200, 201), r.text
    cmd = r.json().get("commande_id") or r.json().get("id")
    v = version_of(pg_app, f"/api/commandes-client/{cmd}")
    pg_app.sql("UPDATE commandes_client SET notes = 'x' WHERE id = %s", (cmd,))
    stale = put(pg_app, f"/api/commandes-client/{cmd}/statut", {"statut": "CONFIRMEE"}, v)
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "VERSION_CONFLICT"
    assert put(pg_app, f"/api/commandes-client/{cmd}/statut", {"statut": "CONFIRMEE"},
               version_of(pg_app, f"/api/commandes-client/{cmd}")).status_code == 200


def test_purchase_order_edit_and_status_are_guarded(pg_app):
    assert pg_app.post("/api/fournisseurs", {"nom": "Fournisseur Verrou"}).status_code in (200, 201)
    r = pg_app.post("/api/achats/bc", {"fournisseur": "Fournisseur Verrou", "lignes": [
        {"description": "Acier", "quantite": 3, "unite": "kg"}]})
    assert r.status_code == 201, r.text
    bc = r.json()["id"]
    v = version_of(pg_app, f"/api/achats/bc/{bc}")
    pg_app.sql("UPDATE bons_commande SET notes = 'changed' WHERE id = %s", (bc,))
    edit = put(pg_app, f"/api/achats/bc/{bc}", {"notes": "mine"}, v)
    assert edit.status_code == 409 and edit.json()["error"]["code"] == "VERSION_CONFLICT"
    status = put(pg_app, f"/api/achats/bc/{bc}/statut?statut=ENVOYE", None, v)
    assert status.status_code == 409
    ok = put(pg_app, f"/api/achats/bc/{bc}", {"notes": "mine"}, version_of(pg_app, f"/api/achats/bc/{bc}"))
    assert ok.status_code == 200, ok.text


# ── invoices and work orders ─────────────────────────────────────────────────────────────────

def test_invoice_status_is_guarded(pg_app):
    fid = pg_app.sql("INSERT INTO factures (numero, statut, montant_ttc, montant_paye) VALUES ('FAC-LOCK-1', 'BROUILLON', 100, 0) RETURNING id",
                     one=True)["id"]
    v = version_of(pg_app, f"/api/factures/{fid}")
    pg_app.sql("UPDATE factures SET notes = 'changed' WHERE id = %s", (fid,))
    r = put(pg_app, f"/api/factures/{fid}/statut", {"statut": "ENVOYEE"}, v)
    assert r.status_code == 409 and r.json()["error"]["code"] == "VERSION_CONFLICT"
    assert pg_app.sql("SELECT statut FROM factures WHERE id = %s", (fid,), one=True)["statut"] == "BROUILLON"


@pytest.fixture()
def work_order(pg_app):
    prod = pg_app.post("/api/produits", {"code": "P-LOCK", "nom": "Produit Verrou", "prix_vente_ht": 100})
    assert prod.status_code in (200, 201), prod.text
    pid = prod.json()["id"]
    oid = pg_app.sql("""INSERT INTO ordres_fabrication (numero, quantite, date_echeance, produit_id, statut, produit_prix_snapshot)
                        VALUES (%s, 5, CURRENT_DATE + 30, %s, 'DRAFT', 0)
                        RETURNING id""", (f"OF-LOCK-{pg_app.sql('SELECT COUNT(*) AS n FROM ordres_fabrication', one=True)['n']}", pid), one=True)["id"]
    return oid


def test_reading_an_old_work_order_gives_the_version_after_the_price_freeze(pg_app, work_order):
    """GET /api/of/{id} freezes a legacy price with an UPDATE: the version it returns must already include it."""
    r = pg_app.get(f"/api/of/{work_order}")
    assert r.status_code == 200, r.text
    in_db = pg_app.sql("SELECT version, produit_prix_snapshot FROM ordres_fabrication WHERE id = %s", (work_order,), one=True)
    assert float(in_db["produit_prix_snapshot"]) == 100.0                          # the freeze did run
    assert r.json()["version"] == in_db["version"]
    ok = put(pg_app, f"/api/of/{work_order}", {"priorite": "HAUTE"}, r.json()["version"])
    assert ok.status_code != 409, ok.text                                           # no false conflict right after reading


def test_work_order_edit_and_status_are_guarded(pg_app, work_order):
    v = pg_app.get(f"/api/of/{work_order}").json()["version"]
    pg_app.sql("UPDATE ordres_fabrication SET notes = 'changed by someone' WHERE id = %s", (work_order,))
    for path, body in ((f"/api/of/{work_order}", {"statut": "APPROVED"}),
                       (f"/api/of/{work_order}/full", {"produit_id": 1, "quantite": 5, "date_echeance": "2030-01-01"})):
        r = put(pg_app, path, body, v)
        assert r.status_code == 409 and r.json()["error"]["code"] == "VERSION_CONFLICT", (path, r.text)
    assert pg_app.sql("SELECT statut FROM ordres_fabrication WHERE id = %s", (work_order,), one=True)["statut"] == "DRAFT"
