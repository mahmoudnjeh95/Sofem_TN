// usage: node scripts/add-i18n.mjs file.txt   (lines: key|fr|en)
import fs from 'node:fs'
const rows = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((l) => l.split('|'))
for (const [lang, idx] of [['fr', 1], ['en', 2]]) {
  const p = new URL(`../src/i18n/${lang}.json`, import.meta.url)
  const o = JSON.parse(fs.readFileSync(p, 'utf8'))
  for (const r of rows) o[r[0]] = r[idx]
  fs.writeFileSync(p, JSON.stringify(o, null, 2))
}
