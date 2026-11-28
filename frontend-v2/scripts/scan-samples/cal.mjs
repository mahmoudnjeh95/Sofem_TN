// Calendrier: every endpoint it reads (/api/of, /api/achats/{da,bc,br}, /api/qualite/controles,
// /api/maintenance, /api/planning) is already sampled by scan-sample-production.mjs, contrast-scan.mjs
// or mon.mjs. Samples are merged by path with Object.assign, so they are not repeated here.
export const SAMPLE = {}

export const STATES = [
  ['/calendar (event drawer)', async (p) => {
    await p.getByRole('button', { name: /^Ordre de fabrication/ }).first().click()
    await p.waitForTimeout(400)
  }],
  ['/calendar (agenda view)', async (p) => {
    await p.getByRole('button', { name: 'Agenda' }).click()
    await p.waitForTimeout(300)
  }],
  ['/calendar (maintenance type on)', async (p) => {
    await p.getByRole('button', { name: /^Maintenance/ }).click()
    await p.waitForTimeout(300)
  }],
]
