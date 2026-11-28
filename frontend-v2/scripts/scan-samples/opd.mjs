// Operator page (/operator). Rendered regardless of role (the scanner logs in as ADMIN, who sees every operation).
// '/api/of' is deliberately NOT redefined here: the production/monitoring samples already provide the OF list with operations.
const at = (h) => `${new Date().toISOString().slice(0, 10)}T${String(h).padStart(2, '0')}:00:00`

export const SAMPLE = {
  '/api/shifts/start': { already_started: true, id: 1, user_id: 1, start_time: at(7) },
  '/api/shifts/ping': { ok: true },
  '/api/dashboard/operator/1/alerts': {
    alerts: [
      { type: 'STOCK_WARNING', severity: 'CRITICAL', message: 'Stock insuffisant: Tôle acier S355 (0.0/20.0 m²)', task_numero: 'OF-0007' },
      { type: 'SCHEDULE_OVERDUE', severity: 'WARNING', message: 'Tâche en retard: OF-0007 (30h de retard)', task_numero: 'OF-0007' },
      { type: 'STOCK_LOW', severity: 'WARNING', message: 'Stock faible: Visserie M12 (3.0 < 5.0)' },
    ],
    total: 3,
  },
  '/api/dashboard/operator/1/material-status': {
    current_task: 'OF-0007',
    materials: [
      { name: 'Tôle acier S355', unit: 'm²', needed: '20.0', available: '0.0', status: 'MISSING' },
      { name: 'Bronze CuSn8', unit: 'kg', needed: '5.0', available: '3.0', status: 'LOW' },
      { name: 'Visserie M12', unit: 'boîte', needed: '2.0', available: '12.0', status: 'OK' },
    ],
  },
}

// Link the scan session to operator 1 so the alerts / materials column is shown, then reload.
const withOperator = async (p) => {
  await p.evaluate(() => localStorage.setItem('operateur_id', '1'))
  await p.reload({ waitUntil: 'networkidle' })
}

export const STATES = [
  ['/operator (alerts and materials)', withOperator],
  ['/operator (finish confirmation)', async (p) => {
    await withOperator(p)
    await p.getByRole('button', { name: /^(Terminer|Finish)$/ }).first().click()
    await p.waitForTimeout(300)
  }],
  ['/operator (report a problem)', async (p) => {
    await p.getByRole('button', { name: /Signaler un problème|Report a problem/ }).click()
    await p.getByRole('radio', { name: /Non-conformité|Non-conformity/ }).click()
    await p.getByRole('button', { name: /^(Envoyer|Send)$/ }).click()
    await p.waitForTimeout(300)
  }],
  ['/operator (end of shift)', async (p) => {
    await p.getByRole('button', { name: /Terminer mon shift|End my shift/ }).click()
    await p.waitForTimeout(300)
  }],
]
