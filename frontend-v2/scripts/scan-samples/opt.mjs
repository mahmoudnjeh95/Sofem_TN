// Canned data for the Administration > Types d'opérations screen (imported by contrast-scan.mjs).
export const SAMPLE = {
  '/api/operation-types/all': [
    { id: 1, nom: 'Usinage', description: 'Enlèvement de matière (tournage, fraisage)', ordre: 1, actif: true, created_at: '2026-01-10T08:00:00', updated_at: '2026-01-10T08:00:00' },
    { id: 2, nom: 'Assemblage', description: null, ordre: 2, actif: true, created_at: '2026-01-10T08:00:00', updated_at: '2026-01-10T08:00:00' },
    { id: 3, nom: 'Soudure', description: 'MIG/MAG et TIG', ordre: 3, actif: true, created_at: '2026-02-14T09:30:00', updated_at: '2026-02-14T09:30:00' },
    { id: 4, nom: 'Peinture', description: 'Ancienne cabine', ordre: 4, actif: false, created_at: '2026-01-10T08:00:00', updated_at: '2026-06-02T11:00:00' },
  ],
}

const click = (text) => async (p) => { await p.getByText(text, { exact: false }).first().click(); await p.waitForTimeout(500) }

export const STATES = [
  ['/admin/operation-types (drawer)', click('Usinage')],
  ['/admin/operation-types (new, errors)', async (p) => { await p.getByRole('button', { name: /Nouvelle opération|New operation/ }).click(); await p.getByRole('button', { name: /Enregistrer|Save/ }).click(); await p.waitForTimeout(300) }],
  ['/admin/operation-types (delete confirm)', async (p) => { await p.getByText('Soudure').first().click(); await p.getByRole('button', { name: /^(Supprimer|Delete)$/ }).click(); await p.waitForTimeout(300) }],
]
