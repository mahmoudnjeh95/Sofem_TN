import { fullCreditBody, isCreditEligible } from './bulkCredit'
import { FAC } from './facturesFixtures'

const line = { id: 7, designation: 'Axe', quantite: 3, prix_unitaire_ht: 10, montant_ht: 30, qte_retour_deja: 0, qte_retour_max: 3, ht_max: 30, stockable: true }
const prep = (o = {}) => ({ lignes: [line], ttc_max: 40, avoirs_ttc_deja: 0, ...o })

test('eligibility: issued and not fully credited only', () => {
  expect(isCreditEligible({ ...FAC, statut: 'ENVOYEE' })).toBe(true)
  expect(isCreditEligible({ ...FAC, statut: 'BROUILLON' })).toBe(false)
  expect(isCreditEligible({ ...FAC, statut: 'ANNULEE' })).toBe(false)
  expect(isCreditEligible({ ...FAC, statut: 'PAYEE', montant_avoir: 300.475 })).toBe(false)   // 301.475 − 1 stamp
  expect(isCreditEligible({ ...FAC, statut: 'PAYEE', montant_avoir: 100 })).toBe(true)
})
test('full credit note: every line, whole quantity, no stock movement', () => {
  expect(fullCreditBody(prep(), 5, '  Erreur ', '2026-12-18')).toEqual({ body: { facture_id: 5, motif: 'Erreur', date_avoir: '2026-12-18', lignes: [{ facture_ligne_id: 7, quantite: 3, action_stock: 'AUCUN' }] } })
})
test('nothing left, or no data to compute the balance: skipped, never guessed', () => {
  expect(fullCreditBody(prep({ ttc_max: 0 }), 5, 'x', 'd')).toEqual({ skip: 'nothing' })
  expect(fullCreditBody(prep({ lignes: [] }), 5, 'x', 'd')).toEqual({ skip: 'noLines' })
  expect(fullCreditBody(prep({ avoirs_ttc_deja: 5 }), 5, 'x', 'd')).toEqual({ skip: 'partial' })   // older server: no qte_max
  expect(fullCreditBody(prep({ lignes: [{ ...line, ht_max: 0, qte_max: 0 }], avoirs_ttc_deja: 5 }), 5, 'x', 'd')).toEqual({ skip: 'nothing' })
})
test('partly credited invoice: the REMAINING quantity of each line, exhausted lines left out', () => {
  const lignes = [{ ...line, qte_max: 1, ht_max: 10 }, { ...line, id: 8, qte_max: 0, ht_max: 0 }]
  expect(fullCreditBody(prep({ lignes, avoirs_ttc_deja: 20, ttc_max: 10 }), 5, 'x', 'd')).toEqual({ body: { facture_id: 5, motif: 'x', date_avoir: 'd', lignes: [{ facture_ligne_id: 7, quantite: 1, action_stock: 'AUCUN' }] } })
})
test('invoice without lines: one credit of the remaining HT amount, none when exhausted', () => {
  expect(fullCreditBody(prep({ lignes: [], sans_lignes: true, ht_max: 80 }), 5, ' m ', 'd')).toEqual({ body: { facture_id: 5, motif: 'm', date_avoir: 'd', montant_ht: 80 } })
  expect(fullCreditBody(prep({ lignes: [], sans_lignes: true, ht_max: 0 }), 5, 'm', 'd')).toEqual({ skip: 'nothing' })
})
