import { resolvePlurals } from './index'

test('each "(s)" follows the number before it (French: 0 and 1 singular)', () => {
  expect(resolvePlurals('1 ligne(s) importée(s), 3 rapprochée(s), 0 déjà importée(s).', 'fr')).toBe('1 ligne importée, 3 rapprochées, 0 déjà importée.')
  expect(resolvePlurals('12 fiche(s) préparée(s).', 'fr')).toBe('12 fiches préparées.')
  expect(resolvePlurals('0 item(s)', 'en')).toBe('0 items')
  expect(resolvePlurals('Valider fiche(s)', 'fr', 2)).toBe('Valider fiches')
})
