// Canned data for the real dashboard (/). /api/of, /api/materiaux and /api/creances/summary come from the shared samples.
export const SAMPLE = {
  '/api/dashboard': {
    ordres_actifs: 12, urgents: 2, taux_completion: 62.5, alertes_stock: 3, en_retard: 1,
    graphique: [{ mois: 'Jun 2026', total: 7 }, { mois: 'Jul 2026', total: 9 }, { mois: 'Aug 2026', total: 4 }, { mois: 'Sep 2026', total: 12 }, { mois: 'Oct 2026', total: 8 }, { mois: 'Nov 2026', total: 11 }],
  },
}
export const STATES = [
  ['/ (dashboard)', async (p) => { await p.waitForTimeout(500) }],
]
