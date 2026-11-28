import { diffRows, fmtDateTime, hoursForRange, inRange, userName, type ActivityRow } from './activityLogic'

describe('hoursForRange', () => {
  const now = new Date('2026-11-28T12:00:00').getTime()
  test('covers the window from the start of the first day, rounded up to whole hours', () => {
    expect(hoursForRange('2026-11-26', now)).toBe(60)
  })
  test('never asks for less than one hour', () => {
    expect(hoursForRange('2026-11-28', now)).toBe(12)
    expect(hoursForRange('2026-11-29', now)).toBe(1)
  })
})

describe('inRange', () => {
  test('both bounds are whole days, inclusive', () => {
    expect(inRange('2026-11-20T00:00:00', '2026-11-20', '2026-11-22')).toBe(true)
    expect(inRange('2026-11-22T23:59:59', '2026-11-20', '2026-11-22')).toBe(true)
    expect(inRange('2026-11-23T00:00:00', '2026-11-20', '2026-11-22')).toBe(false)
    expect(inRange('2026-11-19T23:59:59', '2026-11-20', '2026-11-22')).toBe(false)
  })
  test('an empty bound is open', () => {
    expect(inRange('2001-01-01T00:00:00', '', '')).toBe(true)
    expect(inRange('2001-01-01T00:00:00', '2026-01-01', '')).toBe(false)
  })
})

describe('diffRows', () => {
  test('lists the union of keys and flags fields whose value differs on the two sides (an added field counts)', () => {
    const d = diffRows({ statut: 'OK', atelier: 'A' }, { statut: 'PANNE', atelier: 'A', notes: 'x' })!
    expect(d.map((r) => [r.key, r.changed])).toEqual([['statut', true], ['atelier', false], ['notes', true]])
    expect(d[0]).toMatchObject({ before: 'OK', after: 'PANNE' })
  })
  test('a creation has no before side, so nothing is flagged as changed', () => {
    const d = diffRows(null, { quantite: 10 })!
    expect(d).toEqual([{ key: 'quantite', before: undefined, after: 10, changed: false }])
  })
  test('JSON strings are parsed; non-object payloads return null so the caller shows them raw', () => {
    expect(diffRows('{"a":1}', '{"a":2}')![0]).toMatchObject({ key: 'a', changed: true })
    expect(diffRows('texte libre', null)).toBeNull()
    expect(diffRows(null, null)).toBeNull()
  })
})

describe('userName and fmtDateTime', () => {
  const base: ActivityRow = { id: 1, action: 'UPDATE', entity_type: 'OF', created_at: '2026-11-27T09:15:00' }
  test('prefers the current user record, then the name stored in the log, then the system label', () => {
    expect(userName({ ...base, user_prenom_db: 'Karim', user_nom_db: 'Chef' }, 'Système')).toBe('Karim Chef')
    expect(userName({ ...base, user_nom: 'Ancien' }, 'Système')).toBe('Ancien')
    expect(userName(base, 'Système')).toBe('Système')
  })
  test('formats a timestamp in the French locale and passes invalid input through', () => {
    expect(fmtDateTime('2026-11-27T09:15:00', 'fr')).toContain('27/11/2026')
    expect(fmtDateTime('pas une date', 'fr')).toBe('pas une date')
  })
})
