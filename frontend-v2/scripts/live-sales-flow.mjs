// Live end-to-end check against the real backend (see backend/tests/live_server.py).
// Run order for a fresh DB: live-smoke, live-sales-flow, then live-purchasing-flow (it reuses the customer created by the sales flow).
// Usage: node scripts/live-sales-flow.mjs.mjs   (backend on http://localhost:8765, user admin / password Local-Test#2026, or LIVE_USER / LIVE_PASSWORD)
import { chromium } from '@playwright/test'
const BASE = 'http://localhost:8765/app'
const API = 'http://localhost:8765'
const b = await chromium.launch(process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : { channel: 'chrome' })
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } })
const p = await ctx.newPage()
const bad = []
p.on('response', async (r) => { if (r.url().includes('/api/') && r.status() >= 400) { let body = ''; try { body = (await r.text()).slice(0, 200) } catch {} bad.push(`${r.request().method()} ${new URL(r.url()).pathname} -> ${r.status()} ${body}`) } })
p.on('pageerror', (e) => bad.push('PAGEERROR ' + e.message.slice(0, 150)))
const step = async (name, fn) => { try { await fn(); console.log('OK   ' + name) } catch (e) { console.log('FAIL ' + name + '\n     ' + e.message.split('\n')[0].slice(0, 200)); throw e } }
const login = async () => { await p.goto(BASE + '/login'); await p.getByLabel('Nom d’utilisateur').fill(process.env.LIVE_USER ?? 'admin'); await p.getByLabel('Mot de passe', { exact: true }).fill(process.env.LIVE_PASSWORD ?? 'Local-Test#2026'); await p.getByRole('button', { name: 'Se connecter' }).click(); await p.waitForURL((u) => !u.pathname.endsWith('/login')) }
const alertText = async () => (await p.getByRole('alert').allInnerTexts()).join(' | ')
const tok = () => p.evaluate(() => localStorage.getItem('token'))
const apiCall = async (method, path, body) => p.evaluate(async ([m, u, bd, t]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: bd ? JSON.stringify(bd) : undefined }); return { status: r.status, text: (await r.text()).slice(0, 300) } }, [method, API + path, body, await tok()])
try {
  await step('login', login)
  await step('setup: link the Bracket product to a stocked material with stock (API)', async () => {
    await apiCall('POST', '/api/materiaux', { nom: 'Stock Bracket', unite: 'pcs', stock_actuel: 100, stock_minimum: 5, prix_unitaire: 60 })
    const list = JSON.parse((await p.evaluate(async ([u, t]) => (await fetch(u, { headers: { Authorization: 'Bearer ' + t } })).text(), [API + '/api/materiaux', await tok()])))
    const mat = list.find((x) => x.nom === 'Stock Bracket')
    // Reuse the "Bracket" product when the database has one, otherwise create it (fresh database).
    const prods = JSON.parse((await p.evaluate(async ([u, t]) => (await fetch(u, { headers: { Authorization: 'Bearer ' + t } })).text(), [API + '/api/produits', await tok()])))
    const prod = (Array.isArray(prods) ? prods : prods.items ?? []).find((x) => /Bracket/.test(x.nom))
    const up = prod
      ? await apiCall('PUT', `/api/produits/${prod.id}`, { materiau_id: mat.id })
      : await apiCall('POST', '/api/produits', { nom: 'Steel Bracket', unite: 'pcs', prix_vente_ht: 120, materiau_id: mat.id })
    if (up.status >= 400) throw new Error('produit: ' + up.text)
  })
  await step('client: create via UI', async () => {
    await p.goto(BASE + '/sales/customers'); await p.getByRole('button', { name: 'Nouveau client' }).click()
    const d = p.getByRole('dialog'); await d.getByLabel('Nom').fill('Client Live SARL'); await d.getByLabel('Téléphone').fill('71 000 111'); await d.getByLabel('Adresse').fill('Rue du Test 5')
    await d.getByLabel('Ville').click(); await p.keyboard.type('Sfax'); await p.getByRole('option', { name: /Créer « Sfax »|^Sfax/ }).first().click()
    await d.getByRole('button', { name: 'Enregistrer' }).click(); await p.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 })
    await p.getByText('Client Live SARL').waitFor()
  })
  await step('quote: create with item and quantity', async () => {
    await p.goto(BASE + '/sales/quotes/new')
    await p.getByLabel('Client', { exact: true }).click(); await p.keyboard.type('Client Live'); await p.getByRole('option', { name: /^Client Live/ }).click()
    const row = p.getByRole('row').nth(1)
    await row.getByLabel('Article').click(); await p.keyboard.type('Bracket'); await p.getByRole('option', { name: /Bracket/ }).first().click()
    await row.getByLabel('Qté').fill('4')
    await p.getByRole('button', { name: 'Enregistrer le brouillon' }).click()
    await p.waitForURL(/\/sales\/quotes\/\d+$/, { timeout: 10000 })
  })
  let quoteTotal
  await step('quote detail: server totals shown, send, accept', async () => {
    await p.getByTestId('total-ttc').waitFor(); quoteTotal = await p.getByTestId('total-ttc').innerText(); console.log('     quote TTC (server):', quoteTotal)
    await p.getByRole('button', { name: 'Marquer comme envoyé' }).click(); await p.getByRole('button', { name: 'Client a accepté' }).click()
    await p.getByRole('button', { name: 'Convertir en commande' }).click()
    await p.getByRole('status').waitFor(); console.log('     ' + (await p.getByRole('status').innerText()).replace(/\n/g, ' '))
  })
  await step('order: convert the quote (with confirmation), open it, create delivery note', async () => {
    await p.getByRole('button', { name: 'Convertir en commande' }).click(); await p.getByRole('button', { name: 'Oui, créer la commande' }).click()
    await p.getByRole('link', { name: 'Voir la commande' }).click(); await p.waitForURL(/\/sales\/orders\/\d+$/)
    await p.getByRole('button', { name: 'Créer un BL' }).click(); await p.waitForURL(/\/sales\/delivery\/\d+$/, { timeout: 10000 })
  })
  await step('BL: lines shown, confirm delivery (stock out)', async () => {
    await p.getByRole('heading', { name: /Bon de livraison BL/ }).waitFor()
    await p.getByRole('button', { name: 'Valider la livraison' }).click()
    await p.getByRole('button', { name: 'Oui, valider la livraison' }).click()
    await p.getByRole('status').waitFor({ timeout: 8000 }); console.log('     ' + (await p.getByRole('status').innerText()))
  })
  await step('invoice: create from delivered BL', async () => {
    await p.goto(BASE + '/sales/invoices/new')
    await p.getByLabel(/Client avec des BL/).click(); await p.getByRole('option', { name: /Client Live/ }).click()
    await p.getByRole('checkbox').first().waitFor(); await p.getByTestId('estimate-ttc').waitFor(); console.log('     estimate TTC:', await p.getByTestId('estimate-ttc').innerText())
    await p.getByRole('button', { name: 'Créer la facture' }).click(); await p.waitForURL(/\/sales\/invoices\/\d+$/, { timeout: 10000 })
    console.log('     invoice TTC:', await p.getByTestId('total-ttc').innerText())
  })
  await step('invoice: issue (with confirmation)', async () => { await p.getByRole('button', { name: 'Émettre la facture' }).click(); await p.getByRole('button', { name: 'Oui, émettre la facture' }).click(); await p.getByRole('status').waitFor({ timeout: 8000 }) })
  await step('receivables: customer appears, collect payment with auto-allocation', async () => {
    await p.goto(BASE + '/sales/receivables'); await p.getByText('Client Live SARL').click()
    await p.getByRole('dialog').getByRole('button', { name: 'Encaisser' }).click()
    await p.getByRole('dialog').getByLabel('Montant reçu').fill('100')
    console.log('     auto allocated:', await p.getByRole('dialog').getByLabel('Affecté').inputValue())
    await p.getByRole('dialog').getByRole('button', { name: 'Enregistrer le règlement' }).click(); await p.getByRole('status').waitFor({ timeout: 8000 })
  })
} catch { console.log('STOPPED. alerts on page:', await alertText()) }
console.log('--- API errors during run:'); console.log(bad.length ? bad.join('\n') : 'none')
await b.close()
