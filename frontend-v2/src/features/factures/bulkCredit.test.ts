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
test('already credited, nothing left or no lines: skipped, never guessed', () => {
  expect(fullCreditBody(prep({ avoirs_ttc_deja: 5 }), 5, 'x', 'd')).toEqual({ skip: 'partial' })
  expect(fullCreditBody(prep({ ttc_max: 0 }), 5, 'x', 'd')).toEqual({ skip: 'nothing' })
  expect(fullCreditBody(prep({ lignes: [] }), 5, 'x', 'd')).toEqual({ skip: 'noLines' })
})
