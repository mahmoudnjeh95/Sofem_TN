// Live end-to-end check against the real backend (see backend/tests/live_server.py).
// Run order for a fresh DB: live-smoke, live-sales-flow, then live-purchasing-flow (it reuses the customer created by the sales flow).
// Usage: node scripts/live-smoke.mjs.mjs   (backend on http://localhost:8765, user admin / password Local-Test#2026, or LIVE_USER / LIVE_PASSWORD)
import { chromium } from '@playwright/test'
const BASE = 'http://localhost:8765/app'
const routes = ['/', '/sales/customers', '/sales/quotes', '/sales/quotes/new', '/sales/orders', '/sales/delivery', '/sales/delivery/new', '/sales/invoices', '/sales/invoices/new', '/sales/receivables', '/sales/pricing', '/purchasing/suppliers', '/purchasing/orders', '/purchasing/orders/new', '/purchasing/receipts', '/purchasing/invoices', '/purchasing/invoices/new', '/purchasing/payments', '/stock/materials']
const b = await chromium.launch(process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : { channel: 'chrome' })
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } })
const p = await ctx.newPage()
let bad = []
let current = ''
p.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${current}  ${r.request().method()} ${new URL(r.url()).pathname}${new URL(r.url()).search} -> ${r.status()}`) })
p.on('pageerror', (e) => bad.push(`${current}  PAGEERROR ${e.message.slice(0, 120)}`))
p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) bad.push(`${current}  CONSOLE ${m.text().slice(0, 140)}`) })
await p.goto(BASE + '/login')
await p.getByLabel(/^(Nom d’utilisateur|Username)$/).fill(process.env.LIVE_USER ?? 'admin')
await p.getByLabel(/^(Mot de passe|Password)$/).fill(process.env.LIVE_PASSWORD ?? 'Local-Test#2026')
await p.getByRole('button', { name: /^(Se connecter|Sign in)$/ }).click()
await p.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 15000 })
console.log('logged in ->', p.url())
for (const r of routes) {
  current = r
  await p.goto(BASE + r, { waitUntil: 'networkidle' })
  await p.waitForTimeout(400)
  const err = await p.getByText(/Impossible de charger|Vous n’avez pas accès/).count()
  if (err) bad.push(`${r}  ERROR PANEL: ${await p.getByText(/Impossible de charger|Vous n’avez pas accès/).first().innerText()}`)
}
console.log(bad.length ? bad.join('\n') : 'no failures')
await b.close()
