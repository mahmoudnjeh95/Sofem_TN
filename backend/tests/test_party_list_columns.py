"""GET /api/clients and /api/fournisseurs lists drop the free text / JSON; the detail routes return everything."""
import json


def _as(pg_app, role):
    """Token of a user with another role (the fixture only provides ADMIN / MANAGER / FINANCE)."""
    import auth
    if role not in pg_app.tokens:
        r = pg_app.sql("""INSERT INTO users (username, nom, prenom, role, actif) VALUES (%s, %s, 'Test', %s, TRUE)
                          RETURNING id""", (f"pytest_{role.lower()}_party", role.title(), role), one=True)
        pg_app.tokens[role] = auth.create_token(r["id"], role, role.title(), "Test", mfa_verified=True)
    return role


def _cols(pg_app, table):
    return {x["column_name"] for x in pg_app.sql(
        "SELECT column_name FROM information_schema.columns WHERE table_name=%s AND table_schema='public'", (table,))}


def test_clients_list_drops_notes_and_params_detail_keeps_them(pg_app):
    c = pg_app.sql("""INSERT INTO clients (nom, actif, notes, parametres_custom, contact, regime_tva)
                      VALUES ('PartyCol Client', TRUE, %s, %s, 'Contact X', 'ASSUJETTI') RETURNING id""",
                   ("N" * 3000, json.dumps({"a": "1", "b": "2"})), one=True)
    rows = [x for x in pg_app.get("/api/clients").json() if x["id"] == c["id"]]
    assert rows
    row = rows[0]
    assert "notes" not in row and "parametres_custom" not in row
    assert row["nb_parametres"] == 2                      # the legacy "2p" badge still has what it needs
    kept = {"id", "code", "nom", "contact", "matricule_fiscal", "adresse", "ville", "pays", "telephone", "email",
            "mode_reglement", "delai_paiement_jours", "plafond_credit", "soumis_retenue", "actif", "alerte_paiement",
            "alerte_paiement_motif", "regime_tva", "attestation_numero", "attestation_date_fin", "taux_retenue",
            "retenue_tva", "compte_comptable", "tva_defaut", "modele_facture_id"}
    assert kept <= set(row), kept - set(row)
    # every other column is still returned (a new column must join _LIST_COLS)
    assert (_cols(pg_app, "clients") - {"notes", "parametres_custom"}) <= set(row)
    d = pg_app.get(f"/api/clients/{c['id']}").json()
    assert d["notes"] == "N" * 3000 and d["parametres_custom"] == {"a": "1", "b": "2"} and d["contact"] == "Contact X"
    assert _cols(pg_app, "clients") <= set(d)
    # inactive customers: same shape
    pg_app.sql("UPDATE clients SET actif=FALSE WHERE id=%s", (c["id"],))
    r2 = [x for x in pg_app.get("/api/clients?show_inactive=true").json() if x["id"] == c["id"]][0]
    assert "notes" not in r2 and r2["nb_parametres"] == 2


def test_clients_detail_roles(pg_app):
    c = pg_app.sql("INSERT INTO clients (nom, actif) VALUES ('PartyCol Roles', TRUE) RETURNING id", one=True)
    for role in ("ADMIN", "MANAGER", "FINANCE"):
        assert pg_app.get(f"/api/clients/{c['id']}", role=role).status_code == 200, role
    for role in ("SUPERVISOR", "WAREHOUSE_MANAGER", "CHEF_ATELIER"):
        assert pg_app.get(f"/api/clients/{c['id']}", role=_as(pg_app, role)).status_code == 403, role
    assert pg_app.get("/api/clients/99999999").status_code == 404


def test_fournisseurs_list_drops_notes_and_params_detail_keeps_them(pg_app):
    f = pg_app.sql("""INSERT INTO fournisseurs (code, nom, notes, parametres_custom, contact)
                      VALUES ('FOURN-PCOL', 'PartyCol Fourn', %s, %s, 'Contact F') RETURNING id""",
                   ("M" * 3000, json.dumps({"k": "v"})), one=True)
    rows = [x for x in pg_app.get("/api/fournisseurs").json() if x["id"] == f["id"]]
    assert rows
    row = rows[0]
    assert "notes" not in row and "parametres_custom" not in row
    assert row["nb_parametres"] == 1
    kept = {"id", "code", "nom", "contact", "telephone", "email", "adresse", "ville", "matricule_fiscal", "statut",
            "mode_reglement", "delai_paiement_jours", "tva_defaut", "soumis_retenue", "taux_retenue", "nature_retenue",
            "actif"}
    assert kept <= set(row), kept - set(row)
    assert (_cols(pg_app, "fournisseurs") - {"notes", "parametres_custom"}) <= set(row)
    d = pg_app.get(f"/api/fournisseurs/{f['id']}").json()
    assert d["notes"] == "M" * 3000 and d["parametres_custom"] == {"k": "v"} and d["contact"] == "Contact F"
    assert _cols(pg_app, "fournisseurs") <= set(d)


def test_fournisseurs_detail_roles(pg_app):
    f = pg_app.sql("INSERT INTO fournisseurs (code, nom) VALUES ('FOURN-PROL', 'PartyCol Roles F') RETURNING id", one=True)
    for role in ("ADMIN", "MANAGER", "FINANCE"):
        assert pg_app.get(f"/api/fournisseurs/{f['id']}", role=role).status_code == 200, role
    assert pg_app.get(f"/api/fournisseurs/{f['id']}", role=_as(pg_app, "WAREHOUSE_MANAGER")).status_code == 200
    for role in ("SUPERVISOR", "CHEF_ATELIER"):
        assert pg_app.get(f"/api/fournisseurs/{f['id']}", role=_as(pg_app, role)).status_code == 403, role
    assert pg_app.get("/api/fournisseurs/99999999").status_code == 404
