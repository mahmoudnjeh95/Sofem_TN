const mk = (n, tva, extra = {}) => ({ numero: n, date_facture: '2026-11-05', tiers: 'Client Alpha', montant_ht: 1000, montant_tva: tva, montant_ttc: 1000 + tva, ...extra })
const detail_ventes = [mk('FAC-2026-0012', 190), mk('FAC-2026-0013', 95, { montant_ht: 500, montant_ttc: 595 }), { numero: 'AV-2026-0002', date_facture: '2026-11-09', tiers: 'Client Alpha (avoir)', montant_ht: -50, montant_tva: -9.5, montant_ttc: -59.5 }]
const detail_achats = [mk('FA-2026-0031', 76, { tiers: 'Acier SA', montant_ht: 400, montant_ttc: 476, source: 'FACTURE' }), mk('BR-2026-0007', 19, { tiers: 'Bronze SARL', montant_ht: 100, montant_ttc: 119, source: 'RECEPTION' }), mk('CH-2026-0004', 12, { tiers: 'STEG (charge)', montant_ht: 63, montant_ttc: 75, source: 'CHARGE' })]
export const SAMPLE = {
  '/api/tva/declaration': {
    periode: { year: 2026, month: 11, start: '2026-11-01', end: '2026-11-30' },
    ventes: { base_ht: 1450, tva: 275.5, nb: 3 }, achats: { base_ht: 563, tva: 107, nb: 3 },
    tva_collectee: 275.5, tva_deductible: 107, tva_due: 168.5, credit_reportable: 0, detail_ventes, detail_achats,
  },
}
export const STATES = [
  ['/finance/vat (quarter)', async (p) => { await p.getByLabel(/Type de période|Period type/).click(); await p.getByRole('option', { name: /Trimestrielle|Quarterly/ }).click(); await p.waitForTimeout(400) }],
]
