"""Three-way match (PO / receipt / supplier invoice) on a purchase invoice."""
import pytest

from routes.achats.fa import match_line


def _l(**kw):
    base = dict(qte_commandee=10, prix_commande=5.0, qte_recue=10, qte_facturee=10, prix_facture=5.0)
    base.update(kw)
    return base


def test_match_line_verdicts():
    assert match_line(_l()) == "OK"
    assert match_line(_l(qte_facturee=12)) == "QTE"
    assert match_line(_l(qte_recue=8)) == "QTE"          # billed more than received
    assert match_line(_l(prix_facture=5.5)) == "PRIX"
    assert match_line(_l(prix_facture=5.5, qte_facturee=11)) == "QTE_PRIX"
    assert match_line(_l(qte_commandee=None)) == "SANS_BC"
    assert match_line(_l(prix_commande=None)) == "OK"    # no ordered price to compare with


def test_endpoint_flags_the_differences(pg_app):
    ids = {}
    ids["bc"] = pg_app.sql("INSERT INTO bons_commande (numero, fournisseur, statut) VALUES ('BC-T1','Fourn T','RECU_PARTIEL') RETURNING id", one=True)["id"]
    ids["l1"] = pg_app.sql("INSERT INTO bc_lignes (bc_id, description, quantite, prix_unitaire) VALUES (%s,'Vis',10,5) RETURNING id", (ids["bc"],), one=True)["id"]
    ids["l2"] = pg_app.sql("INSERT INTO bc_lignes (bc_id, description, quantite, prix_unitaire) VALUES (%s,'Ecrou',4,2) RETURNING id", (ids["bc"],), one=True)["id"]
    br = pg_app.sql("INSERT INTO bons_reception (numero, bc_id, statut, posted_to_stock) VALUES ('BR-T1',%s,'COMPLET',TRUE) RETURNING id", (ids["bc"],), one=True)["id"]
    pg_app.sql("INSERT INTO br_lignes (br_id, bc_ligne_id, quantite_commandee, quantite_recue) VALUES (%s,%s,10,10)", (br, ids["l1"]))
    pg_app.sql("INSERT INTO br_lignes (br_id, bc_ligne_id, quantite_commandee, quantite_recue) VALUES (%s,%s,4,3)", (br, ids["l2"]))
    fa = pg_app.sql("INSERT INTO factures_achat (numero, bc_id, fournisseur, statut, montant_ht, montant_ttc) VALUES ('FA-T1',%s,'Fourn T','EN_ATTENTE',0,0) RETURNING id", (ids["bc"],), one=True)["id"]
    pg_app.sql("INSERT INTO fa_lignes (fa_id, bc_ligne_id, description, quantite, prix_unitaire_snapshot, montant) VALUES (%s,%s,'Vis',10,5,50)", (fa, ids["l1"]))
    pg_app.sql("INSERT INTO fa_lignes (fa_id, bc_ligne_id, description, quantite, prix_unitaire_snapshot, montant) VALUES (%s,%s,'Ecrou',4,2.5,10)", (fa, ids["l2"]))
    pg_app.sql("INSERT INTO fa_lignes (fa_id, description, quantite, prix_unitaire_snapshot, montant) VALUES (%s,'Transport',1,20,20)", (fa,))
    r = pg_app.get(f"/api/achats/fa/{fa}/rapprochement", role="FINANCE")
    assert r.status_code == 200, r.text
    j = r.json()
    by = {l["description"]: l for l in j["lignes"]}
    assert by["Vis"]["statut"] == "OK"
    assert by["Ecrou"]["statut"] == "QTE_PRIX" and by["Ecrou"]["qte_recue"] == 3
    assert by["Transport"]["statut"] == "SANS_BC"
    assert j["ok"] is False and j["nb_ecarts"] == 2
    assert pg_app.get("/api/achats/fa/999999/rapprochement", role="FINANCE").status_code == 404
