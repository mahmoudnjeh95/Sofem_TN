import { readBase64 } from './readBase64'

/** What the server takes for a scanned document (5 MB at most, checked there on the content). */
export const SCAN_ACCEPT = 'image/*,application/pdf'
const MAX_SIDE = 2200

/** A file ready to send. Photos are reduced first: a phone takes 5 to 12 MB, a readable page needs a tenth of that. */
export async function scanBody(file: File): Promise<{ filename: string; content_type: string; file_data: string }> {
  if (file.type.startsWith('image/') && file.size > 1_000_000) {
    try {
      const img = await createImageBitmap(file)
      const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)   // a transparent PNG would turn black
      ctx.drawImage(img, 0, 0, c.width, c.height)
      const data = c.toDataURL('image/jpeg', 0.85).split(',')[1]
      if (data) return { filename: file.name.replace(/\.\w+$/, '') + '.jpg', content_type: 'image/jpeg', file_data: data }
    } catch { /* a format this browser cannot read: sent as it is, the server says if it refuses it */ }
  }
  return { filename: file.name, content_type: file.type || 'application/octet-stream', file_data: await readBase64(file) }
}
