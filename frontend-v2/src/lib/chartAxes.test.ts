// House rule: every chart names its axes, says what its bars / curves / points mean (legend) and how to read it (caption).
const sources = import.meta.glob('../**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const files = Object.entries(sources)
  .filter(([p, s]) => !/\.test\./.test(p) && /from 'recharts'/.test(s) && !p.endsWith('analytics/ui.tsx'))
  .map(([p, s]) => ({ p: p.replace('../', ''), s }))
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length

test('the scan finds the app’s charts', () => { expect(files.length).toBeGreaterThanOrEqual(15) })

test.each(files.map((f) => [f.p, f.s] as const))('%s: every axis has a title', (_n, s) => {
  const axes = s.split('\n').filter((l: string) => /<(X|Y)Axis[ \n]/.test(l))
  const bad = axes.filter((l: string) => !/axisX\(|axisY\(|label=/.test(l))
  expect(bad, bad.join('\n')).toEqual([])
})

test.each(files.map((f) => [f.p, f.s] as const))('%s: every chart has a legend or key and a reading caption', (_n, s) => {
  const charts = count(s, /<(BarChart|LineChart|ComposedChart|AreaChart|PieChart|ScatterChart|RadarChart) /g)
  const sankeys = count(s, /<Sankey /g)
  const captions = count(s, /<ChartBox read=|<ChartBox\s[^>]*read=|<ChartCaption>/g)
  const keys = count(s, /<Legend |<ChartKey /g)
  expect(captions).toBeGreaterThanOrEqual(charts + sankeys)
  expect(keys).toBeGreaterThanOrEqual(charts)
})
