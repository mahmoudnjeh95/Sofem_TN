"""The supplier's scanned invoice: counted in the list, removable by the finance desk, never through another invoice."""
import base64

from test_production_purchasing_fixes import ok

PDF = {"filename": "f.pdf", "content_type": "application/pdf", "file_data": base64.b64encode(b"%PDF-1.4 x").decode()}


def test_attach_list_remove(pg_app):
    a = pg_app
    ids = [a.sql("INSERT INTO factures_achat (numero, fournisseur, montant_ht, montant_ttc, statut, source) "
                 "VALUES (%s,'Scan SA',10,11.9,'RECUE','BR') RETURNING id", (n,), one=True)["id"] for n in ("FA-SCAN-1", "FA-SCAN-2")]
    try:
        fid = ok(a.post(f"/api/achats/fa/{ids[0]}/files", PDF))["id"]
        n = {f["id"]: f["nb_fichiers"] for f in ok(a.get("/api/achats/fa"))}
        assert (n[ids[0]], n[ids[1]]) == (1, 0)
        rm = lambda fa, role="FINANCE": a.client.delete(f"/api/achats/fa/{fa}/files/{fid}", headers=a.h(role))
        assert rm(ids[1]).status_code == 404                       # another invoice's file
        assert rm(ids[0]).status_code == 200
        assert ok(a.get(f"/api/achats/fa/{ids[0]}/files")) == []
        assert a.sql("SELECT 1 FROM audit_log WHERE entity_type='FA_FICHIER' AND entity_id=%s", (ids[0],))
    finally:
        a.sql("DELETE FROM factures_achat WHERE id = ANY(%s)", (ids,))
