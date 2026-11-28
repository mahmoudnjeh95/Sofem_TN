import { groupByDay, localDay, localTime, mapRows, monthWeeks, routeFor, shiftMonth } from './calendarLogic'

describe('local dates', () => {
  test('a date-only value keeps its calendar day (no UTC shift)', () => {
    expect(localDay('2026-03-01')).toBe('2026-03-01')
    expect(localDay('2026-02-28')).toBe('2026-02-28')
  })
  test('a naive wall-clock stamp keeps the day and time the planner typed', () => {
    expect(localDay('2026-03-31T23:30:00')).toBe('2026-03-31')
    expect(localTime('2026-03-31T23:30:00')).toBe('23:30')
  })
  test('an offset-aware stamp is converted to the local day and time', () => {
    const iso = new Date(2026, 2, 1, 0, 30).toISOString()
    expect(localDay(iso)).toBe('2026-03-01')
    expect(localTime(iso)).toBe('00:30')
  })
  test('empty or invalid values give null', () => {
    expect(localDay(null)).toBeNull()
    expect(localDay('')).toBeNull()
    expect(localDay('pas une date')).toBeNull()
    expect(localTime('2026-03-01')).toBeNull()
  })
})

describe('month grid (Monday first)', () => {
  test('February 2026 starts on a Sunday: six leading cells, five weeks, ends on 1 March', () => {
    const weeks = monthWeeks(2026, 1, '2026-11-28')
    const cells = weeks.flat()
    expect(weeks).toHaveLength(5)
    expect(cells[0].date).toBe('2026-01-26')
    expect(cells[0].inMonth).toBe(false)
    expect(cells[cells.length - 1].date).toBe('2026-03-01')
    expect(cells.filter((c) => c.inMonth).map((c) => c.day)).toEqual(Array.from({ length: 28 }, (_, i) => i + 1))
  })
  test('February 2028 (leap year) has 29 days in the grid', () => {
    const cells = monthWeeks(2028, 1, '2026-11-28').flat()
    expect(cells.filter((c) => c.inMonth)).toHaveLength(29)
    expect(cells.find((c) => c.date === '2028-02-29')?.inMonth).toBe(true)
    expect(cells[0].date).toBe('2028-01-31')
  })
  test('a month starting on Monday has no leading cells', () => {
    const weeks = monthWeeks(2025, 8, '2026-11-28')
    expect(weeks[0][0]).toMatchObject({ date: '2025-09-01', inMonth: true, day: 1 })
    expect(weeks.flat()[weeks.flat().length - 1].date).toBe('2025-10-05')
  })
  test('marks only today as today and the weekend days', () => {
    const cells = monthWeeks(2026, 10, '2026-11-28').flat()
    expect(cells.filter((c) => c.isToday).map((c) => c.date)).toEqual(['2026-11-28'])
    expect(cells.find((c) => c.date === '2026-11-28')).toMatchObject({ isWeekend: true })
    expect(cells.find((c) => c.date === '2026-11-30')).toMatchObject({ isWeekend: false })
  })
})

describe('month navigation', () => {
  test('December rolls over to January of the next year, and back', () => {
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 })
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, month: 11 })
    expect(shiftMonth(2026, 4, 0)).toEqual({ year: 2026, month: 4 })
  })
})

describe('mapping API rows to events', () => {
  test('an OF is placed on its due date, with its number and client', () => {
    const [ev] = mapRows('of', [{ id: 4, numero: 'OF-2026-0004', statut: 'APPROVED', priorite: 'URGENT', produit_nom: 'Bague', client_nom: 'STEG', quantite: 12, date_echeance: '2026-02-28' }])
    expect(ev).toMatchObject({ type: 'of', id: 4, date: '2026-02-28', time: null, number: 'OF-2026-0004', title: 'Bague', status: 'APPROVED', route: '/production/work-orders/4' })
    expect(ev.details.map((d) => d.value)).toEqual(expect.arrayContaining(['STEG', '12', 'URGENT']))
  })
  test('rows without a date are skipped; non-array payloads give nothing', () => {
    expect(mapRows('of', [{ id: 1, numero: 'OF-1', statut: 'DRAFT', date_echeance: null }])).toEqual([])
    expect(mapRows('maint', { error: 'boom', data: [] })).toEqual([])
    expect(mapRows('bc', undefined)).toEqual([])
  })
  test('a delivery-type document uses its own date field', () => {
    const [bc] = mapRows('bc', [{ id: 7, numero: 'BC-7', statut: 'ENVOYE', fournisseur: 'Acier SA', date_livraison_prevue: '2026-03-01' }])
    expect(bc).toMatchObject({ date: '2026-03-01', title: 'Acier SA', route: '/purchasing/orders/7' })
    const [br] = mapRows('br', [{ id: 3, numero: 'BR-3', statut: 'COMPLET', date_reception: '2026-03-04', bc_numero: 'BC-7' }])
    expect(br).toMatchObject({ date: '2026-03-04', route: '/purchasing/receipts/3' })
    const [da] = mapRows('da', [{ id: 2, numero: 'DA-2', statut: 'PENDING', description: 'Tôle', date_besoin: '2026-02-01' }])
    expect(da).toMatchObject({ date: '2026-02-01', title: 'Tôle', route: '/purchasing/requests' })
  })
  test('a maintenance order uses date_planifiee and a QC uses date_control', () => {
    const [m] = mapRows('maint', [{ id: 9, om_numero: 'OM-9', titre: 'Graissage', statut: 'PLANIFIE', date_planifiee: '2026-05-10' }])
    expect(m).toMatchObject({ date: '2026-05-10', number: 'OM-9', route: '/production/maintenance' })
    const [q] = mapRows('qc', [{ id: 5, cq_numero: 'CQ-5', statut: 'CONFORME', date_control: '2026-05-11', of_numero: 'OF-1' }])
    expect(q).toMatchObject({ date: '2026-05-11', number: 'CQ-5', route: '/production/quality' })
  })
  test('a planning slot keeps its local start time and end time', () => {
    const [s] = mapRows('slot', [{ id: 8, of_numero: 'OF-2', machine_nom: 'Tour CNC', statut: 'PLANIFIE', date_debut: '2026-03-05T08:00:00', date_fin: '2026-03-05T10:30:00' }])
    expect(s).toMatchObject({ date: '2026-03-05', time: '08:00', endTime: '10:30', route: '/production/planning' })
  })
})

describe('grouping', () => {
  test('groups by day, all-day first, then by start time', () => {
    const events = [
      ...mapRows('slot', [{ id: 1, machine_nom: 'A', date_debut: '2026-03-05T14:00:00', date_fin: '2026-03-05T15:00:00' }, { id: 2, machine_nom: 'B', date_debut: '2026-03-05T08:00:00', date_fin: '2026-03-05T09:00:00' }]),
      ...mapRows('of', [{ id: 3, numero: 'OF-3', statut: 'DRAFT', date_echeance: '2026-03-05' }]),
    ]
    const day = groupByDay(events).get('2026-03-05')!
    expect(day.map((e) => e.key)).toEqual(['of-3', 'slot-2', 'slot-1'])
    expect(groupByDay(events).has('2026-03-06')).toBe(false)
  })
})

describe('routes', () => {
  test('each document links to its v2 page', () => {
    expect(routeFor('of', 1)).toBe('/production/work-orders/1')
    expect(routeFor('bc', 7)).toBe('/purchasing/orders/7')
    expect(routeFor('br', 3)).toBe('/purchasing/receipts/3')
    expect(routeFor('da', 2)).toBe('/purchasing/requests')
    expect(routeFor('qc', 5)).toBe('/production/quality')
    expect(routeFor('maint', 9)).toBe('/production/maintenance')
    expect(routeFor('slot', 8)).toBe('/production/planning')
  })
})
