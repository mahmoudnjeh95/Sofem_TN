const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const at = (h) => `${day(0)}T${String(h).padStart(2, '0')}:00:00`

export const SAMPLE = {
  '/api/of': [
    { id: 1, numero: 'OF-2026-0001', statut: 'IN_PROGRESS', produit_nom: 'Axe transmission Ø120', quantite: 10, client_nom: 'STEG', date_echeance: day(-3), created_at: at(8),
      operations: [
        { id: 11, of_id: 1, ordre: 1, operation_nom: 'Tournage', statut: 'COMPLETED', machine_id: 1, machine_nom: 'Tour CNC', operateurs_noms: 'Sami Trabelsi' },
        { id: 12, of_id: 1, ordre: 2, operation_nom: 'Fraisage', statut: 'IN_PROGRESS', debut: at(7), machine_id: 3, machine_nom: 'Presse', operateurs_noms: 'Leila Gharbi' },
        { id: 13, of_id: 1, ordre: 3, operation_nom: 'Contrôle', statut: 'PENDING' },
      ] },
    { id: 2, numero: 'OF-2026-0002', statut: 'IN_PROGRESS', produit_nom: 'Bague bronze Ø45', quantite: 40, date_echeance: day(5), created_at: at(9),
      operations: [{ id: 21, of_id: 2, ordre: 1, operation_nom: 'Fraisage', statut: 'IN_PROGRESS', debut: at(8), machine_id: 1, operateurs_noms: 'Omar Jlassi' }] },
    { id: 3, numero: 'OF-2026-0003', statut: 'COMPLETED', produit_nom: 'Flasque', quantite: 5, created_at: at(6), operations: [] },
  ],
  '/api/machines': [
    { id: 1, code: 'MCH-0001', nom: 'Tour CNC', statut: 'OPERATIONNELLE' },
    { id: 2, code: 'MCH-0002', nom: 'Fraiseuse', statut: 'EN_PANNE' },
    { id: 3, code: 'MCH-0003', nom: 'Presse', statut: 'EN_MAINTENANCE' },
  ],
}

export const STATES = [
  ['/monitor (completed filter)', async (p) => {
    await p.getByLabel('Afficher').click()
    await p.getByRole('option', { name: 'Tous' }).click()
  }],
]
