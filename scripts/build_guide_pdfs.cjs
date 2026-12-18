#!/usr/bin/env node
// Builds the PDF versions of the user guides (docs/departments) and of the commercial documents
// (docs/commercial, PDF and Word in docs/commercial/export). None of them is committed (see .gitignore):
// run this before sending them to a client.
//
//   node scripts/build_guide_pdfs.cjs            # FR + EN guides and the commercial documents
//   node scripts/build_guide_pdfs.cjs fr         # one language only
//   node scripts/build_guide_pdfs.cjs commercial # commercial documents only
//
// Needs pandoc and Playwright (with its Chromium) installed.
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const { chromium } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const DEPTS = path.join(ROOT, 'docs', 'departments')
const FINANCE = ['README.md', '01-customer-receivables.md', '02-supplier-payables.md', '03-treasury-banking.md',
  '04-expenses-payroll.md', '05-accounting-tax-closing.md', '06-roles-controls-troubleshooting.md']

// [folder, FR file name, EN file name, FR title, EN title], in the order of the index pages.
const GUIDES = [
  ['home', 'Accueil-et-Pilotage', 'Home-and-Insights', 'Accueil, Ma journée, Pilotage', 'Home, My day, Insights'],
  ['sales', 'Ventes', 'Sales', 'Ventes', 'Sales'],
  ['production', 'Production', 'Production', 'Production', 'Production'],
  ['quality', 'Qualite', 'Quality', 'Qualité', 'Quality'],
  ['purchasing', 'Achats', 'Purchasing', 'Achats', 'Purchasing'],
  ['stock', 'Stock', 'Stock', 'Stock', 'Stock'],
  ['finance', 'Finance', 'Finance', 'Finance', 'Finance'],
  ['people', 'Personnel', 'People', 'Personnel', 'People'],
  ['operator', 'Atelier-Operateurs', 'Shop-floor-Operators', 'Atelier (opérateurs)', 'Shop floor (operators)'],
  ['administration', 'Administration', 'Administration', 'Administration', 'Administration'],
]

const CSS = `
@page { size: A4; margin: 16mm 14mm 18mm; }
body { font-family: "DejaVu Sans", "Segoe UI", Arial, sans-serif; font-size: 10pt; line-height: 1.45; color: #1f2937; }
h1 { font-size: 20pt; color: #0f3d6e; border-bottom: 2px solid #0f3d6e; padding-bottom: 4px; margin-top: 0; }
h2 { font-size: 14pt; color: #0f3d6e; margin-top: 18px; break-after: avoid; }
h3 { font-size: 11.5pt; color: #1e4f86; break-after: avoid; }
table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 9pt; break-inside: auto; }
th, td { border: 1px solid #cbd5e1; padding: 4px 6px; vertical-align: top; text-align: start; }
th { background: #eef2f7; }
td:nth-child(2):last-child:empty { width: 55%; }
tr { break-inside: avoid; }
img { max-width: 100%; max-height: 120mm; display: block; margin: 8px auto; border: 1px solid #e2e8f0; break-inside: avoid; }
pre { background: #f6f8fa; border: 1px solid #e2e8f0; padding: 8px; font-size: 8.5pt; white-space: pre-wrap; break-inside: avoid; }
code { font-family: "DejaVu Sans Mono", Consolas, monospace; font-size: 0.92em; }
blockquote { margin: 8px 0; padding: 6px 10px; border-inline-start: 4px solid #0f3d6e; background: #f1f5fb; }
hr { border: 0; border-top: 1px solid #cbd5e1; margin: 14px 0; }
a { color: #1e4f86; text-decoration: none; }
.doc { break-before: page; }
.doc:first-of-type { break-before: auto; }
.cover { height: 250mm; display: flex; flex-direction: column; justify-content: center; text-align: center; }
.cover h1 { border: 0; font-size: 30pt; }
.cover p { font-size: 13pt; color: #475569; }
`

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))

// One Markdown file to an HTML fragment, with its images made absolute (the fragments of several
// folders end up in one page) and the navigation lines between chapters removed.
function fragment(mdFile) {
  const md = fs.readFileSync(mdFile, 'utf8')
    .split('\n').filter((l) => !/^\[←/.test(l.trim())).join('\n')
  const html = execFileSync('pandoc', ['-f', 'gfm', '-t', 'html5'], { input: md, maxBuffer: 64 << 20 }).toString()
  const dir = path.dirname(mdFile)
  return html.replace(/<img([^>]*?)src="([^"]+)"/g, (m, pre, src) =>
    /^(https?:|data:|file:)/.test(src) ? m : `<img${pre}src="${pathToFileURL(path.resolve(dir, src)).href}"`)
}

function page(title, bodies, lang, cover) {
  const head = cover ? `<section class="cover"><h1>${esc(cover[0])}</h1><p>${esc(cover[1])}</p></section>` : ''
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><title>${esc(title)}</title>`
    + `<style>${CSS}</style></head><body>${head}${bodies.map((b) => `<section class="doc">${b}</section>`).join('')}</body></html>`
}

async function render(browser, html, out, footer) {
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const tmp = out.replace(/\.pdf$/, '.tmp.html')
  fs.writeFileSync(tmp, html)
  const p = await browser.newPage()
  await p.goto(pathToFileURL(tmp).href, { waitUntil: 'load' })
  await p.pdf({
    path: out, format: 'A4', printBackground: true, displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: `<div style="font-size:7pt;color:#64748b;width:100%;padding:0 14mm;display:flex;justify-content:space-between">`
      + `<span>${esc(footer)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    margin: { top: '16mm', bottom: '18mm', left: '14mm', right: '14mm' },
  })
  await p.close()
  fs.unlinkSync(tmp)
  console.log('  ', path.relative(ROOT, out), `${(fs.statSync(out).size / 1024).toFixed(0)} KB`)
}

async function guides(browser, lang) {
  const base = lang === 'fr' ? path.join(DEPTS, 'fr') : DEPTS
  const outDir = path.join(base, 'pdf')
  const all = []
  console.log(`Guides (${lang}):`)
  for (const [dir, frName, enName, frTitle, enTitle] of GUIDES) {
    const files = dir === 'finance' ? FINANCE : ['README.md']
    const bodies = files.map((f) => fragment(path.join(base, dir, f)))
    all.push(...bodies)
    const title = `SOFEM · ${lang === 'fr' ? frTitle : enTitle}`
    await render(browser, page(title, bodies, lang), path.join(outDir, `${lang === 'fr' ? frName : enName}.pdf`), title)
  }
  const title = lang === 'fr' ? 'SOFEM · Guide utilisateur' : 'SOFEM · User guide'
  const cover = lang === 'fr' ? ['SOFEM ERP', 'Guide utilisateur, tous départements'] : ['SOFEM ERP', 'User guide, all departments']
  const intro = fragment(path.join(base, 'README.md'))
  await render(browser, page(title, [intro, ...all], lang, cover),
    path.join(outDir, lang === 'fr' ? 'SOFEM-Guide-Utilisateur.pdf' : 'SOFEM-User-Guide.pdf'), title)
}

async function commercial(browser) {
  const dir = path.join(ROOT, 'docs', 'commercial')
  if (!fs.existsSync(dir)) return
  console.log('Commercial documents:')
  for (const f of fs.readdirSync(dir).filter((f) => /^\d\d-.*\.md$/.test(f)).sort()) {
    const body = fragment(path.join(dir, f))
    const title = (fs.readFileSync(path.join(dir, f), 'utf8').match(/^# (.+)$/m) || [, f])[1]
    const out = path.join(dir, 'export', f.replace(/\.md$/, '.pdf'))
    await render(browser, page(title, [body], 'fr'), out, `SOFEM · ${title}`)
    // A Word copy, to fill in the [brackets] or send to a lawyer.
    execFileSync('pandoc', ['-f', 'gfm', '-t', 'docx', '-o', out.replace(/\.pdf$/, '.docx'), path.join(dir, f)])
    console.log('  ', path.relative(ROOT, out.replace(/\.pdf$/, '.docx')))
  }
}

;(async () => {
  const args = process.argv.slice(2)
  const want = (k) => args.length === 0 || args.includes(k)
  const browser = await chromium.launch()
  try {
    if (want('fr')) await guides(browser, 'fr')
    if (want('en')) await guides(browser, 'en')
    if (want('commercial')) await commercial(browser)
  } finally {
    await browser.close()
  }
})().catch((e) => { console.error(e); process.exit(1) })
