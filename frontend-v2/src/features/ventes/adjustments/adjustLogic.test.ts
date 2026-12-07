import { amountOk, certificatsAttendus, certificatsParMois, certYears, motifOk, r3, retenueAmount, retenueBase } from './adjustLogic'

test('withholding = r3((TTC - timbre) * taux / 100), half up, stamp excluded', () => {
  expect(retenueAmount(1191, 1, 1)).toBe(11.9) // base 1190
  expect(retenueAmount(2380.5, 1, 1.5)).toBe(35.693) // 2379.5 * 1.5% = 35.6925 -> half up
  expect(retenueAmount(301.475, 1, 1)).toBe(3.005) // 300.475 * 1% = 3.00475 -> 3.005
  expect(retenueAmount(1000.001, 0, 1)).toBe(10) // 10.00001 -> 10.000
  expect(retenueAmount(1000.05, 0, 1)).toBe(10.001) // 10.0005 -> half up
  expect(retenueBase(301.475, 1)).toBe(300.475)
  expect(retenueAmount(0.5, 1, 5)).toBe(0)
})
test('r3 and amount rules mirror the API', () => {
  expect(r3(1.0005)).toBe(1.001)
  expect(r3(2.3454)).toBe(2.345)
  expect(amountOk(10, 10)).toBe(true)
  expect(amountOk(10.0004, 10)).toBe(true)
  expect(amountOk(10.001, 10)).toBe(false)
  expect(amountOk(0, 10)).toBe(false)
  expect(motifOk('ab')).toBe(false)
  expect(motifOk(' abc ')).toBe(true)
})

test('certificates received are totalled per month of the certificate date, to the millime', () => {
  const rows = [
    { statut: 'RECU', montant: 0.1, date_certificat: '2026-11-10' },
    { statut: 'RECU', montant: 0.2, date_certificat: '2026-11-28' },
    { statut: 'RECU', montant: 30, date_certificat: '2026-02-01' },
    { statut: 'RECU', montant: 5, date_certificat: '2025-12-31' },
    { statut: 'ATTENDU', montant: 11.9, date_certificat: null },
    { statut: 'ATTENDU', montant: 0.005 },
    { statut: 'ANNULE', montant: 99, date_certificat: '2026-11-01' },
  ]
  expect(certYears(rows)).toEqual([2026, 2025])
  expect(certificatsParMois(rows, 2026)).toEqual({ mois: [{ mois: 2, nb: 1, montant: 30 }, { mois: 11, nb: 2, montant: 0.3 }], nb: 3, montant: 30.3 })
  expect(certificatsParMois(rows, 2024)).toEqual({ mois: [], nb: 0, montant: 0 })
  expect(certificatsAttendus(rows)).toEqual({ nb: 2, montant: 11.905 })
})
