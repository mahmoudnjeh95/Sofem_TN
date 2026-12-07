// Live check on a COPY of real data (see backend/tests/live_server.py, LIVE_DATABASE_URL). Writes only to that copy.
import { chromium } from '@playwright/test'
const BASE = 'http://localhost:8765/app'
const API = 'http://localhost:8765'
const b = await chromium.launch(process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : { channel: 'chrome' })
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } })
const p = await ctx.newPage()
const bad = []
p.on('response', async (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.status() >= 400) { let body = ''; try { body = (await r.text()).slice(0, 200) } catch {} bad.push(`${r.request().method()} ${u.pathname}${u.search} -> ${r.status()} ${body}`) } })
p.on('pageerror', (e) => bad.push('PAGEERROR ' + e.message.slice(0, 150)))
const results = []
const step = async (name, fn) => { try { await fn(); console.log('OK   ' + name); results.push(true) } catch (e) { console.log('FAIL ' + name + '\n     ' + e.message.split('\n')[0].slice(0, 220) + '\n     alerts: ' + (await p.getByRole('alert').allInnerTexts()).join(' | ').slice(0, 300)); results.push(false) } }
await p.goto(BASE + '/login'); await p.getByLabel('Nom d’utilisateur').fill(process.env.LIVE_USER ?? 'admin'); await p.getByLabel('Mot de passe', { exact: true }).fill(process.env.LIVE_PASSWORD ?? 'Local-Test#2026'); await p.getByRole('button', { name: 'Se connecter' }).click(); await p.waitForURL((u) => !u.pathname.endsWith('/login'))
const tok = await p.evaluate(() => localStorage.getItem('token'))
const get = (path) => p.evaluate(async ([u, t]) => (await fetch(u, { headers: { Authorization: 'Bearer ' + t } })).json(), [API + path, tok])

const bls = await get('/api/bl'); const ofDraft = bls.filter((x) => x.type_bl === 'OF' && x.statut === 'DRAFT')
await step(`OF delivery note: partial delivery (candidate of ${ofDraft.length} drafts)`, async () => {
  const t = ofDraft.find((x) => Number(x.quantite) >= 2) ?? ofDraft[0]; console.log('     using', t.numero, 'qty', t.quantite)
  await p.goto(BASE + `/sales/delivery/${t.id}`); await p.getByRole('heading', { name: new RegExp(t.numero) }).waitFor()
  console.log('     prefilled recipient/address:', await p.getByLabel('Destinataire').inputValue(), '/', await p.getByLabel('Adresse de livraison').inputValue())
  if (!(await p.getByLabel('Destinataire').inputValue())) await p.getByLabel('Destinataire').fill('Test destinataire')
  if (!(await p.getByLabel('Adresse de livraison').inputValue())) await p.getByLabel('Adresse de livraison').fill('Adresse test')
  await p.getByLabel('Quantité livrée (vide = tout)').fill('1'); await p.getByRole('button', { name: 'Marquer comme livré' }).click()
  await p.getByRole('status').waitFor({ timeout: 10000 }); console.log('     ' + (await p.getByRole('status').innerText()))
})
await step('OF delivery note: full delivery of another draft', async () => {
  const t = ofDraft[ofDraft.length - 1]; await p.goto(BASE + `/sales/delivery/${t.id}`); await p.getByRole('heading', { name: new RegExp(t.numero) }).waitFor()
  if (!(await p.getByLabel('Destinataire').inputValue())) await p.getByLabel('Destinataire').fill('Test destinataire')
  if (!(await p.getByLabel('Adresse de livraison').inputValue())) await p.getByLabel('Adresse de livraison').fill('Adresse test')
  await p.getByRole('button', { name: 'Marquer comme livré' }).click(); await p.getByRole('status').waitFor({ timeout: 10000 }); console.log('     ' + (await p.getByRole('status').innerText()))
})
await step('cancelled/legacy delivery notes open without errors (all statuses)', async () => {
  for (const s of ['ANNULE', 'CANCELLED', 'LIVRE', 'LIVRE_PARTIEL']) { const t = bls.find((x) => x.statut === s); if (!t) continue; await p.goto(BASE + `/sales/delivery/${t.id}`); await p.getByRole('heading', { name: new RegExp(t.numero) }).waitFor(); if (await p.getByRole('button', { name: 'Marquer comme livré' }).count()) throw new Error(`delivery form offered on ${s}`) }
})
const brs = await get('/api/achats/br'); const pending = brs.filter((x) => x.statut === 'EN_ATTENTE' || x.statut === 'PARTIEL')
await step(`goods receipt: confirm a real pending one (${pending.length} pending/partial)`, async () => {
  const t = pending.find((x) => x.statut === 'EN_ATTENTE') ?? pending[0]; console.log('     using', t.numero, t.statut, 'lines', t.lignes.length)
  await p.goto(BASE + `/purchasing/receipts/${t.id}`); await p.getByRole('heading', { name: new RegExp(t.numero) }).waitFor()
  const rows = p.getByRole('row'); const n = await rows.count()
  for (let i = 1; i < n; i++) { const pr = rows.nth(i).getByLabel('Prix unitaire'); if (!(await pr.inputValue())) await pr.fill('10') }
  await p.getByRole('button', { name: 'Confirmer la réception' }).click(); await p.getByRole('status').waitFor({ timeout: 12000 }); console.log('     ' + (await p.getByRole('status').innerText()))
})
await step('goods receipts: every real status opens (read-only for posted)', async () => {
  for (const s of ['COMPLET', 'ANNULE', 'PARTIEL']) { const t = brs.find((x) => x.statut === s); if (!t) continue; await p.goto(BASE + `/purchasing/receipts/${t.id}`); await p.getByRole('heading', { name: new RegExp(t.numero) }).waitFor() }
})
const elig = await get('/api/factures/eligible-ofs')
await step(`invoice from a completed production order (${elig.length} eligible)`, async () => {
  await p.goto(BASE + '/sales/invoices/new'); await p.getByRole('button', { name: 'Depuis un ordre de fabrication' }).click(); await p.getByLabel('Ordre de fabrication terminé').click()
  await p.getByRole('option').first().click(); console.log('     due (auto):', await p.getByLabel('Échéance').inputValue())
  await p.getByRole('button', { name: 'Créer la facture' }).click(); await p.waitForURL(/\/sales\/invoices\/\d+$/, { timeout: 12000 })
  console.log('     invoice TTC (server):', await p.getByTestId('total-ttc').innerText())
})
await step('issue it, then credit by amount (no lines on OF invoices)', async () => {
  await p.getByRole('button', { name: 'Émettre la facture' }).click(); await p.getByRole('status').waitFor({ timeout: 10000 })
  await p.getByRole('button', { name: 'Créer un avoir' }).click(); const d = p.getByRole('dialog')
  const byAmount = await d.getByLabel('Montant HT à créditer').count()
  console.log('     credit-note form mode:', byAmount ? 'by amount' : 'by lines')
  if (byAmount) { await d.getByLabel('Montant HT à créditer').fill('10'); await d.getByLabel('Taux de TVA (%)').fill('19') } else { await d.getByLabel('À créditer').first().fill('1') }
  await d.getByLabel('Motif de l’avoir').fill('Test avoir sur copie'); await d.getByRole('button', { name: 'Enregistrer l’avoir' }).click(); await p.getByRole('status').waitFor({ timeout: 10000 }); console.log('     ' + (await p.getByRole('status').innerText()))
})
const cre = await get('/api/creances/summary')
await step(`receivables: open every real customer (${cre.clients.length})`, async () => {
  for (const c of cre.clients) { await p.goto(BASE + '/sales/receivables'); await p.getByText(c.client_nom, { exact: true }).first().click(); await p.getByRole('dialog').getByRole('button', { name: 'Encaisser' }).waitFor({ timeout: 8000 }); console.log('     ' + c.client_nom + ' due ' + c.total_du + ' ok') }
})
await step('real customers list: 60 rows page, search and open one', async () => {
  await p.goto(BASE + '/sales/customers'); await p.getByText(/60 lignes/).waitFor(); await p.getByPlaceholder('Rechercher dans le tableau…').fill('a'); await p.waitForTimeout(300)
  await p.getByRole('rowgroup').nth(1).getByRole('row').first().click(); await p.getByRole('dialog').getByLabel('Nom').waitFor()
})
await step('quote for a real customer + real product', async () => {
  const cl = (await get('/api/clients'))[0]; const pr = (await get('/api/produits'))[0]
  await p.goto(BASE + '/sales/quotes/new'); await p.getByLabel('Client', { exact: true }).click(); await p.keyboard.type(cl.nom.slice(0, 6)); await p.getByRole('option').first().click()
  const row = p.getByRole('row').nth(1); await row.getByLabel('Article').click(); await p.keyboard.type(pr.nom.slice(0, 5)); await p.getByRole('option').first().click()
  await p.waitForTimeout(1200); const preview = await p.getByTestId('total-ttc').innerText()
  await p.getByRole('button', { name: 'Enregistrer le brouillon' }).click(); await p.waitForURL(/\/sales\/quotes\/\d+$/, { timeout: 10000 })
  const server = await p.getByTestId('total-ttc').innerText(); console.log('     preview', preview, 'server', server, preview === server ? 'MATCH' : 'MISMATCH')
})
console.log('--- API errors during run:'); console.log(bad.length ? bad.join('\n') : 'none')
console.log(`--- ${results.filter(Boolean).length}/${results.length} steps passed`)
await b.close()
