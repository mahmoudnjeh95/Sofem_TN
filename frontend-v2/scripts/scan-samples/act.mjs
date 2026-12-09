// Canned data for the Pilotage > Activité audit page (imported by contrast-scan.mjs).
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const at = (n, h = 9) => `${day(n)}T${String(h).padStart(2, '0')}:15:00`

const ROWS = [
  { id: 101, action: 'UPDATE', entity_type: 'MACHINE', entity_id: 3, document_numero: 'MCH-0003', user_id: 5, user_nom: 'Chef', user_prenom_db: 'Karim', user_nom_db: 'Chef',
    old_value: { statut: 'OPERATIONNELLE', atelier: 'Atelier A' }, new_value: { statut: 'EN_PANNE', atelier: 'Atelier A' }, changes_summary: 'Statut : OPERATIONNELLE → EN_PANNE', created_at: at(0, 9) },
  { id: 102, action: 'CREATE', entity_type: 'OF', entity_id: 12, document_numero: 'OF-2026-0012', user_id: 5, user_nom: 'Chef', user_prenom_db: 'Karim', user_nom_db: 'Chef',
    old_value: null, new_value: { produit: 'Axe transmission Ø120', quantite: 10 }, changes_summary: 'OF créé', created_at: at(0, 8) },
  { id: 103, action: 'DELETE', entity_type: 'MATERIAU', entity_id: 7, document_numero: 'M-007', user_id: null, user_nom: 'Système', old_value: { nom: 'Visserie M12', stock_actuel: 0 }, new_value: null, changes_summary: 'Matériau supprimé', created_at: at(-1, 17) },
]

export const SAMPLE = {
  '/api/auth/activity-logs': { total: ROWS.length, offset: 0, limit: 200, rows: ROWS, has_more: false },
  '/api/auth/activity-logs/stats': {
    by_action_type: [
      { action: 'CREATE', entity_type: 'OF', count: 4 },
      { action: 'UPDATE', entity_type: 'MACHINE', count: 2 },
      { action: 'DELETE', entity_type: 'MATERIAU', count: 1 },
    ],
    top_active_users: [{ user_nom: 'Chef', activity_count: 6 }],
  },
  '/api/auth/users': [{ id: 5, nom: 'Chef', prenom: 'Karim', role: 'CHEF_ATELIER', actif: true }],
}

export const STATES = [
  ['/activity (drawer)', async (p) => {
    await p.getByText('Statut : OPERATIONNELLE').first().click()
    await p.waitForTimeout(400)
  }],
  ['/activity (user filter open)', async (p) => {
    await p.getByLabel('Utilisateur', { exact: true }).click()
    await p.waitForTimeout(300)
  }],
]
