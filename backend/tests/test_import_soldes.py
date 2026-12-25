"""Unpaid customer invoices from the old books, imported from a spreadsheet; the refused rows come back with the reason."""
import io
import json

import openpyxl

from test_production_purchasing_fixes import ok

HEAD = ["Client", "Reste à payer TTC", "N° de facture", "Date de facture", "Échéance"]


def book(*rows):
    wb = openpyxl.Workbook()
    for r in rows:
        wb.active.append(r)
    for row in wb.active.iter_rows():
        for cell in row:
            if cell.data_type == "f":
                cell.data_type = "s"      # text that looks like a formula
    b = io.BytesIO()
    wb.save(b)
    return {"fichier": ("s.xlsx", b.getvalue())}


def send(a, what, files, role="ADMIN", **data):
    return a.client.post(f"/api/import/soldes_clients/{what}", headers=a.h(role), files=files, data=data)


def test_import_and_rejects(pg_app):
    a = pg_app
    c = ok(a.post("/api/clients", {"nom": "Reprise Alpha", "code": "RPA"}))["id"]
    code = a.sql("SELECT code FROM clients WHERE id=%s", (c,), one=True)["code"]
    f = book(HEAD, ["reprise alpha", "1 428,500", "F-118", "15/11/2025", "15/12/2025"], [code, 200, "F-119", None, None],
             ["Inconnu", 50, "=1+1", None, None], ["Reprise Alpha", 0, "F-120", None, None],
             ["Reprise Alpha", 10, "F-118", None, None], ["Reprise Alpha", 10, "F-121", "31/02/2025", None],
             ["Reprise Alpha", 10, "F-122", "01/01/2099", None])
    seen = ok(send(a, "analyser", f))
    assert [x["statut"] for x in seen["lignes"]] == ["CREER", "CREER"] + ["ERREUR"] * 5
    assert not a.sql("SELECT 1 FROM factures WHERE client_id=%s", (c,))                     # checking saves nothing
    r = ok(send(a, "importer", f))
    assert r["resume"] == {"crees": 2, "ignores": 0, "erreurs": 5}
    rows = a.sql("SELECT montant_ttc, montant_tva, statut, source, date_facture::text d, date_echeance::text e FROM factures WHERE client_id=%s ORDER BY id", (c,))
    assert (float(rows[0]["montant_ttc"]), float(rows[0]["montant_tva"]), rows[0]["statut"], rows[0]["source"], rows[0]["d"], rows[0]["e"]) \
        == (1428.5, 0, "ENVOYEE", "OUVERTURE", "2025-11-15", "2025-12-15")
    assert ok(send(a, "importer", f))["resume"] == {"crees": 0, "ignores": 2, "erreurs": 5}  # sent twice: nothing doubled
    back = send(a, "rejets", f, motifs=json.dumps(r["erreurs"]))
    assert back.status_code == 200, back.text
    ws = openpyxl.load_workbook(io.BytesIO(back.content)).active
    got = list(ws.iter_rows(values_only=True))
    assert got[0][1:] == tuple(HEAD) and len(got) == 6 and "introuvable" in got[1][0] and got[1][1] == "Inconnu"
    assert (ws["D2"].data_type, ws["D2"].value) == ("s", "=1+1")                                                         # never a formula
    assert send(a, "importer", f, role="FINANCE").status_code == 403
