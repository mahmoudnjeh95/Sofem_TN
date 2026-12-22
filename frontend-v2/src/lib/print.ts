/** Opens a plain printable page. Text only (no HTML is interpreted). False if the browser blocked the window. */
export function printText(title: string, heading: string[], body: string): boolean {
  const w = window.open('', '_blank')
  if (!w) return false
  const d = w.document
  d.title = title
  const add = (text: string, style: string) => { const el = d.createElement('div'); el.textContent = text; el.setAttribute('style', style); d.body.appendChild(el) }
  d.body.setAttribute('style', 'font-family: Arial, sans-serif; font-size: 12pt; line-height: 1.5; margin: 20mm')
  heading.forEach((h) => add(h, 'text-align: right'))
  add(body, 'white-space: pre-wrap; margin-top: 12mm')
  w.focus()
  w.print()
  return true
}
