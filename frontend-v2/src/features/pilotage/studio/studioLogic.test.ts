import { clientRisk, machineTone, NEUTRAL, simulate, waterfall, weightedDelay, type Client, type Totals } from './studioLogic'

const T: Totals = { revenue: 1000, materials: 400, labour: 200, subcontracting: 50, overhead: 150, margin: 200, margin_pct: 20 }
const L = { revenue: 'R', materials: 'M', labour: 'L', subcontracting: 'S', overhead: 'O', margin: 'Mg' }

test('waterfall steps down from revenue to margin', () => {
  const w = waterfall(T, L)
  expect(w.map((s) => [s.key, s.base, s.value])).toEqual([['revenue', 0, 1000], ['materials', 600, 400], ['labour', 400, 200], ['subcontracting', 350, 50], ['overhead', 200, 150], ['margin', 0, 200]])
})

test('a neutral scenario changes nothing; a price rise goes straight to margin', () => {
  const n = simulate(T, 40, NEUTRAL)
  expect(n.dMargin).toBeCloseTo(0)
  expect(n.margin).toBeCloseTo(200)
  const up = simulate(T, 40, { ...NEUTRAL, price: 5 })
  expect(up.dMargin).toBeCloseTo(50)
  expect(simulate(T, 40, { ...NEUTRAL, materials: 10 }).dMargin).toBeCloseTo(-40)
})

test('paying 10 days earlier frees cash', () => {
  expect(simulate(T, 40, { ...NEUTRAL, payDays: -10 }).dTiedCash).toBeCloseTo(-(1000 / 365) * 10)
  expect(simulate(T, 5, { ...NEUTRAL, payDays: -30 }).tiedCash).toBe(0)
})

test('weighted delay, risk and machine tone', () => {
  const cs = [{ revenue: 300, avg_delay_days: 10 }, { revenue: 100, avg_delay_days: 50 }, { revenue: 500, avg_delay_days: null }] as Client[]
  expect(weightedDelay(cs)).toBeCloseTo(20)
  expect(clientRisk({ revenue: 100, overdue: 100, avg_delay_days: 90 } as Client)).toBe(1)
  expect(clientRisk({ revenue: 100, overdue: 0, avg_delay_days: 0 } as Client)).toBe(0)
  expect(machineTone({ etat: 'EN_PANNE', ops_running: 2 } as never)).toBe('down')
  expect(machineTone({ etat: 'MAINTENANCE', ops_running: 0 } as never)).toBe('maintenance')
  expect(machineTone({ etat: 'OPERATIONNEL', ops_running: 1 } as never)).toBe('running')
  expect(machineTone({ etat: 'OPERATIONNEL', ops_running: 0 } as never)).toBe('idle')
})

import { cashForecast, moneyFlow } from './studioLogic'

test('cash forecast: scheduled vs prudent, and the first week the prudent balance goes negative', () => {
  const today = new Date(2026, 11, 16)   // Wednesday: the week starts Monday 2026-12-14
  const e = { solde_actuel: 100, semaines: [
    { semaine: 'EN_RETARD', entrees: 50, sorties: 0, solde_projete: 0 },
    { semaine: '2026-12-21', entrees: 0, sorties: 200, solde_projete: 0 },
    { semaine: '2027-01-04', entrees: 100, sorties: 0, solde_projete: 0 }] }
  const s = cashForecast(e, 0, 0, today)
  expect(s.points[0]).toMatchObject({ week: '2026-12-14', scheduled: 150, prudent: 150 })
  expect(s.points[1].scheduled).toBe(-50)
  expect(s.points[3].scheduled).toBe(50)
  const p = cashForecast(e, 14, 20, today)    // 2 weeks late, 20 % never paid
  expect(p.points[0].prudent).toBe(100)       // nothing arrives this week
  expect(p.points[2].prudent).toBe(-60)       // 100 - 200 + 40 (overdue 50 x 0.8) arrives week 2
  expect(p.firstNegative?.week).toBe('2026-12-21')
  expect(p.points).toHaveLength(13)
})

test('money flow splits revenue into costs and margin, and is null without revenue', () => {
  const mf = moneyFlow(T, L)!
  expect(mf.nodes.map((n) => n.key)).toEqual(['revenue', 'materials', 'labour', 'subcontracting', 'overhead', 'margin'])
  expect(mf.links.map((l) => l.value)).toEqual([400, 200, 50, 150, 200])
  expect(moneyFlow({ ...T, revenue: 0 }, L)).toBeNull()
})

import { loadTone, weekLabel } from './studioLogic'

test('load tones and week labels', () => {
  expect([0, 50, 70, 71, 100, 101].map(loadTone)).toEqual(['none', 'ok', 'ok', 'busy', 'busy', 'over'])
  expect(weekLabel('2026-12-14', 0)).toBe('14/12')
  expect(weekLabel('2026-12-14', 3)).toBe('04/01')
})
