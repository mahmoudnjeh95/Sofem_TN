const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

export const SAMPLE = {
  '/api/approvals': [
    { id: 1, document_type: 'FACTURE', document_id: 12, document_numero: 'FAC-2026-0012', action: 'STATUT:ENVOYEE', amount: 15000, statut: 'PENDING', requested_by_nom: 'Sami Trabelsi', requested_role: 'FINANCE', created_at: `${day(-2)}T09:30:00` },
    { id: 2, document_type: 'FACTURE', document_id: 9, document_numero: 'FAC-2026-0009', action: 'STATUT:ENVOYEE', amount: 800, statut: 'APPROVED', requested_by_nom: 'Leila Gharbi', requested_role: 'FINANCE', decided_by_nom: 'Admin', created_at: `${day(-10)}T09:30:00` },
    { id: 3, document_type: 'DEVIS', document_id: 4, document_numero: 'DEV-2026-0004', action: 'VALIDATE', amount: 500, statut: 'REJECTED', requested_by_nom: 'Leila Gharbi', motif: 'Trop cher', created_at: `${day(-15)}T09:30:00` },
  ],
}

export const STATES = [
  ['/approvals (drawer)', async (p) => { await p.getByText('FAC-2026-0012').click(); await p.getByRole('dialog').waitFor() }],
  ['/approvals (confirm)', async (p) => { await p.getByText('FAC-2026-0012').click(); await p.getByRole('button', { name: 'Refuser' }).click() }],
]
