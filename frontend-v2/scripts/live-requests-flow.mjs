// Live check on a COPY of real data (backend/tests/live_server.py with LIVE_DATABASE_URL): purchase requests, price requests, MRP.
import { chromium } from '@playwright/test'
const BASE = 'http://localhost:8765/app'
const API = 'http://localhost:8765'
const b = await chromium.launch(process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : { channel: 'chrome' })
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const bad = []
p.on('response', async (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.status() >= 400) { let t = ''; try { t = (await r.text()).slice(0, 220) } catch {} bad.push(`${r.request().method()} ${u.pathname} -> ${r.status()} ${t}`) } })
p.on('pageerror', (e) => bad.push('PAGEERROR ' + e.message.slice(0, 150)))
const res = []
const step = async (n, f) => { try { await f(); console.log('OK   ' + n); res.push(true) } catch (e) { console.log('FAIL ' + n + '\n     ' + e.message.split('\n')[0].slice(0, 220) + '\n     alerts: ' + (await p.getByRole('alert').allInnerTexts()).join(' | ').slice(0, 300)); res.push(false) } }
await p.goto(BASE + '/login'); await p.getByLabel('Nom d’utilisateur').fill(process.env.LIVE_USER ?? 'admin'); await p.getByLabel('Mot de passe', { exact: true }).fill(process.env.LIVE_PASSWORD ?? 'Local-Test#2026'); await p.getByRole('button', { name: 'Se connecter' }).click(); await p.waitForURL((u) => !u.pathname.endsWith('/login'))
const tok = await p.evaluate(() => localStorage.getItem('token'))
const get = (path) => p.evaluate(async ([u, t]) => (await fetch(u, { headers: { Authorization: 'Bearer ' + t } })).json(), [API + path, tok])
const mats = (await get('/api/materiaux')).filter((m) => m.fournisseur)

await step('purchase requests: real rows load, every real status opens', async () => {
  await p.goto(BASE + '/purchasing/requests'); await p.getByRole('rowgroup').nth(1).getByRole('row').first().waitFor({ timeout: 20000 })
  const das = await get('/api/achats/da'); const seen = new Set()
  for (const d of das) { if (seen.has(d.statut)) continue; seen.add(d.statut); await p.goto(BASE + '/purchasing/requests'); await p.getByRole('rowgroup').nth(1).getByRole('row').first().waitFor({ timeout: 20000 }); await p.getByPlaceholder('Rechercher dans le tableau…').fill(d.da_numero ?? d.numero); await p.getByText(d.da_numero ?? d.numero, { exact: true }).first().click(); await p.getByRole('dialog').waitFor(); const labelled = !/^[A-Z_]{4,}$/.test((await p.getByRole('dialog').locator('span').first().innerText()).trim()); if (!labelled) throw new Error('raw status shown for ' + d.statut); await p.keyboard.press('Escape') }
  console.log('     statuses opened:', [...seen].join(', '))
})
let newDA
await step('purchase request: create for a real material, then approve (creates BC + BR)', async () => {
  const m = mats[0]; await p.goto(BASE + '/purchasing/requests'); await p.getByRole('button', { name: 'Nouvelle demande d’achat' }).click(); const d = p.getByRole('dialog')
  await d.getByLabel('Article').click(); await p.keyboard.type(m.nom.slice(0, 6)); await p.getByRole('option').first().click()
  console.log('     description auto:', await d.getByLabel('Désignation').inputValue(), '| unit auto:', await d.getByLabel('Unité').inputValue())
  await d.getByLabel('Quantité').fill('7'); await d.getByRole('button', { name: 'Enregistrer la demande' }).click(); await p.getByRole('dialog').waitFor({ state: 'detached', timeout: 10000 })
  const das = await get('/api/achats/da'); newDA = das.find((x) => x.statut === 'PENDING' && x.description === m.nom) ?? das[0]; console.log('     created', newDA.numero ?? newDA.da_numero, newDA.statut)
  await p.getByPlaceholder('Rechercher dans le tableau…').fill(newDA.da_numero ?? newDA.numero); await p.getByText(newDA.da_numero ?? newDA.numero, { exact: true }).first().click(); await p.getByRole('dialog').getByRole('button', { name: 'Approuver' }).click()
  await p.waitForTimeout(2500)
  const status = await p.getByRole('dialog').getByRole('status').allInnerTexts(); const needs = await p.getByRole('dialog').getByText(/Aucun fournisseur n’est associé/).count()
  console.log('     approve result:', status.join(' ') || (needs ? '(no supplier linked: asked for one)' : '(none)'))
  if (needs) { await p.getByRole('dialog').getByLabel('Fournisseur').click(); await p.getByRole('option').first().click(); await p.getByRole('button', { name: 'Approuver avec ce fournisseur' }).click(); await p.getByRole('dialog').getByRole('status').waitFor({ timeout: 10000 }); console.log('     after choosing supplier:', await p.getByRole('dialog').getByRole('status').innerText()) }
})
let dpId
await step('price request: create (2 suppliers, supplier auto-ticked from item), enter offers, order', async () => {
  const m1 = mats[0]; await p.goto(BASE + '/purchasing/rfq/new'); await p.getByRole('checkbox').first().waitFor({ timeout: 15000 })
  const row = p.getByRole('row').nth(1); await row.getByLabel('Article').click(); await p.keyboard.type(m1.nom.slice(0, 6)); await p.getByRole('option').first().click(); await row.getByLabel('Quantité').fill('10')
  const ticked = await p.getByRole('checkbox', { checked: true }).count(); console.log('     suppliers auto-ticked from the item:', ticked)
  const boxes = p.getByRole('checkbox'); const n = await boxes.count(); let extra = 0; for (let i = 0; i < n && extra < 2; i++) { if (!(await boxes.nth(i).isChecked())) { await boxes.nth(i).check(); extra++ } }
  await p.getByLabel('Objet').fill('Test comparaison (copie)'); await p.getByRole('button', { name: 'Créer la demande de prix' }).click(); await p.waitForURL(/\/purchasing\/rfq\/\d+$/, { timeout: 12000 }); dpId = p.url().split('/').pop(); await p.getByLabel(/^Prix /).first().waitFor({ timeout: 15000 })
  const sup = await p.getByRole('row').nth(0).getByRole('columnheader').allInnerTexts(); console.log('     comparison columns:', sup.filter((x) => x && !/·|Désignation|Quantité|Dernier|retenu|^$/.test(x)).join(' | '))
  const priceInputs = p.getByRole('row').nth(1).getByLabel(/^Prix /); const pc = await priceInputs.count(); const prices = [120, 100, 110]
  for (let i = 0; i < pc; i++) await priceInputs.nth(i).fill(String(prices[i]))
  const best = await p.locator('td[data-best="true"]').count(); console.log('     best-price cells highlighted:', best, '(expected 1)')
  const saves = p.getByRole('button', { name: /^Enregistrer l’offre de / }); for (let i = 0; i < (await saves.count()); i++) { await saves.nth(i).click(); await p.getByRole('status').waitFor({ timeout: 8000 }) }
  await p.getByRole('button', { name: 'Commander' }).click(); await p.getByRole('link', { name: /^BC-/ }).first().waitFor({ timeout: 12000 })
  console.log('     orders created:', (await p.getByRole('link', { name: /^BC-/ }).allInnerTexts()).join(', '), '| best total', await p.getByTestId('total-best').innerText())
})
await step('price request: re-open it after ordering — read-only, orders listed', async () => {
  await p.goto(BASE + `/purchasing/rfq/${dpId}`); await p.getByText(/n’est plus ouverte/).waitFor(); await p.getByRole('link', { name: /^BC-/ }).first().waitFor()
})
await step('MRP: real plan, create purchase requests for the suggestions', async () => {
  await p.goto(BASE + '/purchasing/mrp'); await p.getByText(/articles? à réapprovisionner/).first().waitFor({ timeout: 15000 }); console.log('     ' + (await p.getByText(/articles? à réapprovisionner/).first().innerText()))
  const create = p.getByRole('button', { name: /^Créer les demandes d’achat/ })
  if (!(await create.count())) console.log('     nothing to replenish: no create button (expected)')
  else if (console.log('     button:', await create.innerText()), !/\(0\)/.test(await create.innerText())) { await create.click(); await p.getByRole('status').waitFor({ timeout: 12000 }); console.log('     ' + (await p.getByRole('status').innerText())) }
  await p.goto(BASE + '/purchasing/requests'); await p.getByText('NORMALE', { exact: true }).count().then((c) => console.log('     raw "NORMALE" shown:', c))
})
console.log('--- API errors:'); console.log(bad.length ? bad.join('\n') : 'none')
console.log(`--- ${res.filter(Boolean).length}/${res.length} steps passed`)
await b.close()
