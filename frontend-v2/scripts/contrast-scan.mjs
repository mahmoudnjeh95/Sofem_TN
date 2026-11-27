// Visits every route in both themes and fails if any visible text is below WCAG AA contrast.
// Usage: BASE_URL=http://localhost:5173/app npm run contrast   (SCAN_SELFTEST=1 must exit non-zero)
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const BASE = (process.env.BASE_URL ?? 'http://localhost:5173/app').replace(/\/$/, '')
const nav = readFileSync(new URL('../src/app/nav.ts', import.meta.url), 'utf8')
const routes = ['/login', ...[...nav.matchAll(/item\('[^']+',\s*\w+,\s*'([^']+)'/g)].map((m) => m[1])]

/** Runs in the page: returns [{text, selector, ratio, need}] for failing elements. */
function scan() {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return { r, g, b, a } }
  const over = (top, bottom) => { const a = top.a + bottom.a * (1 - top.a); return { r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / a, g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / a, b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / a, a } }
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const bgOf = (el) => {
    const stack = []
    for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 0.99) break } }
    let acc = { r: 255, g: 255, b: 255, a: 1 }
    if (!stack.length || stack[stack.length - 1].a < 0.99) { const root = parse(getComputedStyle(document.body).backgroundColor); if (root && root.a > 0) acc = root }
    for (let i = stack.length - 1; i >= 0; i--) acc = over(stack[i], acc)
    return acc
  }
  const out = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const seen = new Set()
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.textContent.trim()
    const el = n.parentElement
    if (!text || !el || seen.has(el)) continue
    seen.add(el)
    const cs = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0 || rect.width < 2 || rect.height < 2) continue
    if (el.closest('[disabled],[aria-disabled=true],.sr-only')) continue
    const fg = parse(cs.color)
    if (!fg) continue
    const bg = bgOf(el)
    const f = over(fg, bg)
    const [l1, l2] = [lum(f), lum(bg)].sort((a, b) => b - a)
    const ratio = (l1 + 0.05) / (l2 + 0.05)
    const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700
    const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5
    if (ratio < need) out.push({ text: text.slice(0, 40), selector: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''), ratio: +ratio.toFixed(2), need })
  }
  return out
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' })
let failures = 0
for (const theme of ['dark', 'light']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme })
  await ctx.addInitScript((t) => {
    localStorage.setItem('sofem-theme', t)
    if (!location.pathname.endsWith('/login')) { localStorage.setItem('token', 'scan'); localStorage.setItem('role', 'ADMIN'); localStorage.setItem('prenom', 'Scan') }
  }, theme)
  const page = await ctx.newPage()
  const states = []
  for (const r of routes) states.push([r, async () => {}])
  states.push(['/ (palette open)', async (p) => { await p.keyboard.press('Control+k') }])
  states.push(['/sales/quotes (client list open)', async (p) => { await p.getByLabel('Client').click() }])
  for (const [label, act] of states) {
    const path = label.split(' ')[0]
    await page.goto(BASE + (path === '/' ? '/' : path), { waitUntil: 'networkidle' })
    await page.waitForTimeout(150)
    await act(page)
    // SCAN_SELFTEST=1 injects deliberately unreadable text: the scan must then fail.
    if (process.env.SCAN_SELFTEST) await page.addStyleTag({ content: 'h1,h2{color:#6b7280!important}' })
    await page.waitForTimeout(150)
    const bad = await page.evaluate(scan)
    for (const b of bad) { failures++; console.log(`FAIL [${theme}] ${label}: "${b.text}" <${b.selector}> ${b.ratio} < ${b.need}`) }
  }
  await ctx.close()
}
await browser.close()
console.log(failures ? `\n${failures} contrast failure(s)` : `\nOK: ${routes.length + 2} views x 2 themes, no contrast failures`)
process.exit(failures ? 1 : 0)
