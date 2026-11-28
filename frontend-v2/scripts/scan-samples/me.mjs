// Canned data for Pilotage > Mon espace (/my-space).
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const at = (n, h = 8) => `${day(n)}T${String(h).padStart(2, '0')}:00:00`

export const SAMPLE = {
  '/api/auth/me': { id: 7, sub: '7', role: 'OPERATOR', nom: 'Trabelsi', prenom: 'Sami', operateur_id: 3, mfa_verified: true, auth_method: 'password' },
  '/api/notifications': {
    total: 4, danger: 2, warning: 1, info: 1, refreshed_at: '10:00',
    items: [
      { type: 'retard', level: 'danger', icon: 'retard', doc_id: 12, title: 'OF en retard — OF-12', detail: 'Axe transmission Ø120 · +2 jour(s) de retard' },
      { type: 'stock', level: 'danger', icon: 'stock', doc_id: 2, title: 'Stock critique — Tôle acier S355', detail: 'Stock: 1 m² / Min: 20 m²' },
      { type: 'bc', level: 'warning', icon: 'bc', title: '2 bon(s) de commande en retard', detail: 'Livraison depassee — verifier Achats > BCs' },
      { type: 'da', level: 'info', icon: 'da', title: '3 demande(s) d’achat a approuver', detail: 'En attente dans Achats > Demandes' },
    ],
  },
  '/api/dashboard/operator/3': { mes_ofs_actifs: 2, ofs_termines: 5, etapes_en_cours: 1, performance: 62.5 },
  '/api/dashboard/operator/3/tasks-timeline': {
    urgent: [{ id: 12, numero: 'OF-12', product: 'Axe transmission Ø120', due_at: at(0, 14), priority: 'URGENT', progress: '1/3', progress_pct: 33, status: 'IN_PROGRESS' }],
    today: [],
    this_week: [{ id: 14, numero: 'OF-14', product: 'Bague bronze Ø45', due_at: at(3), priority: 'NORMAL', progress: '0/2', progress_pct: 0, status: 'PENDING' }],
  },
  '/api/dashboard/operator/3/alerts': { alerts: [{ type: 'STOCK_WARNING', severity: 'CRITICAL', message: 'Stock insuffisant: Tôle acier S355 (0.0/4.0 m²)', task_numero: 'OF-12' }, { type: 'STOCK_LOW', severity: 'WARNING', message: 'Stock faible: Visserie M12 (3.0 < 5.0)' }], total: 2 },
  // /api/approvals comes from apv.mjs (one shared list for both pages).
}

export const STATES = [
  ['/my-space (notifications read)', async (p) => { await p.getByRole('button', { name: /Tout marquer comme lu|Mark all as read/ }).click(); await p.waitForTimeout(300) }],
]
