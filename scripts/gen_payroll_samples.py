"""Sample payroll documents (spec phase 1) for review, on a THROWAWAY database.

    python scripts/gen_payroll_samples.py [output dir, default docs/payroll/samples]

An embedded PostgreSQL (pgserver) in a temp dir, schema built by the migrations only, deleted afterwards.
Every employee is fictitious (names "EXEMPLE …", made-up identity, CNSS and bank numbers); the company is
the application's default company settings. Never touches Neon/production.
"""
import os
import sys
import tempfile
from datetime import date

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BACKEND = os.path.join(ROOT, "backend")
OUT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, "docs", "payroll", "samples")
sys.path.insert(0, BACKEND)
os.chdir(BACKEND)

import pgserver  # noqa: E402

tmp = tempfile.mkdtemp(prefix="sofem_samples_")
srv = pgserver.get_server(tmp, cleanup_mode="delete")
os.environ["DATABASE_URL"] = srv.get_uri()
os.environ.setdefault("SECRET_KEY", "samples-only-not-a-real-secret")
os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1,testserver"

import psycopg2  # noqa: E402

PERIODE = "2026-11"
TODAY = date(2026, 12, 18)
EMPLOYES = [   # fictitious
    {"nom": "EXEMPLE", "prenom": "Salarié A", "poste": "Soudeur", "cin": "00000001", "cnss": "1111111111",
     "rib": "07012345678901234520", "banque_code": "AMEN", "salaire_base": 1500, "chef_famille": True,
     "categorie": "B", "echelon": "3", "type_contrat": "CDI", "centre_cout": "Atelier", "sexe": "M",
     "enfants": [{"prenom": "Enfant 1", "date_naissance": "2015-03-01"}, {"prenom": "Enfant 2", "date_naissance": "2018-09-15"}]},
    {"nom": "EXEMPLE", "prenom": "Salariée B", "poste": "Comptable", "cin": "00000002", "cnss": "2222222222",
     "rib": "08012345678901234599", "banque_code": "BIAT", "salaire_base": 2300, "categorie": "A", "echelon": "2",
     "type_contrat": "CDD", "date_fin_contrat": "2027-06-30", "centre_cout": "Administration", "sexe": "F"},
    {"nom": "EXEMPLE", "prenom": "Salarié C", "poste": "Magasinier", "type_piece": "PASSEPORT", "numero_piece": "XX000003",
     "cnss": "3333333333", "salaire_base": 1000, "mode_paiement": "ESPECES", "categorie": "C", "echelon": "1",
     "type_contrat": "CDI", "centre_cout": "Magasin", "sexe": "M"},
]


def run():
    from fastapi.testclient import TestClient
    import auth
    import main

    def sql(q, p=None, one=False):
        cn = psycopg2.connect(os.environ["DATABASE_URL"])
        cn.autocommit = True
        try:
            cu = cn.cursor()
            cu.execute(q, p)
            if cu.description:
                rows = cu.fetchall()
                return rows[0] if one and rows else (None if one else rows)
        finally:
            cn.close()

    from payroll import clock
    clock.set_today(TODAY)   # the documents are dated as on the day of the accountant's review
    with TestClient(main.app, raise_server_exceptions=True, base_url="http://localhost") as c:
        uid = sql("INSERT INTO users (username, nom, prenom, role, actif) VALUES ('samples_admin','Exemple','Admin','ADMIN',TRUE) RETURNING id", one=True)[0]
        tok = auth.create_token(uid, "ADMIN", "Exemple", "Admin", mfa_verified=True)
        h = {"Authorization": f"Bearer {tok}"}
        post = lambda p, b: c.post(p, json=b, headers=h)
        get = lambda p: c.get(p, headers=h)

        def ok(r, *codes):
            assert r.status_code in (codes or (200, 201)), f"{r.request.url} → {r.status_code} {r.text[:300]}"
            return r

        for cle, val in (("employeur_cnss_numero", "12345678-12"), ("employeur_cnss_code_exploitation", "001"),
                         ("paie_convention_collective", "Convention collective (exemple)"),
                         ("fiche_mention_bas", "Bulletin à conserver sans limitation de durée"),
                         ("paie_signataire_nom", "EXEMPLE Gérant"), ("paie_signataire_qualite", "gérant"),
                         ("paie_signataires_virement", "EXEMPLE Gérant;EXEMPLE Directeur financier")):
            r = post("/api/parametres-financiers", {"cle": cle, "valeur": val, "source": "Exemple"})
            if r.status_code == 400 and "Date d'effet" in r.text:     # dated setting: in force since the start of the year
                r = post("/api/parametres-financiers", {"cle": cle, "valeur": val, "source": "Exemple", "date_effet": "2026-01-01"})
            ok(r, 201)
        ids = []
        for e in EMPLOYES:
            e = dict(e)
            code = e.pop("banque_code", None)
            if code:   # the bank is chosen in Paramètres financiers › Banques
                e["banque_id"] = sql("SELECT id FROM banques WHERE code=%s", (code,), one=True)[0]
            ids.append(ok(post("/api/paie/employes", {"date_embauche": "2021-02-01", "mode_paiement": "VIREMENT", **e})).json()["id"])
        # September and October paid (cumuls, salary average), November: one validated, one paid, one draft
        for per, pay in (("2026-09", "2026-09-30"), ("2026-10", "2026-10-31")):
            ok(post("/api/paie/salaires/preparer", {"periode": per, "date_paiement_prevue": pay}))
            sl = [r[0] for r in sql("SELECT id FROM salaires WHERE periode=%s AND statut='BROUILLON'", (per,))]
            ok(post("/api/paie/salaires/valider", {"ids": sl}))
            ok(post("/api/paie/salaires/payer", {"ids": sl, "date_paiement": pay}))
        ok(post("/api/paie/salaires/preparer", {"periode": PERIODE, "date_paiement_prevue": "2026-11-30"}))
        sal = {r[1]: r[0] for r in sql("SELECT id, employe_id FROM salaires WHERE periode=%s", (PERIODE,))}
        a, b, cc = (sal[i] for i in ids)
        ok(c.put(f"/api/paie/salaires/{a}", json={"primes": 150, "hs_heures": 6}, headers=h))
        ok(post("/api/paie/salaires/valider", {"ids": [a, b]}))
        ok(post("/api/paie/salaires/payer", {"ids": [b], "date_paiement": "2026-11-30"}))

        os.makedirs(OUT, exist_ok=True)

        def save(name, r):
            ok(r)
            assert r.content[:4] in (b"%PDF",), name
            with open(os.path.join(OUT, name), "wb") as f:
                f.write(r.content)
            print("  wrote", name, len(r.content), "bytes")

        save("fiche-paie-v2-brouillon.pdf", get(f"/api/paie/salaires/{cc}/fiche"))
        save("fiche-paie-v2-payee.pdf", get(f"/api/paie/salaires/{b}/fiche"))
        save("fiche-paie-v2-validee-fr-ar.pdf", get(f"/api/paie/salaires/{a}/fiche?lang=FR_AR"))
        save("fiches-impression-groupee.pdf", get(f"/api/paie/salaires/fiches.pdf?periode={PERIODE}&brouillons=1"))
        save("livre-de-paie-mensuel.pdf", get(f"/api/paie/livre?periode={PERIODE}"))
        save("livre-de-paie-annuel.pdf", get("/api/paie/livre?annee=2026"))
        save("etat-mensuel-de-paie.pdf", get(f"/api/paie/recap?periode={PERIODE}"))
        bank = sql("SELECT id FROM comptes_tresorerie WHERE type='BANQUE' AND actif ORDER BY id LIMIT 1", one=True)[0]
        sql("UPDATE comptes_tresorerie SET rib='99000000000000000000', banque_id=(SELECT id FROM banques ORDER BY id LIMIT 1) WHERE id=%s", (bank,))
        o = ok(post("/api/paie/virements", {"periode": PERIODE, "compte_id": bank, "date_execution": TODAY.isoformat()})).json()
        save("ordre-de-virement.pdf", get(f"/api/paie/virements/{o['id']}/lettre.pdf"))
        at = ok(post("/api/paie/attestations", {"type": "ATTESTATION_TRAVAIL", "employe_id": ids[1], "mention_contrat": True,
                                                 "objet": "Dossier administratif"})).json()
        save("attestation-de-travail.pdf", get(f"/api/paie/attestations/{at['id']}/pdf"))
        at = ok(post("/api/paie/attestations", {"type": "ATTESTATION_SALAIRE", "employe_id": ids[0], "nb_mois": 2})).json()
        save("attestation-de-salaire.pdf", get(f"/api/paie/attestations/{at['id']}/pdf"))
        sql("UPDATE employes SET date_sortie='2026-11-30', motif_sortie='DEMISSION' WHERE id=%s", (ids[2],))
        at = ok(post("/api/paie/attestations", {"type": "CERTIFICAT_TRAVAIL", "employe_id": ids[2]})).json()
        save("certificat-de-travail.pdf", get(f"/api/paie/attestations/{at['id']}/pdf"))


if __name__ == "__main__":
    try:
        run()
    finally:
        try:
            srv.cleanup()
        except Exception:
            pass
