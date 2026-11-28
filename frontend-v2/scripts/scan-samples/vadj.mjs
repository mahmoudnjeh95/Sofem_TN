export const SAMPLE = {
  '/api/retenues': [
    { id: 1, facture_id: 11, client_id: 5, taux: 1, base: 1190, montant: 11.9, numero_certificat: null, date_certificat: null, statut: 'ATTENDU', notes: null, facture_numero: 'FAC-0011', date_facture: '2026-11-02', client_nom: 'Delta Mécanique' },
    { id: 2, facture_id: 12, client_id: 6, taux: 1.5, base: 2000, montant: 30, numero_certificat: 'CR-77', date_certificat: '2026-11-10', statut: 'RECU', notes: null, facture_numero: 'FAC-0012', date_facture: '2026-11-03', client_nom: 'Omega SA' },
  ],
  '/api/abandons': [{ id: 1, numero: 'AB-2026-001', facture_id: 11, client_id: 5, montant: 4.2, motif: 'Petit écart', statut: 'VALIDE', facture_numero: 'FAC-0011', client_nom: 'Delta Mécanique' }],
  '/api/remboursements': [{ id: 1, numero: 'RB-2026-001', client_id: 5, avoir_id: 3, montant: 50, methode: 'VIREMENT', date_remboursement: '2026-11-10', statut: 'VALIDE', client_nom: 'Delta Mécanique', avoir_numero: 'AV-2026-003' }],
}
export const STATES = [
  ['/sales/withholdings (drawer)', async (p) => { await p.getByText('FAC-0011').first().click(); await p.waitForTimeout(300) }],
  ['/sales/write-offs (drawer)', async (p) => { await p.getByText('AB-2026-001').first().click(); await p.waitForTimeout(300) }],
]
