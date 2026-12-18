"""List endpoints that stopped using SELECT * must keep every field a consumer reads."""

FACTURE_KEYS = {
    "id", "numero", "of_id", "client_id", "client_nom", "client_name", "date_facture", "date_echeance",
    "montant_ht", "montant_fodec", "taux_tva", "montant_tva", "timbre", "montant_ttc", "montant_paye",
    "reste_a_payer", "statut", "notes", "source", "montant_avoir", "montant_retenue", "montant_abandon",
    "regime_tva", "mention_fiscale", "efacture_soumise", "efacture_reference", "efacture_ttn_statut",
    "efacture_ttn_message", "of_numero", "commande_id", "commande_numero", "bl_numeros", "created_at",
}


def test_factures_list_drops_only_the_ttn_xml(pg_app):
    c = pg_app.sql("INSERT INTO clients (nom, actif) VALUES ('Col Client', TRUE) RETURNING id", one=True)
    pg_app.sql("""INSERT INTO factures (numero, client_id, client_nom, date_facture, montant_ht, montant_ttc, statut,
                                        efacture_ttn_xml, efacture_ttn_message)
                  VALUES ('FA-COLS-1', %s, 'Col Client', CURRENT_DATE, 100, 119, 'ENVOYEE', %s, 'ok')""",
               (c["id"], "<x>" + "A" * 5000 + "</x>"))
    r = pg_app.get("/api/factures?limit=50")
    assert r.status_code == 200
    rows = [x for x in r.json() if x["numero"] == "FA-COLS-1"]
    assert rows, r.text[:300]
    row = rows[0]
    assert "efacture_ttn_xml" not in row                      # the heavy signed file stays out of the list
    assert FACTURE_KEYS <= set(row), FACTURE_KEYS - set(row)
    assert row["efacture_ttn_message"] == "ok" and float(row["reste_a_payer"]) == 119

    # Every other column of the table is still returned (a new migration column must be added to _LIST_COLS)
    cols = {x["column_name"] for x in pg_app.sql(
        "SELECT column_name FROM information_schema.columns WHERE table_name='factures' AND table_schema='public'")}
    assert (cols - {"efacture_ttn_xml"}) <= set(row), (cols - {"efacture_ttn_xml"}) - set(row)
    # The single-invoice route still carries the file (PDF / QR need it)
    d = pg_app.get(f"/api/factures/{row['id']}").json()
    assert d.get("efacture_ttn_xml", "").startswith("<x>")
