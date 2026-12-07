// Live end-to-end check against the real backend (see backend/tests/live_server.py).
// Run order for a fresh DB: live-smoke, live-sales-flow, then live-purchasing-flow (it reuses the customer created by the sales flow).
// Usage: node scripts/live-purchasing-flow.mjs.mjs   (backend on http://localhost:8765, user admin / password Local-Test#2026, or LIVE_USER / LIVE_PASSWORD)
import { chromium } from '@playwright/test'
const BASE = 'http://localhost:8765/app'
const b = await chromium.launch(process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : { channel: 'chrome' })
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } })
const p = await ctx.newPage()
const bad = []
p.on('response', async (r) => { if (r.url().includes('/api/') && r.status() >= 400) { let body = ''; try { body = (await r.text()).slice(0, 220) } catch {} bad.push(`${r.request().method()} ${new URL(r.url()).pathname}${new URL(r.url()).search} -> ${r.status()} ${body}`) } })
p.on('pageerror', (e) => bad.push('PAGEERROR ' + e.message.slice(0, 150)))
const results = []
const step = async (name, fn) => { try { await fn(); console.log('OK   ' + name); results.push([name, true]); return true } catch (e) { console.log('FAIL ' + name + '\n     ' + e.message.split('\n')[0].slice(0, 220) + '\n     alerts: ' + (await p.getByRole('alert').allInnerTexts()).join(' | ').slice(0, 250)); results.push([name, false]); return false } }
const login = async () => { await p.goto(BASE + '/login'); await p.getByLabel('Nom d’utilisateur').fill(process.env.LIVE_USER ?? 'admin'); await p.getByLabel('Mot de passe', { exact: true }).fill(process.env.LIVE_PASSWORD ?? 'Local-Test#2026'); await p.getByRole('button', { name: 'Se connecter' }).click(); await p.waitForURL((u) => !u.pathname.endsWith('/login')) }
await login()

// ---------- Achats chain ----------
await step('supplier: create via UI', async () => {
  await p.goto(BASE + '/purchasing/suppliers'); await p.getByRole('button', { name: 'Nouveau fournisseur' }).click()
  const d = p.getByRole('dialog'); await d.getByLabel('Nom').fill('Fournisseur Live'); await d.getByLabel('Téléphone').fill('74 222 333')
  await d.getByLabel('Délai de paiement').click(); await p.getByRole('option', { name: '45 jours' }).click()
  await d.getByRole('button', { name: 'Enregistrer' }).click(); await p.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 }); await p.getByText('Fournisseur Live').waitFor()
})
await step('item: create material via UI', async () => {
  await p.goto(BASE + '/stock/materials'); await p.getByRole('button', { name: 'Nouvel article' }).click()
  const d = p.getByRole('dialog'); await d.getByLabel('Désignation').fill('Acier Live'); await d.getByLabel('Unité').click(); await p.keyboard.type('kg'); await p.getByRole('option', { name: /^kg/ }).first().click()
  await d.getByLabel('Stock initial').fill('10'); await d.getByLabel('Stock minimum').fill('50')
  await d.getByLabel('Fournisseur').click(); await p.getByRole('option', { name: 'Fournisseur Live' }).click()
  await d.getByLabel('Prix unitaire').fill('12.5')
  await d.getByRole('button', { name: 'Enregistrer' }).click(); await p.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 }); await p.getByText('Acier Live').waitFor()
  await p.getByText(/articles? sous le minimum/).first().waitFor()
})
await step('PO: create (supplier items first), save', async () => {
  await p.goto(BASE + '/purchasing/orders/new'); await p.getByLabel('Fournisseur', { exact: true }).click(); await p.getByRole('option', { name: /Fournisseur Live/ }).click()
  const row = p.getByRole('row').nth(1); await row.getByLabel('Article').click()
  const first = await p.getByRole('option').first().innerText(); console.log('     first option offered:', first.replace(/\n/g, ' '))
  await p.getByRole('option', { name: /Acier Live/ }).click(); await row.getByLabel('Quantité').fill('40')
  await p.getByRole('button', { name: 'Enregistrer le bon de commande' }).click(); await p.waitForURL(/\/purchasing\/orders\/\d+$/, { timeout: 10000 })
})
await step('PO: send to supplier (auto receipt)', async () => { await p.getByRole('button', { name: 'Envoyer au fournisseur' }).click(); await p.getByRole('status').waitFor({ timeout: 8000 }) })
await step('receipt: confirm with price, lot, expiry', async () => {
  await p.goto(BASE + '/purchasing/receipts'); await p.getByText('Fournisseur Live').first().click(); await p.waitForURL(/\/purchasing\/receipts\/\d+$/)
  const row = p.getByRole('row').nth(1)
  console.log('     prefill qty:', await row.getByLabel('Quantité reçue').inputValue(), ' price:', await row.getByLabel('Prix unitaire').inputValue())
  await row.getByLabel('Prix unitaire').fill('13.2'); await row.getByLabel('Lot').fill('L-LIVE-1'); await row.getByLabel('Expiration').fill('2028-01-31')
  await p.getByRole('button', { name: 'Confirmer la réception' }).click(); await p.getByRole('status').waitFor({ timeout: 8000 }); console.log('     ' + (await p.getByRole('status').innerText()))
})
await step('stock: material stock increased by 40', async () => {
  await p.goto(BASE + '/stock/materials'); await p.getByText('Acier Live').click()
  await p.getByText(/Stock actuel : 50/).waitFor({ timeout: 6000 })
})
await step('stock: record a stock-out movement', async () => {
  const d = p.getByRole('dialog'); await d.getByLabel('Type de mouvement').click(); await p.getByRole('option', { name: 'Sortie' }).click()
  await d.getByLabel('Quantité', { exact: true }).fill('5'); await d.getByLabel('Motif').fill('Test sortie'); await d.getByRole('button', { name: 'Enregistrer le mouvement' }).click()
  await d.getByRole('status').waitFor({ timeout: 6000 }); console.log('     ' + (await d.getByRole('status').innerText()))
})
await step('purchase invoice: create from confirmed receipt', async () => {
  await p.goto(BASE + '/purchasing/invoices/new'); await p.getByLabel(/Fournisseur avec des BR/).click(); await p.getByRole('option', { name: /Fournisseur Live/ }).click()
  await p.getByRole('checkbox').first().waitFor(); console.log('     due (auto from 45 d):', await p.getByLabel('Échéance').inputValue(), ' estimate:', await p.getByTestId('estimate-ttc').innerText())
  await p.getByLabel('N° facture fournisseur').fill('FF-LIVE-1'); await p.getByRole('button', { name: 'Créer la facture d’achat' }).click(); await p.waitForURL(/\/purchasing\/invoices\/\d+$/, { timeout: 10000 })
  console.log('     server TTC:', await p.getByTestId('total-ttc').innerText())
})
await step('supplier payment: record with auto-allocation', async () => {
  await p.goto(BASE + '/purchasing/payments'); await p.getByRole('button', { name: 'Nouveau règlement' }).click()
  const d = p.getByRole('dialog'); await d.getByLabel('Fournisseur avec des factures ouvertes').click(); await p.getByRole('option', { name: /Fournisseur Live/ }).click()
  await d.getByRole('row').nth(1).getByLabel('Montant').fill('200'); await d.getByRole('row').nth(1).getByLabel('Référence').fill('VIR-LIVE')
  await d.getByRole('button', { name: 'Enregistrer le règlement' }).click(); await p.getByRole('status').waitFor({ timeout: 8000 })
  await p.getByText(/PF-/).first().waitFor()
})

// ---------- Ventes extras ----------
await step('pricing: add 10% customer discount, simulate', async () => {
  await p.goto(BASE + '/sales/pricing'); await p.getByRole('button', { name: 'Nouvelle condition' }).click()
  const d = p.getByRole('dialog'); await d.getByLabel('Type').click(); await p.getByRole('option', { name: 'Remise client' }).click()
  await d.getByLabel('Client', { exact: true }).click(); await p.getByRole('option', { name: /Client Live/ }).click(); await d.getByLabel('Valeur').fill('10')
  await d.getByRole('button', { name: 'Enregistrer' }).click(); await p.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 })
  const sim = p.getByRole('region', { name: 'Simulateur de prix' })
  await sim.getByLabel('Produit à chiffrer').click(); await p.getByRole('option', { name: /Bracket/ }).first().click()
  await sim.getByLabel('Client concerné').click(); await p.getByRole('option', { name: /Client Live/ }).click()
  await sim.getByRole('button', { name: 'Calculer le prix' }).click(); await sim.getByTestId('sim-unit').waitFor(); console.log('     simulated unit price:', await sim.getByTestId('sim-unit').innerText(), '(catalogue 125,500)')
})
await step('credit note: create on the issued invoice', async () => {
  await p.goto(BASE + '/sales/invoices'); await p.getByText('Client Live SARL').first().click(); await p.waitForURL(/\/sales\/invoices\/\d+$/)
  await p.getByRole('button', { name: 'Créer un avoir' }).click(); const d = p.getByRole('dialog'); await d.getByLabel('À créditer').first().waitFor({ timeout: 8000 })
  await d.getByLabel('À créditer').first().fill('1'); await d.getByLabel('Motif de l’avoir').fill('Pièce défectueuse')
  await d.getByRole('button', { name: 'Enregistrer l’avoir' }).click(); await p.getByRole('status').waitFor({ timeout: 8000 }); console.log('     ' + (await p.getByRole('status').innerText()))
})
console.log('--- API errors during run:'); console.log(bad.length ? bad.join('\n') : 'none')
console.log(`--- ${results.filter((r) => r[1]).length}/${results.length} steps passed`)
await b.close()
