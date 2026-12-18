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
