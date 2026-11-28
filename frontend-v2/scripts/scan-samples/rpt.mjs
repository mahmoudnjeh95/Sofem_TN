export const SAMPLE = {
  '/api/rapports/production-mensuelle': [{ mois: '2026-09', total: 9, completes: 8 }, { mois: '2026-10', total: 8, completes: 5 }, { mois: '2026-11', total: 12, completes: 7 }],
  '/api/rapports/operateurs': [{ operateur: 'Sami Trabelsi', specialite: 'Fraisage', total_ops: 14, etapes_completes: 11, duree_moy_min: 42 }, { operateur: 'Leila Gharbi', specialite: 'Soudure', total_ops: 9, etapes_completes: 9, duree_moy_min: 35 }],
  '/api/rapports/stock-alertes': [{ id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_actuel: 12, stock_minimum: 20, pct: 60 }, { id: 7, code: 'M-007', nom: 'Visserie M12', unite: 'boîte', stock_actuel: 0, stock_minimum: 5, pct: 0 }],
}
export const STATES = [
  ['/reports (monthly preview)', async (p) => {
    await p.getByRole('button', { name: /Production mensuelle/ }).click()
    await p.getByRole('button', { name: 'Générer le rapport' }).click()
    await p.getByText('2026-11').first().waitFor()
  }],
  ['/reports (stock alerts)', async (p) => {
    await p.getByRole('button', { name: /Alertes de stock/ }).click()
    await p.getByRole('button', { name: 'Générer le rapport' }).click()
    await p.getByText('Visserie M12').waitFor()
  }],
]
