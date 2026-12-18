"""Screenshots of the Finance user guide — payroll and financial parameters — on a THROWAWAY database.

    python scripts/gen_guide_screenshots.py [output dir, default docs/departments/finance/images]

Needs: the built React app (``cd frontend-v2 && npm run build``, served by the backend under /app), pgserver and
Playwright with its Chromium already installed (this script never installs a browser).

An embedded PostgreSQL (pgserver) in a temp dir, schema built by backend/migrate.py, deleted afterwards. Every
person, amount and number is fictitious (names "EXEMPLE …", made-up identity, CNSS and bank numbers). The real
backend runs in this process (uvicorn) and the payroll clock is pinned to 18/12/2026 so the figures are the
same on every run. Viewport 1440×900, device scale factor 2. Never touches Neon/production.
"""
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
from datetime import date

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BACKEND = os.path.join(ROOT, "backend")
OUT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, "docs", "departments", "finance", "images")
sys.path.insert(0, BACKEND)
os.chdir(BACKEND)

import pgserver  # noqa: E402

TODAY = date(2026, 12, 18)
tmp = tempfile.mkdtemp(prefix="sofem_guide_")
srv = pgserver.get_server(tmp, cleanup_mode="delete")
os.environ["DATABASE_URL"] = srv.get_uri()
os.environ.setdefault("SECRET_KEY", "guide-screenshots-only-not-a-real-secret")
os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1,testserver"

import psycopg2  # noqa: E402

EMPLOYES = [   # fictitious
    {"nom": "EXEMPLE", "prenom": "Salarié A", "poste": "Soudeur", "numero_piece": "00000001", "cnss": "1111111111",
     "rib": "07012345678901234520", "bank": "AMEN", "salaire_base": 1500, "chef_famille": True, "regime_horaire": "48",
     "categorie": "B", "echelon": "3", "type_contrat": "CDI", "centre_cout": "Atelier", "sexe": "M", "situation_familiale": "MARIE",
     "enfants": [{"prenom": "Enfant 1", "date_naissance": "2015-03-01"}, {"prenom": "Enfant 2", "date_naissance": "2018-09-15"}]},
    {"nom": "EXEMPLE", "prenom": "Salariée B", "poste": "Comptable", "numero_piece": "00000002", "cnss": "2222222222",
     "rib": "08012345678901234599", "bank": "BIAT", "salaire_base": 2300, "regime_horaire": "40", "categorie": "A", "echelon": "2",
     "type_contrat": "CDD", "date_fin_contrat": "2027-06-30", "centre_cout": "Administration", "sexe": "F"},
    {"nom": "EXEMPLE", "prenom": "Salarié C", "poste": "Magasinier", "type_piece": "PASSEPORT", "numero_piece": "XX000003",
     "cnss": "3333333333", "salaire_base": 1000, "mode_paiement": "ESPECES", "regime_horaire": "48", "categorie": "C",
     "echelon": "1", "type_contrat": "CDI", "centre_cout": "Magasin", "sexe": "M"},
    {"nom": "EXEMPLE", "prenom": "Salarié D", "poste": "Tourneur", "numero_piece": "00000004", "cnss": "4444444444",
     "rib": "10012345678901234511", "bank": "STB", "salaire_base": 1250, "categorie": "B", "echelon": "1", "type_contrat": "CDI",
     "centre_cout": "Atelier", "sexe": "M"},
]
PARAMS = (("employeur_cnss_numero", "12345678-12"), ("paie_convention_collective", "Convention collective (exemple)"),
          ("fiche_mention_bas", "Bulletin à conserver sans limitation de durée"),
          ("paie_signataire_nom", "EXEMPLE Gérant"), ("paie_signataire_qualite", "gérant"),
          ("paie_signataires_virement", "EXEMPLE Gérant;EXEMPLE Directeur financier"))
# left empty on purpose so the "Configuration de la paie" checklist has something to show:
# code d'exploitation CNSS, lieu d'édition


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


def migrate():
    r = subprocess.run([sys.executable, os.path.join(BACKEND, "migrate.py")], capture_output=True, text=True,
                       env=dict(os.environ))
    assert r.returncode == 0, r.stderr[-2000:]


def start_server():
    import uvicorn
    import main
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    server = uvicorn.Server(uvicorn.Config(main.app, host="127.0.0.1", port=port, log_level="warning"))
    threading.Thread(target=server.run, daemon=True).start()
    for _ in range(200):
        if server.started:
            break
        time.sleep(0.1)
    return server, f"http://127.0.0.1:{port}"


def user(username, role, prenom, nom):
    import auth
    uid = sql("""INSERT INTO users (username, nom, prenom, role, actif) VALUES (%s,%s,%s,%s,TRUE)
                 ON CONFLICT (username) DO UPDATE SET role=EXCLUDED.role RETURNING id""", (username, nom, prenom, role), one=True)[0]
    return {"token": auth.create_token(uid, role, nom, prenom, mfa_verified=True), "role": role, "nom": nom, "prenom": prenom,
            "username": username}


def seed(base, admin):
    import httpx
    c = httpx.Client(base_url=base, headers={"Authorization": f"Bearer {admin['token']}"}, timeout=60)

    def ok(r, *codes):
        assert r.status_code in (codes or (200, 201)), f"{r.request.url} → {r.status_code} {r.text[:300]}"
        return r
    post = lambda p, b: ok(c.post(p, json=b))

    for cle, val in PARAMS:
        r = c.post("/api/parametres-financiers", json={"cle": cle, "valeur": val, "source": "Exemple"})
        if r.status_code == 400 and "Date d'effet" in r.text:
            r = c.post("/api/parametres-financiers", json={"cle": cle, "valeur": val, "source": "Exemple", "date_effet": "2026-01-01"})
        ok(r, 201)
    bank_acc = sql("SELECT id FROM comptes_tresorerie WHERE type='BANQUE' AND actif ORDER BY id LIMIT 1", one=True)[0]
    sql("""UPDATE comptes_tresorerie SET rib='07099900000000000077', nom='Banque principale (exemple)',
           banque_id=(SELECT id FROM banques WHERE code='AMEN') WHERE id=%s""", (bank_acc,))
    ok(c.post("/api/parametres-financiers", json={"cle": "paie_compte_virement_id", "valeur": str(bank_acc), "source": "Exemple"}), 201)
    ids = []
    for e in EMPLOYES:
        e = dict(e)
        code = e.pop("bank", None)
        if code:
            e["banque_id"] = sql("SELECT id FROM banques WHERE code=%s", (code,), one=True)[0]
        ids.append(post("/api/paie/employes", {"date_embauche": "2021-02-01", "mode_paiement": "VIREMENT", **e}).json()["id"])
    # October and November paid; an advance; December prepared with overtime and a bonus
    for per, pay in (("2026-10", "2026-10-31"), ("2026-11", "2026-11-30")):
        post("/api/paie/salaires/preparer", {"periode": per, "date_paiement_prevue": pay})
        sl = [r[0] for r in sql("SELECT id FROM salaires WHERE periode=%s AND statut='BROUILLON'", (per,))]
        post("/api/paie/salaires/valider", {"ids": sl})
        post("/api/paie/salaires/payer", {"ids": sl, "date_paiement": pay})
    caisse = sql("SELECT id FROM comptes_tresorerie WHERE type='CAISSE' AND actif ORDER BY id LIMIT 1", one=True)[0]
    post("/api/paie/avances", {"employe_id": ids[3], "montant": 200, "date_avance": "2026-12-10", "mode_paiement": "ESPECES",
                               "compte_id": caisse, "notes": "Avance sur salaire (exemple)"})
    post("/api/paie/salaires/preparer", {"periode": "2026-12", "date_paiement_prevue": "2026-12-31"})
    sal = {r[1]: r[0] for r in sql("SELECT id, employe_id FROM salaires WHERE periode='2026-12' AND statut <> 'ANNULE'")}
    ok(c.put(f"/api/paie/salaires/{sal[ids[0]]}", json={"hs_heures": 10, "primes": 150}))
    ok(c.put(f"/api/paie/salaires/{sal[ids[1]]}", json={"hs_heures": 4}))
    # A and B validated for 31/12/2026; C and D stay drafts
    post("/api/paie/salaires/valider", {"ids": [sal[ids[0]], sal[ids[1]]]})
    # attestations
    post("/api/paie/attestations", {"type": "ATTESTATION_TRAVAIL", "employe_id": ids[1], "mention_contrat": True, "objet": "Dossier administratif"})
    post("/api/paie/attestations", {"type": "ATTESTATION_SALAIRE", "employe_id": ids[0], "nb_mois": 2})
    # a 2027 CSS value is seeded (À CONFIRMER) by the migrations: the parameter history shows it
    return c, ids, sal, bank_acc


def shoot(base, admin, finance, manager, out):
    from playwright.sync_api import sync_playwright
    sys.path.insert(0, os.path.join(ROOT, "frontend", "tests"))
    from xss_sweep import launch
    shots = []

    with sync_playwright() as p:
        browser = launch(p)

        def page_as(u):
            ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2, locale="fr-FR",
                                      timezone_id="Africa/Tunis")
            ctx.add_init_script(f"""(() => {{ const s = {{token: {u['token']!r}, role: {u['role']!r}, nom: {u['nom']!r},
                prenom: {u['prenom']!r}, username: {u['username']!r}}}; for (const k in s) localStorage.setItem(k, s[k]);
                localStorage.setItem('lang', 'fr'); }})()""")
            pg = ctx.new_page()
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.on("response", lambda r: errors.append(f"{r.status} {r.url}") if "/api/" in r.url and r.status >= 500 else None)
            pg._errors = errors
            return pg

        def go(pg, path, wait_text=None):
            pg.goto(base + "/app" + path, wait_until="networkidle")
            if wait_text and wait_text.startswith("#"):
                pg.locator(wait_text).wait_for(timeout=20000)
            elif wait_text:
                pg.get_by_text(wait_text, exact=False).first.wait_for(timeout=20000)
            pg.wait_for_timeout(700)

        def snap(pg, name):
            path = os.path.join(out, name)
            pg.screenshot(path=path)
            assert not pg._errors, f"{name}: {pg._errors}"
            shots.append(name)
            print("  wrote", name)

        fin = page_as(finance)
        # p01 — the month's payroll (December: two validated, two drafts)
        go(fin, "/finance/payroll", "Fiches en brouillon")
        snap(fin, "p01-payroll.png")
        # p13 — the set-up checklist, opened
        fin.get_by_text("Configuration de la paie", exact=False).first.click()
        fin.wait_for_timeout(400)
        snap(fin, "p13-config-checklist.png")
        fin.get_by_text("Configuration de la paie", exact=False).first.click()
        # p07 — print panel
        fin.get_by_role("button", name="Imprimer les fiches").click()
        fin.get_by_text("Impression des fiches de paie", exact=False).first.wait_for()
        fin.get_by_text("Impression des fiches de paie", exact=False).first.scroll_into_view_if_needed()
        fin.wait_for_timeout(400)
        snap(fin, "p07-print-panel.png")
        # p04 — payment panel
        go(fin, "/finance/payroll", "Fiches en brouillon")
        fin.get_by_role("button", name="Payer les fiches validées").click()
        fin.wait_for_timeout(600)
        snap(fin, "p04-pay-panel.png")
        # p02 — advances
        go(fin, "/finance/payroll", "Fiches en brouillon")
        fin.get_by_role("tab", name="Avances").click()
        fin.get_by_text("AVS-", exact=False).first.wait_for()
        fin.wait_for_timeout(500)
        snap(fin, "p02-advances.png")
        # p08 — livre & états
        fin.get_by_role("tab", name="Livre & états").click()
        fin.get_by_text("Livre de paie", exact=False).first.wait_for()
        fin.wait_for_timeout(500)
        snap(fin, "p08-livre-de-paie.png")
        # p10 — attestations
        fin.get_by_role("tab", name="Attestations").click()
        fin.get_by_text("ATT-", exact=False).first.wait_for()
        fin.wait_for_timeout(500)
        snap(fin, "p10-attestations.png")
        # p15 — the CNSS declaration of Q4 2026 (December drafts: "Marquer déposée" stays disabled)
        fin.get_by_role("tab", name="Déclaration CNSS").click()
        fin.locator("#cnss-q").select_option("4")
        fin.locator("#cnss-y").select_option("2026")
        fin.get_by_test_id("cnss-total").wait_for()
        fin.wait_for_timeout(600)
        snap(fin, "p15-cnss-declaration.png")

        man = page_as(manager)
        # p05 — the manager's view (validate, cancel)
        go(man, "/finance/payroll", "Fiches en brouillon")
        snap(man, "p05-payroll-manager.png")
        # p09 — transfer order: executed on 05/01/2027, the slips validated for 31/12/2026 must be recomputed
        man.get_by_role("tab", name="Virements").click()
        man.get_by_label("Date d'exécution").fill("2027-01-05")
        man.get_by_role("button", name="Préparer l'ordre").click()
        man.get_by_text("Recalcul requis", exact=False).first.wait_for()
        man.wait_for_timeout(600)
        man._errors.clear()   # the 409 RECALCUL_REQUIS is the answer shown on the screen
        snap(man, "p09-transfer-order.png")
        # p03 / p06 — employees and the employee file (regime, bank drop-down)
        go(man, "/people/employees", "Soudeur")
        snap(man, "p03-employees.png")
        man.get_by_text("Comptable").first.click()
        man.get_by_role("dialog").get_by_label("Régime horaire").wait_for()
        man.get_by_role("dialog").get_by_label("Régime horaire").scroll_into_view_if_needed()
        man.wait_for_timeout(500)
        snap(man, "p06-employee-form.png")
        man.get_by_role("dialog").get_by_label("Banque").click()
        man.wait_for_timeout(500)
        snap(man, "p06b-bank-dropdown.png")
        man.keyboard.press("Escape")

        # financial parameters (ADMIN + FINANCE edit)
        go(fin, "/finance/parameters?tab=paie_cnss", "#fp-row-employeur_cnss_numero")
        snap(fin, "f01-financial-parameters.png")
        go(fin, "/finance/parameters?tab=irpp_css", "#fp-row-css_taux")
        fin.locator("#fp-row-css_taux").get_by_role("button", name="Historique").click()
        fin.get_by_role("dialog").wait_for()
        fin.wait_for_timeout(600)
        snap(fin, "f02-parameter-history.png")
        fin.keyboard.press("Escape")
        fin.wait_for_timeout(300)
        go(fin, "/finance/parameters?tab=smig_smag", "#fp-row-smig_mensuel_40")
        fin.locator("#fp-row-smig_mensuel_40").get_by_role("button", name="Nouvelle valeur").click()
        dlg = fin.get_by_role("dialog")
        dlg.wait_for()
        dlg.locator("#fp-val").fill("495.000")
        dlg.locator("#fp-date-effet").fill("2027-01-01")
        dlg.locator("#fp-source").fill("Décret (exemple fictif) — à remplacer par le décret publié")
        fin.wait_for_timeout(500)
        snap(fin, "f03-new-dated-value.png")
        fin.keyboard.press("Escape")
        go(fin, "/finance/parameters?tab=banques", "Amen Bank")
        fin.get_by_role("tab", name="Banques").scroll_into_view_if_needed()
        fin.wait_for_timeout(300)
        snap(fin, "f04-banks.png")
        browser.close()
    return shots


def pdf_pages(c, sal, out):
    """One page of the FR+AR payslip and of the état mensuel, rendered from the PDFs the app serves."""
    shots = []
    for url, name in ((f"/api/paie/salaires/{sal}/fiche?lang=FR_AR", "p12-payslip-fr-ar.png"),
                      ("/api/paie/recap?periode=2026-12", "p11-monthly-statement.png")):
        r = c.get(url)
        assert r.status_code == 200 and r.content[:4] == b"%PDF", (url, r.status_code)
        with tempfile.TemporaryDirectory() as d:
            src = os.path.join(d, "doc.pdf")
            open(src, "wb").write(r.content)
            subprocess.run(["pdftoppm", "-r", "150", "-png", "-f", "1", "-l", "1", "-singlefile", src, os.path.join(d, "page")], check=True)
            os.replace(os.path.join(d, "page.png"), os.path.join(out, name))
        shots.append(name)
        print("  wrote", name)
    return shots


def run():
    migrate()
    from payroll import clock
    clock.set_today(TODAY)
    import rate_limit
    rate_limit.clear_all_for_tests()
    server, base = start_server()
    try:
        admin = user("guide_admin", "ADMIN", "Admin", "Exemple")
        finance = user("guide_finance", "FINANCE", "Rim", "Exemple")
        manager = user("guide_manager", "MANAGER", "Sami", "Exemple")
        c, ids, sal, _bank = seed(base, admin)
        os.makedirs(OUT, exist_ok=True)
        shots = shoot(base, admin, finance, manager, OUT)
        shots += pdf_pages(c, sal[ids[0]], OUT)
        print(f"{len(shots)} screenshots in {OUT}")
    finally:
        server.should_exit = True


if __name__ == "__main__":
    try:
        run()
    finally:
        try:
            srv.cleanup()
        except Exception:
            pass
