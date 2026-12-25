"""A customer's transfer recorded straight from the bank statement line, and matched with it."""
import datetime

from test_production_purchasing_fixes import ok

DAY = (datetime.date.today() - datetime.timedelta(days=3)).isoformat()


def no(r, status, words):
    assert r.status_code == status and words in r.text, r.text


def test_payment_from_a_line(pg_app):
    a = pg_app
    bank = a.sql("INSERT INTO comptes_tresorerie (code, nom, type, date_ouverture) VALUES ('RCP','Banque RCP','BANQUE','2020-01-01') RETURNING id", one=True)["id"]
    cid = ok(a.post("/api/clients", {"nom": "Société Zitounet Carthage SARL"}))["id"]
    other = ok(a.post("/api/clients", {"nom": "Oued Metal"}))["id"]

    def inv(client, num, amount):
        return a.sql("INSERT INTO factures (numero, client_id, statut, date_facture, montant_ttc, montant_paye) "
                     "VALUES (%s,%s,'ENVOYEE',%s,%s,0) RETURNING id", (num, client, DAY, amount), one=True)["id"]
    f1, f2, f3 = inv(cid, "FAC-RCP-0012", 730.125), inv(cid, "FAC-RCP-00123", 5000), inv(other, "FAC-RCP-0077", 730.125)
    body = {"lignes": [{"date": DAY, "libelle": "VIR ZITOUNET CARTHAGE", "montant": 730.125},
                       {"date": DAY, "libelle": "VIREMENT FAC RCP 0012", "montant": 1000},
                       {"date": DAY, "libelle": "FRAIS TENUE", "montant": -12.5}]}
    r = ok(a.post(f"/api/tresorerie/comptes/{bank}/releve-import", body))
    line = {x["libelle"]: x["id"] for x in r["lignes_non_rapprochees"]}
    by_name, by_num, fee = (line[x["libelle"]] for x in body["lignes"])
    hints = lambda i: ok(a.get(f"/api/tresorerie/releve-lignes/{i}/pistes", "FINANCE"))
    got = hints(by_name)["clients"]
    assert (got[0]["client_id"], got[0]["motif"], got[0]["factures"]) == (cid, "NOM", [f1])
    assert [(c["client_id"], c["motif"]) for c in got if c["client_id"] == other] == [(other, "MONTANT")]
    assert [(c["client_id"], c["factures"]) for c in hints(by_num)["clients"]] == [(cid, [f1])]      # 0012 is not 00123
    assert hints(fee) == {"clients": [], "en_attente": []}

    pay = lambda i, **k: a.post(f"/api/tresorerie/releve-lignes/{i}/encaisser", {"client_id": cid, **k}, "FINANCE")
    no(pay(fee), 400, "débit")
    no(pay(by_name, affectations=[{"facture_id": f3, "montant_affecte": 730.125}]), 400, "autre client")
    assert not a.sql("SELECT 1 FROM encaissements WHERE client_id=%s", (cid,))                       # nothing half done
    p = ok(pay(by_name, affectations=[{"facture_id": f1, "montant_affecte": 730.125}]))
    e = a.sql("SELECT methode, statut, compte_id, date_paiement::text d, montant FROM encaissements WHERE id=%s", (p["id"],), one=True)
    assert (e["methode"], e["statut"], e["compte_id"], e["d"], float(e["montant"])) == ("VIREMENT", "RECU", bank, DAY, 730.125)
    assert a.sql("SELECT statut FROM factures WHERE id=%s", (f1,), one=True)["statut"] == "PAYEE"
    m = a.sql("SELECT rapproche, compte_id FROM mouvements_tresorerie WHERE source_type='ENC' AND source_id=%s", (p["id"],))
    assert [(x["rapproche"], x["compte_id"]) for x in m] == [(True, bank)]
    no(pay(by_name), 409, "déjà rapprochée")                                                  # never twice
    assert ok(pay(by_num))["montant_avance"] == 1000


def test_a_waiting_cheque_of_the_same_amount_is_pointed_out(pg_app):
    a = pg_app
    bank = a.sql("INSERT INTO comptes_tresorerie (code, nom, type, date_ouverture) VALUES ('RCQ','Banque RCQ','BANQUE','2020-01-01') RETURNING id", one=True)["id"]
    cid = ok(a.post("/api/clients", {"nom": "Cheque Attente RCQ"}))["id"]
    ok(a.post("/api/encaissements", {"methode": "CHEQUE", "montant": 641.377, "client_id": cid, "date_paiement": DAY, "reference": "CH-RCQ", "date_echeance": DAY}))
    r = ok(a.post(f"/api/tresorerie/comptes/{bank}/releve-import", {"lignes": [{"date": DAY, "libelle": "REMISE CHQ", "montant": 641.377}]}))
    got = ok(a.get(f"/api/tresorerie/releve-lignes/{r['lignes_non_rapprochees'][0]['id']}/pistes"))
    assert [(x["reference"], x["client"]) for x in got["en_attente"]] == [("CH-RCQ", "Cheque Attente RCQ")]
