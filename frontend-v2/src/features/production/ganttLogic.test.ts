import { barLayout, groupLanes, parseStamp } from './ganttLogic'

test('parses both "YYYY-MM-DD HH:MM:SS" and ISO stamps the same way', () => {
  expect(parseStamp('2026-12-01 08:00:00').getTime()).toBe(parseStamp('2026-12-01T08:00:00').getTime())
})
test('a bar inside the window gets proportional left and width', () => {
  // window: 10 days from 2026-12-01 → each day 10 %
  const b = barLayout({ date_debut: '2026-12-03T00:00:00', date_fin: '2026-12-05T00:00:00' }, '2026-12-01', 10)!
  expect(b.left).toBeCloseTo(20); expect(b.width).toBeCloseTo(20)
  expect(b.clippedStart).toBe(false); expect(b.clippedEnd).toBe(false)
})
test('a bar overlapping the window edges is clipped and flagged', () => {
  const b = barLayout({ date_debut: '2026-11-28T00:00:00', date_fin: '2026-12-03T00:00:00' }, '2026-12-01', 10)!
  expect(b.left).toBe(0); expect(b.width).toBeCloseTo(20); expect(b.clippedStart).toBe(true)
  const c = barLayout({ date_debut: '2026-12-09T00:00:00', date_fin: '2026-12-20T00:00:00' }, '2026-12-01', 10)!
  expect(c.left + c.width).toBeCloseTo(100); expect(c.clippedEnd).toBe(true)
})
test('a bar entirely outside the window is not drawn', () => {
  expect(barLayout({ date_debut: '2026-11-01T00:00:00', date_fin: '2026-11-05T00:00:00' }, '2026-12-01', 10)).toBeNull()
  expect(barLayout({ date_debut: '2026-12-20T00:00:00', date_fin: '2026-12-22T00:00:00' }, '2026-12-01', 10)).toBeNull()
})
test('a very short bar stays visible (minimum width)', () => {
  const b = barLayout({ date_debut: '2026-12-03T08:00:00', date_fin: '2026-12-03T08:30:00' }, '2026-12-01', 30)!
  expect(b.width).toBeGreaterThanOrEqual(1)
})
test('an end before the start does not produce a negative width', () => {
  const b = barLayout({ date_debut: '2026-12-05T00:00:00', date_fin: '2026-12-03T00:00:00' }, '2026-12-01', 10)!
  expect(b.width).toBeGreaterThanOrEqual(1)
})
test('items are grouped into one lane per machine, machine-less items last', () => {
  const lanes = groupLanes([{ id: 1, machine_nom: 'Tour' }, { id: 2, machine_nom: null }, { id: 3, machine_nom: 'Fraiseuse' }, { id: 4, machine_nom: 'Tour' }])
  expect(lanes.map((l) => l.name)).toEqual(['Fraiseuse', 'Tour', null])
  expect(lanes[1].items.map((i) => i.id)).toEqual([1, 4])
})
