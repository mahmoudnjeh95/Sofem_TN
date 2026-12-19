/** One-page monthly report card drawn straight to a PNG (no screenshot library): KPIs, top actions, receivables age. */
export type CardData = {
  title: string; subtitle: string; rtl: boolean
  kpis: { label: string; value: string; tone?: 'good' | 'bad' }[]
  actionsTitle: string; actions: string[]
  ageTitle: string; ageing: { label: string; amount: number; text: string }[]
  footer: string
}

export function drawReportCard(d: CardData): HTMLCanvasElement {
  const W = 1200, H = 1500, pad = 70
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const x = c.getContext('2d')!
  const css = getComputedStyle(document.documentElement)
  const col = (v: string, fb: string) => css.getPropertyValue(v).trim() || fb
  const accent = col('--color-accent', '#0f766e'), fg = col('--color-fg', '#111827'), muted = col('--color-muted', '#6b7280')
  const danger = col('--color-danger', '#dc2626'), success = col('--color-success', '#16a34a'), line = col('--color-line', '#e5e7eb')
  x.direction = d.rtl ? 'rtl' : 'ltr'
  const ax = d.rtl ? W - pad : pad
  x.textAlign = d.rtl ? 'right' : 'left'
  const font = (px: number, w = 400) => { x.font = `${w} ${px}px system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif` }

  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H)
  x.fillStyle = accent; x.fillRect(0, 0, W, 190)
  x.fillStyle = '#fff'; font(54, 700); x.fillText(d.title, ax, 95)
  font(28); x.fillText(d.subtitle, ax, 145)

  // KPI tiles (2 x 2)
  const tw = (W - pad * 2 - 30) / 2, th = 170
  d.kpis.slice(0, 4).forEach((k, i) => {
    const tx = pad + (i % 2) * (tw + 30), ty = 235 + Math.floor(i / 2) * (th + 30)
    x.fillStyle = '#f8fafc'; x.strokeStyle = line; x.lineWidth = 2
    x.beginPath(); x.roundRect(tx, ty, tw, th, 18); x.fill(); x.stroke()
    const tax = d.rtl ? tx + tw - 28 : tx + 28
    x.fillStyle = muted; font(26); x.fillText(k.label, tax, ty + 54)
    x.fillStyle = k.tone === 'bad' ? danger : k.tone === 'good' ? success : fg; font(46, 700); x.fillText(k.value, tax, ty + 122)
  })

  // Actions
  let y = 235 + 2 * (th + 30) + 40
  x.fillStyle = fg; font(36, 700); x.fillText(d.actionsTitle, ax, y); y += 20
  font(27)
  const maxW = W - pad * 2 - 40
  for (const a of d.actions.slice(0, 5)) {
    y += 20
    x.fillStyle = accent; x.beginPath(); x.arc(d.rtl ? W - pad - 8 : pad + 8, y + 22, 7, 0, Math.PI * 2); x.fill()
    x.fillStyle = fg
    const words = a.split(' '); let lineTxt = ''
    for (const w of words) {
      const t = lineTxt ? `${lineTxt} ${w}` : w
      if (x.measureText(t).width > maxW && lineTxt) { x.fillText(lineTxt, d.rtl ? W - pad - 40 : pad + 40, y + 32); y += 38; lineTxt = w } else lineTxt = t
    }
    x.fillText(lineTxt, d.rtl ? W - pad - 40 : pad + 40, y + 32); y += 52
  }

  // Receivables age bars
  y += 70
  x.fillStyle = fg; font(36, 700); x.fillText(d.ageTitle, ax, y); y += 30
  const max = Math.max(1, ...d.ageing.map((a) => a.amount))
  const colors = [success, accent, '#d97706', '#d97706', danger]
  const barMax = W - pad * 2 - 520
  d.ageing.forEach((a, i) => {
    const by = y + i * 62
    x.fillStyle = muted; font(25); x.fillText(a.label, ax, by + 38)
    const bw = Math.max(4, (a.amount / max) * barMax), bx = d.rtl ? W - pad - 190 - bw : pad + 190
    x.fillStyle = colors[i % colors.length]; x.beginPath(); x.roundRect(bx, by + 10, bw, 36, 8); x.fill()
    x.fillStyle = fg; font(24, 600); x.textAlign = d.rtl ? 'right' : 'left'
    x.fillText(a.text, d.rtl ? bx - 14 - 0 : bx + bw + 14, by + 38)
  })

  x.fillStyle = muted; font(22); x.fillText(d.footer, ax, H - 40)
  return c
}

export function downloadCanvas(c: HTMLCanvasElement, name: string) {
  const a = document.createElement('a')
  a.href = c.toDataURL('image/png'); a.download = `${name}.png`; a.click()
}
