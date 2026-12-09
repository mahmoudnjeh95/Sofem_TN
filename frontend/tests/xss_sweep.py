"""Frontend XSS / inline-handler regression sweep for the legacy admin UI.

Serves ``frontend/`` itself, mocks every ``/api/**`` call and makes EVERY text-like
property the UI reads (harvested from the scripts) carry a malicious or awkward value,
then opens every page and every modal in a real browser and asserts that:

  1. nothing is injected      (no <img onerror> node, no script executed)
  2. inline handlers still parse when names contain  '  "  \\  <  &
  3. no stray backslash shows up in visible text (escapeJs used in a text context)
  4. no over-escaping: with empty / null / plain values no literal tags or entities show as text

Run:      python frontend/tests/xss_sweep.py
Needs:    pip install playwright && playwright install chromium
Exit code is 1 if any check fails, so it can run in CI.
"""
import http.server
import json
import os
import re
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]          # frontend/
JS_DIR = ROOT / "admin" / "js"

XSS = '<img src=x onerror="window.__xss=(window.__xss||0)+1">E&Co\'s'
QUOTES = 'O\'Brien "Q" \\back <b>x</b> & Co'

BUILTIN = set("""length prototype style value innerHTML textContent classList className dataset checked
disabled target parentElement children content body head href src name type options selectedIndex files
result status statusText headers ok json data message stack then catch finally forEach map filter reduce
join split slice splice push pop shift sort keys values entries includes indexOf replace trim toFixed
toString toLowerCase toUpperCase padStart padEnd startsWith endsWith localeCompare round floor ceil max
min abs now parse stringify log error warn location origin pathname search hash document window event
key code preventDefault stopPropagation""".split())
SKIP = re.compile(
    r"(^|_)(id|ids|date|dates|at|qty|quantite\w*|prix\w*|montant\w*|taux\w*|total\w*|stock\w*|count|nb\w*|"
    r"pct|pourcentage|statut|status|etat|type\w*|role|priorite|gravite|urgence|actif|is_\w+|has_\w+|\w+_id|"
    r"\w+_at|\w+_date|\w+_pct|\w+_ht|\w+_ttc|\w+_tva|\w+_qty|\w+_count|heures?|duree\w*|cout\w*|valeur\w*|"
    r"solde\w*|marge\w*|progression|ordre|niveau|level|page|limit|offset|size|width|height|color|icon|mode|"
    r"etape\w*)$")


def harvest_keys():
    names = set()
    for f in JS_DIR.glob("*.js"):
        for m in re.finditer(r"[\w\])]\??\.([a-z][a-z0-9_]{2,})\b(?!\s*\()", f.read_text(encoding="utf-8")):
            names.add(m.group(1))
    return sorted(n for n in names if n not in BUILTIN and not SKIP.match(n))


def harvest_array_keys():
    """Properties the UI treats as lists (x.rows.map(...), x.items.length ...)."""
    names = set()
    for f in JS_DIR.glob("*.js"):
        for m in re.finditer(r"\.([a-z][a-z0-9_]{2,})\s*(?:\|\|\s*\[\]\s*\))?\.(?:map|forEach|filter|reduce|some|every|slice|find)\(",
                             f.read_text(encoding="utf-8")):
            names.add(m.group(1))
    return sorted(n for n in names if n not in BUILTIN)


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def log_message(self, *a):
        pass


def serve():
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), _Quiet)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def launch(p):
    """Use Playwright's own browser; if its revision isn't installed, reuse any local Chromium."""
    try:
        return p.chromium.launch()
    except Exception:
        cache = Path(os.environ.get("PLAYWRIGHT_BROWSERS_PATH") or
                     (Path(os.environ.get("LOCALAPPDATA", "")) / "ms-playwright"
                      if os.name == "nt" else Path.home() / ".cache" / "ms-playwright"))
        exes = sorted(cache.glob("chromium-*/chrome-win*/chrome.exe")) + sorted(cache.glob("chromium-*/chrome-linux*/chrome"))
        if not exes:
            raise
        return p.chromium.launch(executable_path=str(exes[-1]))


def main(shape="list"):
    keys = harvest_keys()
    array_keys = harvest_array_keys()
    payload = {"v": XSS}
    failures = []

    def fixture():
        o = {"id": 1, "actif": True, "statut": "ACTIF", "quantite": 1, "prix_unitaire": 1, "montant_ht": 1,
             "montant_ttc": 1, "stock_actuel": 1, "stock_minimum": 0,
             "created_at": "2026-01-01T00:00:00", "date_creation": "2026-01-01"}
        o.update({k: payload["v"] for k in keys})
        return o

    def api(route):
        path = route.request.url.split("//", 1)[1].split("/", 1)[1].split("?")[0]
        if path == "api/auth/roles":
            body = {"ADMIN": {"label": payload["v"], "level": 5}, "MANAGER": {"label": payload["v"], "level": 4}}
        elif re.search(r"dashboard|stats|kpi|summary|settings|notifications|analytics|me$|situation|config", path):
            body = {}
        elif shape == "wrapped":      # object responses: {rows:[...], items:[...], ...} plus own fields
            body = fixture()
            body.update({k: [fixture(), fixture()] for k in array_keys})
        else:
            body = [fixture(), fixture()]
        route.fulfill(status=200, content_type="application/json", body=json.dumps(body))

    srv, port = serve()
    base = f"http://127.0.0.1:{port}/admin/index.html"
    print(f"\n=== response shape: {shape} | {len(keys)} text-like properties made malicious, "
          f"{len(array_keys)} list properties | :{port}")

    with sync_playwright() as p:
        browser = launch(p)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        ctx.add_init_script("""
            const b = o => btoa(JSON.stringify(o)).replace(/=/g,'');
            localStorage.setItem('token', b({alg:'HS256'})+'.'+b({sub:'1',role:'ADMIN',nom:'T',prenom:'U',
              exp:Math.floor(Date.now()/1000)+3600})+'.sig');""")
        page = ctx.new_page()
        page.route("**/api/**", api)
        inflight = {"n": 0}
        page.on("request", lambda r: inflight.__setitem__("n", inflight["n"] + 1) if "/api/" in r.url else None)
        page.on("requestfinished", lambda r: inflight.__setitem__("n", max(0, inflight["n"] - 1)) if "/api/" in r.url else None)
        page.on("requestfailed", lambda r: inflight.__setitem__("n", max(0, inflight["n"] - 1)) if "/api/" in r.url else None)

        def settle(max_ms=4000):
            """Wait until the page's async loaders have fetched AND rendered (no flaky fixed sleeps)."""
            page.wait_for_timeout(120)
            waited = 0
            while inflight["n"] > 0 and waited < max_ms:
                page.wait_for_timeout(50)
                waited += 50
            page.wait_for_timeout(200)           # let the render after the last response run

        def open_app():
            page.goto(base, wait_until="load")
            settle()
            page.wait_for_timeout(600)
            return page.evaluate("Object.keys(window.pageLoaders || {})")

        # ---- 1. injection: initial load, every page, every modal -------------------------------
        payload["v"] = XSS
        pages = open_app()
        injected = {}
        n0 = page.evaluate("document.querySelectorAll('img[src=\"x\"]').length")
        if n0:
            injected["(initial load)"] = n0
        for name in pages:
            page.evaluate("document.querySelectorAll('img[src=\"x\"]').forEach(i => i.remove()); window.__xss = 0")
            page.evaluate("p => { try { navigate(p); } catch (e) {} }", name)
            settle()
            n, fired = page.evaluate("[document.querySelectorAll('img[src=\"x\"]').length, window.__xss || 0]")
            if n or fired:
                ctx = page.evaluate("""() => { const i = document.querySelector('img[src="x"]');
                    return i ? i.parentElement.outerHTML.slice(0, 170).replace(/\s+/g, ' ') : ''; }""")
                injected[name] = (n, fired, ctx)
        modals = page.evaluate("[...document.querySelectorAll('[id^=\"m-\"]')].map(e => e.id)")
        for m in modals:
            page.evaluate("document.querySelectorAll('img[src=\"x\"]').forEach(i => i.remove()); window.__xss = 0")
            page.evaluate("id => { try { openModal(id); } catch (e) {} }", m)
            settle()
            n, fired = page.evaluate("[document.querySelectorAll('img[src=\"x\"]').length, window.__xss || 0]")
            if n or fired:
                injected[f"modal {m}"] = (n, fired)
            page.evaluate("id => { try { closeModal(id); } catch (e) {} }", m)
        print(f"[1] injection   : {len(pages)} pages + {len(modals)} modals, leaking: {len(injected)}")
        for k, v in injected.items():
            print("      LEAK", k, v)
        if injected:
            failures.append("script/markup injection reachable")

        # ---- 2 + 3. handlers parse, no stray backslash -----------------------------------------
        payload["v"] = QUOTES
        open_app()
        handlers = bad = stray = 0
        bad_samples = []
        for name in pages:
            page.evaluate("p => { try { navigate(p); } catch (e) {} }", name)
            settle()
            r = page.evaluate("""() => {
                let t = 0, b = 0; const s = [];
                document.querySelectorAll('[onclick],[onchange],[oninput]').forEach(el => {
                  for (const a of ['onclick', 'onchange', 'oninput']) {
                    const v = el.getAttribute(a); if (!v) continue; t++;
                    try { new Function(v); } catch (e) { b++; if (s.length < 2) s.push(v.slice(0, 110)); }
                  }});
                let bs = 0; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                while (w.nextNode()) { if (w.currentNode.nodeValue.includes("O\\\\'Brien")) bs++; }
                return [t, b, bs, s];
            }""")
            handlers += r[0]
            bad += r[1]
            stray += r[2]
            bad_samples += r[3]
        print(f"[2] handlers    : {handlers} inline handlers, unparsable: {bad}")
        for s in bad_samples[:3]:
            print("      BAD", s)
        print(f"[3] visible text: stray backslash text nodes: {stray}")
        if bad:
            failures.append("inline handlers that do not parse")
        if stray:
            failures.append("stray backslash in visible text")
        # ---- 4. over-escaping: placeholders / markup must not show up as literal text ------------
        literal = re.compile(r"</?(span|div|strong|br|b|i|em|td|tr|a|button|small)\b[^>]*>|&lt;|&amp;|&quot;|&#39;")
        problems = {}
        for label, val in (("empty strings", ""), ("null values", None), ("plain text", "Alpha Beta")):
            payload["v"] = val
            open_app()
            for name in pages:
                page.evaluate("p => { try { navigate(p); } catch (e) {} }", name)
                settle()
                hits = page.evaluate("""() => {
                    const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                    while (w.nextNode()) {
                      const n = w.currentNode, p = n.parentElement;
                      if (!p || ['SCRIPT', 'STYLE', 'TEXTAREA', 'OPTION'].includes(p.tagName)) continue;
                      const t = n.nodeValue; if (t && t.length < 400) out.push(t.trim());
                    }
                    return out;
                }""")
                bad_text = [h for h in hits if literal.search(h)]
                if bad_text:
                    problems[f"{label} / {name}"] = bad_text[:2]
        print(f"[4] over-escaping: literal markup/entities shown as text on {len(problems)} page/value combos")
        for k, v in list(problems.items())[:8]:
            print("      LITERAL", k, v)
        if problems:
            failures.append("markup or entities rendered as literal text")
        browser.close()
    srv.shutdown()

    if failures:
        print("\nFAILED:", "; ".join(failures))
        return False
    print("\nOK: no injection, all inline handlers valid, no stray escaping")
    return True


if __name__ == "__main__":
    # every phase runs twice: list responses, and wrapper-object responses ({rows: [...], ...});
    # `--shape list` or `--shape wrapped` runs just one (handy while debugging)
    shapes = ("list", "wrapped")
    if "--shape" in sys.argv:
        shapes = (sys.argv[sys.argv.index("--shape") + 1],)
    results = [main(shape) for shape in shapes]
    sys.exit(0 if all(results) else 1)
