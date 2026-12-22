// Loads every page of the BUILT app in a real browser, with the Content-Security-Policy the server really sends, and
// reports every violation (inline style or script, third-party host, ...). Also opens the dialogs / drawers / menus
// that tend to inject styles, and proves they opened. Exit code 1 if anything was blocked or a check fails.
//
//   npm run build                                   # the app is served from frontend/app
//   (start the backend: cd ../backend && uvicorn main:app --port 8000)
//   SOFEM_TOKEN=<an ADMIN token> node scripts/csp-probe.mjs [http://127.0.0.1:8000]
//
// SOFEM_CSP="<policy>" overrides the served policy (to try a stricter candidate before changing the server).
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'

const base = (process.argv[2] ?? 'http://127.0.0.1:8000').replace(/\/$/, '')
const token = process.env.SOFEM_TOKEN
if (!token) { console.error('SOFEM_TOKEN (an ADMIN session token) is required'); process.exit(2) }
const override = process.env.SOFEM_CSP
const pages = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8').match(/const BUILT = new Set\(\[(.*?)\]\)/s)[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1))

const browser = await chromium.launch(process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : {})
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await ctx.addInitScript((t) => {
  localStorage.setItem('token', t); localStorage.setItem('role', 'ADMIN'); localStorage.setItem('nom', 'Admin'); localStorage.setItem('prenom', 'Probe')
  window.__csp = []
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push({ d: e.violatedDirective, b: e.blockedURI, s: (e.sourceFile || '').split('/').pop() }))
}, token)
const page = await ctx.newPage()
if (override) await page.route('**/app/**', async (route) => {
  if (route.request().resourceType() !== 'document') return route.continue()
  const r = await route.fetch()
  await route.fulfill({ response: r, headers: { ...r.headers(), 'content-security-policy': override } })
})
let served = ''
page.on('response', (r) => { if (!served && /\/app\/?$/.test(r.url())) served = r.headers()['content-security-policy'] ?? '(none)' })
const errors = []
page.on('pageerror', (e) => errors.push(String(e).slice(0, 120)))
const seen = {}
const grab = async (where) => {
  for (const e of await page.evaluate(() => { const x = window.__csp; window.__csp = []; return x }).catch(() => [])) {
    const k = `${e.d} | ${e.b}${e.s ? ' | from ' + e.s : ''}`
    ;(seen[k] ??= new Set()).add(where)
  }
}

for (const p of pages) {
  await page.goto(`${base}/app${p === '/' ? '/' : p}`, { waitUntil: 'networkidle' }).catch(() => {})
  await page.waitForTimeout(250)
  await grab(p)
}

// Interactions: each must prove it opened something, or it proves nothing.
const opened = []
const check = async (label) => {
  const n = await page.locator('[role=dialog], [cmdk-root], [role=menu], [data-radix-popper-content-wrapper]').count()
  opened.push([label, n > 0]); await grab(label)
}
await page.goto(`${base}/app/admin/users`, { waitUntil: 'networkidle' }).catch(() => {})
await page.waitForTimeout(500)
await page.keyboard.press('Control+k'); await page.waitForTimeout(500); await check('command palette')
// A blocked scroll-lock <style> leaves the page scrolling behind an open modal: that is what a too-strict style-src breaks.
const lockedBody = await page.evaluate(() => getComputedStyle(document.body).overflow)
opened.push([`modal dialog locks page scroll (body overflow: ${lockedBody})`, lockedBody === 'hidden'])
await page.keyboard.press('Escape'); await page.waitForTimeout(200)
await page.keyboard.press('Shift+?'); await page.waitForTimeout(400); await check('shortcuts help'); await page.keyboard.press('Escape'); await page.waitForTimeout(200)
const add = page.getByRole('button', { name: /utilisateur|nouvel|nouveau|ajouter|créer/i }).first()
if (await add.count()) { await add.click().catch(() => {}); await page.waitForTimeout(600); await check('drawer'); await page.keyboard.press('Escape'); await page.waitForTimeout(200) } else opened.push(['drawer (no button found)', false])
const menu = page.locator('header button, [aria-haspopup]').filter({ hasText: /probe|admin/i }).first()
if (await menu.count()) { await menu.click().catch(() => {}); await page.waitForTimeout(400); await check('user menu'); await page.keyboard.press('Escape') } else opened.push(['user menu (no button found)', false])

// The fonts and colour tokens must really be in effect under the policy, not merely "not blocked".
await page.goto(`${base}/app/`, { waitUntil: 'networkidle' }).catch(() => {})
await page.waitForTimeout(600)
const look = await page.evaluate(async () => {
  await document.fonts.ready
  return {
    bg: getComputedStyle(document.documentElement).getPropertyValue('--c-bg').trim(),
    fonts: [...new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family))],
    styleElements: document.querySelectorAll('style').length,
  }
})

console.log(`policy: ${(override ?? served).slice(0, 110)}${(override ?? served).length > 110 ? '…' : ''}`)
console.log(`pages: ${pages.length}  |  page errors: ${errors.length}`)
for (const [label, ok] of opened) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? ' opened' : ''}`)
console.log(`  tokens: --c-bg=${look.bg || 'MISSING'}  fonts: ${look.fonts.join(', ') || 'NONE'}  <style> elements: ${look.styleElements}`)
const blocked = Object.entries(seen)
console.log(blocked.length ? `VIOLATIONS (${blocked.length}):` : 'VIOLATIONS: none')
for (const [k, w] of blocked) console.log(`  ${k}   [${[...w].slice(0, 3).join(', ')}${w.size > 3 ? ` +${w.size - 3}` : ''}]`)
await browser.close()
process.exit(blocked.length || opened.some(([, ok]) => !ok) || !look.bg || !look.fonts.length ? 1 : 0)
