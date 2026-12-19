"""GET /api/commandes-client filters / counts / pages on the derived status in SQL.

The old implementation (full list built in Python, then filtered with `_attach_statuses`) is kept below as the ORACLE:
every derived state is built in the database and the SQL result must equal the oracle for every status value."""
import pytest

STATUSES = ["ANNULEE", "CONFIRMEE", "EN_PRODUCTION", "PARTIELLEMENT_LIVREE", "LIVREE", "FACTUREE", "PAYEE",
            "NON_PRODUIT", "PARTIELLEMENT_LIVRE", "LIVRE", "NON_FACTURE", "PARTIELLEMENT_FACTURE", "FACTURE",
            "NON_PAYE", "PARTIELLEMENT_PAYE", "PAYE", "BROUILLON", "CONFIRME", "nope"]


def old_filter(rows, statut):
    """The previous Python filter, verbatim."""
    s = statut.upper()
    return [r for r in rows if s in (r.get("statut_global"), r.get("statut_production"),
                                     r.get("statut_facturation"), r.get("statut_paiement"), r.get("statut"))]


@pytest.fixture(scope="module")
def orders(pg_app):
    db = pg_app.sql
    tag = "CST"
    n = [0]

    def cmd(label, qty=10, statut="CONFIRMEE"):
        n[0] += 1
        c = db("INSERT INTO commandes_client (numero, client_nom, date_commande, statut) VALUES (%s,'Derived',"
               "CURRENT_DATE + %s, %s) RETURNING id", (f"{tag}-{label}", n[0], statut), one=True)["id"]
        line = None
        if qty:
            line = db("INSERT INTO commande_client_lignes (commande_id, designation, quantite) VALUES (%s,'L',%s) "
                      "RETURNING id", (c, qty), one=True)["id"]
        return c, line

    def of(c, statut="IN_PROGRESS", qty=10):
        return db("INSERT INTO ordres_fabrication (numero, quantite, date_echeance, statut, commande_id) VALUES "
                  "(%s,%s,CURRENT_DATE,%s,%s) RETURNING id", (f"OF-{tag}-{c}-{statut[:3]}", qty, statut, c), one=True)["id"]

    def bl(of_id, statut, qlivree=None, c=None, type_bl=None):
        return db("INSERT INTO bons_livraison (numero, of_id, commande_id, statut, quantite_livree, type_bl, date_livraison)"
                  " VALUES (%s,%s,%s,%s,%s,COALESCE(%s,'OF'),CURRENT_DATE) RETURNING id",
                  (f"BL-{tag}-{c}-{statut[:6]}", of_id, c, statut, qlivree, type_bl), one=True)["id"]

    def fac(label, ttc, paye, of_id=None, statut="ENVOYEE"):
        return db("INSERT INTO factures (numero, of_id, statut, montant_ttc, montant_paye, date_facture) VALUES "
                  "(%s,%s,%s,%s,%s,CURRENT_DATE) RETURNING id", (f"FA-{tag}-{label}", of_id, statut, ttc, paye),
                  one=True)["id"]

    cmd("NOLINES", qty=0)                                   # total = 0
    cmd("PLAIN")                                            # nothing linked
    c, _ = cmd("ANNUL", statut="ANNULEE"); of(c)
    c, _ = cmd("PROD"); of(c)
    c, _ = cmd("CANCELOF"); of(c, "CANCELLED")
    c, _ = cmd("PARTL"); o = of(c, "COMPLETED"); bl(o, "LIVRE_PARTIEL", 4, c)
    c, _ = cmd("LIV"); o = of(c, "COMPLETED"); bl(o, "LIVRE", 10, c)
    c, _ = cmd("LIVNULLQ"); o = of(c, "COMPLETED"); bl(o, "LIVRE", None, c)      # falls back to bl.quantite / of qty
    c, _ = cmd("FACT0"); o = of(c, "COMPLETED"); bl(o, "LIVRE", 10, c); fac("F0", 100, 0, o)
    c, _ = cmd("FACT40"); o = of(c, "COMPLETED"); bl(o, "LIVRE", 10, c); fac("F40", 100, 40, o)
    c, _ = cmd("FACT100"); o = of(c, "COMPLETED"); bl(o, "LIVRE", 10, c); fac("F100", 100, 100, o)
    c, _ = cmd("FACTCANC"); o = of(c, "COMPLETED"); bl(o, "LIVRE", 10, c); fac("FC", 100, 100, o, "ANNULEE")
    c, _ = cmd("PRODPAID"); o = of(c); fac("FPP", 50, 50, o)                    # invoiced+paid but not delivered
    # service line invoiced through facture_lignes.commande_ligne_id
    c, line = cmd("SVC")
    f = fac("FSVC", 200, 0)
    db("INSERT INTO facture_lignes (facture_id, designation, quantite, montant_ttc, commande_ligne_id) VALUES "
       "(%s,'S',10,200,%s)", (f, line))
    # stock sale: delivered through bl_lignes, partially invoiced + partially paid
    c, _ = cmd("STOCK")
    b = bl(None, "LIVRE", None, c, "STOCK")
    db("INSERT INTO bl_lignes (bl_id, designation, quantite_livree) VALUES (%s,'S',10)", (b,))
    f = fac("FSTK", 100, 30)
    db("INSERT INTO facture_lignes (facture_id, designation, quantite, montant_ttc, bl_id) VALUES (%s,'S',4,40,%s)",
       (f, b))
    return pg_app


def _all(app, **params):
    qs = "&".join(f"{k}={v}" for k, v in params.items())
    r = app.get(f"/api/commandes-client?{qs}")
    assert r.status_code == 200, r.text[:300]
    return r


def test_every_derived_state_is_built(orders):
    seen = {r["statut_global"] for r in _all(orders).json() if r["numero"].startswith("CST-")}
    assert {"ANNULEE", "CONFIRMEE", "EN_PRODUCTION", "PARTIELLEMENT_LIVREE", "LIVREE", "FACTUREE", "PAYEE"} <= seen, seen
    mine = [r for r in _all(orders).json() if r["numero"].startswith("CST-")]
    assert {"PARTIELLEMENT_FACTURE", "FACTURE", "NON_FACTURE"} <= {r["statut_facturation"] for r in mine}
    assert {"PARTIELLEMENT_PAYE", "PAYE", "NON_PAYE"} <= {r["statut_paiement"] for r in mine}


@pytest.mark.parametrize("statut", STATUSES + [s.lower() for s in STATUSES[:3]])
def test_sql_filter_equals_python_oracle(orders, statut):
    everything = _all(orders).json()                        # unfiltered: derived in Python by _attach_statuses
    expected = old_filter(everything, statut)
    r = _all(orders, statut=statut)
    assert [x["id"] for x in r.json()] == [x["id"] for x in expected]
    assert r.json() == expected                             # identical payload, field for field
    assert int(r.headers["X-Total-Count"]) == len(expected)


@pytest.mark.parametrize("statut", ["LIVREE", "FACTURE", "NON_PAYE", ""])
@pytest.mark.parametrize("sort,dir", [(None, "desc"), ("numero", "asc"), ("ttc", "desc")])
def test_pages_are_slices_of_the_filtered_list(orders, statut, sort, dir):
    base = {"dir": dir, **({"sort": sort} if sort else {}), **({"statut": statut} if statut else {})}
    full = _all(orders, **base)
    total = int(full.headers["X-Total-Count"])
    assert total == len(full.json())
    ids = [x["id"] for x in full.json()]
    got = []
    for off in range(0, total, 3):
        p = _all(orders, limit=3, offset=off, **base)
        assert int(p.headers["X-Total-Count"]) == total
        got += [x["id"] for x in p.json()]
    assert got == ids
