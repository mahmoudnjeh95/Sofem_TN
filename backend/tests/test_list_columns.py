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


def test_devis_list_drops_only_the_notes(pg_app):
    c = pg_app.sql("INSERT INTO clients (nom, actif) VALUES ('Devis Col Client', TRUE) RETURNING id", one=True)
    pg_app.sql("""INSERT INTO devis (numero, client_id, client_nom, date_devis, date_validite, montant_ht, montant_ttc,
                                     statut, notes)
                  VALUES ('DEV-COLS-1', %s, 'Devis Col Client', CURRENT_DATE, CURRENT_DATE + 30, 100, 119,
                          'BROUILLON', %s)""", (c["id"], "N" * 5000))
    r = pg_app.get("/api/devis?limit=50&search=DEV-COLS-1")
    assert r.status_code == 200
    rows = [x for x in r.json() if x["numero"] == "DEV-COLS-1"]
    assert rows, r.text[:300]
    row = rows[0]
    assert "notes" not in row                                  # free text stays out of the list
    expected = {"id", "numero", "client_id", "client_nom", "client_name", "date_devis", "date_validite", "montant_ht",
                "montant_fodec", "taux_tva", "montant_tva", "timbre", "montant_ttc", "statut", "created_by",
                "created_at", "updated_at", "version"}
    assert expected <= set(row), expected - set(row)
    cols = {x["column_name"] for x in pg_app.sql(
        "SELECT column_name FROM information_schema.columns WHERE table_name='devis' AND table_schema='public'")}
    assert (cols - {"notes"}) <= set(row), (cols - {"notes"}) - set(row)   # a new devis column must join _DEVIS_LIST_COLS
    d = pg_app.get(f"/api/devis/{row['id']}").json()            # the detail (form / duplicate / PDF) keeps the notes
    assert d["notes"] == "N" * 5000


def test_bl_list_drops_notes_and_internal_columns(pg_app):
    c = pg_app.sql("INSERT INTO clients (nom, actif) VALUES ('BL Col Client', TRUE) RETURNING id", one=True)
    pg_app.sql("""INSERT INTO bons_livraison (numero, client_id, type_bl, date_livraison, destinataire, adresse, statut,
                                              notes, cancel_reason, cout_total, montant_ht, montant_ttc)
                  VALUES ('BL-COLS-1', %s, 'STOCK', CURRENT_DATE, 'Dest', 'Adr', 'DRAFT', %s, 'raison', 42, 100, 119)""",
               (c["id"], "N" * 3000))
    r = pg_app.get("/api/bl?limit=50&search=BL-COLS-1")
    assert r.status_code == 200
    rows = [x for x in r.json() if x["numero"] == "BL-COLS-1"]
    assert rows, r.text[:300]
    row = rows[0]
    for gone in ("notes", "cancel_reason", "cancelled_by", "cancelled_at", "cout_total", "valide_par",
                 "responsable_id", "parent_bl_id"):
        assert gone not in row, gone
    kept = {"id", "numero", "bl_numero", "type_bl", "statut", "client_id", "client_nom", "of_id", "of_numero",
            "commande_id", "commande_numero", "facture_id", "facture_numero", "produit_nom", "quantite",
            "quantite_livree", "date_livraison", "destinataire", "adresse", "montant_ht", "montant_tva",
            "montant_ttc", "client_email", "of_statut", "created_at"}
    assert kept <= set(row), kept - set(row)
    d = pg_app.get(f"/api/bl/{row['id']}/detail").json()       # the detail (edit form) keeps everything
    assert d["notes"] == "N" * 3000 and d["cancel_reason"] == "raison" and float(d["cout_total"]) == 42
