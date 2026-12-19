/** Save the chart inside `el` as a PNG: a WebGL canvas as drawn, or a recharts SVG rasterised on a white card. */
export async function exportImage(el: HTMLElement, name: string): Promise<void> {
  const canvas = el.querySelector('canvas')
  let url: string | null = null
  if (canvas) {
    url = canvas.toDataURL('image/png')
  } else {
    const svg = el.querySelector('svg')
    if (!svg) return
    const { width, height } = svg.getBoundingClientRect()
    const clone = svg.cloneNode(true) as SVGElement
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    clone.setAttribute('width', String(width)); clone.setAttribute('height', String(height))
    const style = getComputedStyle(document.documentElement)
    const resolved = new XMLSerializer().serializeToString(clone).replace(/var\((--[\w-]+)\)/g, (_, v) => style.getPropertyValue(v).trim() || '#888')
    const img = new Image()
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(resolved)}`
    await new Promise<void>((ok, ko) => { img.onload = () => ok(); img.onerror = () => ko(new Error('svg')); img.src = src })
    const c = document.createElement('canvas')
    c.width = width * 2; c.height = height * 2
    const ctx = c.getContext('2d')!
    ctx.fillStyle = style.getPropertyValue('--color-surface').trim() || '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(img, 0, 0, c.width, c.height)
    url = c.toDataURL('image/png')
  }
  const a = document.createElement('a')
  a.href = url; a.download = `${name}.png`
  a.click()
}
