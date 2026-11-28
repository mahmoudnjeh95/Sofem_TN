// Canned data for Administration > Utilisateurs (imported by contrast-scan.mjs).
// '/api/auth/users' is also in scan-sample-production.mjs: same fields, plus the ones the backend really returns.
const click = (text) => async (p) => { await p.getByText(text, { exact: false }).first().click(); await p.waitForTimeout(500) }

export const SAMPLE = {
  '/api/auth/users': [
    { id: 1, nom: 'Mabrouk', prenom: 'Hedi', role: 'ADMIN', operateur_id: null, operations_ids: null, actif: true, mfa_enabled: true, sso_provider: null, created_at: '2025-01-10T09:00:00', last_login: '2026-11-27T08:15:00' },
    { id: 2, nom: 'Trabelsi', prenom: 'Sami', role: 'OPERATOR', operateur_id: 2, operations_ids: '1,3', actif: true, mfa_enabled: false, sso_provider: null, created_at: '2025-03-02T10:30:00', last_login: '2026-11-26T14:02:00' },
    { id: 3, nom: 'Gharbi', prenom: 'Leila', role: 'SUPERVISOR', operateur_id: null, operations_ids: null, actif: false, mfa_enabled: false, sso_provider: 'https://sso.example.tn', created_at: '2025-06-15T11:00:00', last_login: null },
    { id: 4, nom: 'Jlassi', prenom: 'Omar', role: 'MANAGER', operateur_id: 3, operations_ids: null, actif: true, mfa_enabled: true, sso_provider: null, created_at: '2025-09-01T08:45:00', last_login: '2026-11-20T07:30:00' },
  ],
  '/api/auth/roles': {
    ADMIN: { label: 'Administrator', level: 5 },
    MANAGER: { label: 'Responsable', level: 4 },
    CHEF_ATELIER: { label: 'Chef Atelier', level: 3 },
    WAREHOUSE_MANAGER: { label: 'Chef Magasin', level: 3 },
    QUALITY_MANAGER: { label: 'Chef Qualité', level: 3 },
    FINANCE: { label: 'Finance', level: 3 },
    SUPERVISOR: { label: 'Superviseur', level: 3 },
    OPERATOR: { label: 'Opérateur', level: 1 },
  },
  '/api/auth/users/2/mfa/setup': { mfa_secret: 'JBSWY3DPEHPK3PXP', otpauth_uri: 'otpauth://totp/SOFEM%20MES:sami?secret=JBSWY3DPEHPK3PXP&issuer=SOFEM%20MES', backup_codes: ['A1B2C3D4', 'E5F6G7H8', 'J9K0L1M2'], mfa_enabled: true },
}

export const STATES = [
  ['/admin/users (drawer)', click('Trabelsi')],
  ['/admin/users (new, errors)', async (p) => { await p.getByRole('button', { name: /Nouvel utilisateur|New user/ }).click(); await p.getByRole('button', { name: /Enregistrer|Save/ }).click(); await p.waitForTimeout(300) }],
  ['/admin/users (deactivate confirm)', async (p) => { await p.getByText('Trabelsi').first().click(); await p.getByRole('button', { name: /Désactiver le compte|Deactivate account/ }).click(); await p.waitForTimeout(400) }],
  ['/admin/users (MFA setup)', async (p) => { await p.getByText('Trabelsi').first().click(); await p.getByRole('button', { name: /Activer le MFA|Enable MFA/ }).click(); await p.waitForTimeout(400) }],
]
