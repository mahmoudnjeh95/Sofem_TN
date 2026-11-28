// Canned data for Finance > Trésorerie (contrast scanner).
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

export const SAMPLE = {
  '/api/analytics/cashflow': {
    summary: { total_entrees: 18400, total_sorties: 9120.5, solde_net: 9279.5, en_attente: 5300 },
    flux: [
      { date: day(-40), type: 'ENTREE', numero: 'ENC', tiers: 'Encaissement client', montant: 8000, statut: 'Reçu', mois: day(-40).slice(0, 7) },
      { date: day(-31), type: 'SORTIE', numero: 'FA', tiers: 'Acier du Sud', montant: 3120.5, statut: 'Payée', mois: day(-31).slice(0, 7) },
      { date: day(-20), type: 'ENTREE', numero: 'ENC', tiers: 'Encaissement client', montant: 10400, statut: 'Reçu', mois: day(-20).slice(0, 7) },
      { date: day(-12), type: 'SORTIE', numero: 'PF', tiers: 'Bronze Maghreb', montant: 4000, statut: 'Payée', mois: day(-12).slice(0, 7) },
      { date: day(-4), type: 'SORTIE', numero: 'LC', tiers: 'Visserie Sfax', montant: 2000, statut: 'Payée', mois: day(-4).slice(0, 7) },
    ],
  },
  '/api/tresorerie/dashboard': { cheques: { montant_a_soumettre: 1500, montant_soumis: 2300 }, lettres: { montant_a_soumettre: 900, montant_soumis: 0 }, pendants: { count: 2, montant: 1500 }, jours_avant_soumission: 3 },
  '/api/tresorerie/cheques': [
    { id: 1, numero: 'CH-0001', banque: 'BIAT', montant: 1500, devise: 'TND', client_id: 1, client_name: 'Alpha SA', statut: 'A_SOUMETTRE', date_recu: day(-6) },
    { id: 2, numero: 'CH-0002', banque: 'STB', montant: 2300, devise: 'TND', client_id: 2, client_name: 'Beta Industrie', statut: 'SOUMIS', date_recu: day(-15), date_soumis: day(-10), reference_banque: 'REM-12' },
    { id: 3, numero: 'CH-0003', banque: 'ATB', montant: 700, devise: 'TND', client_id: 1, client_name: 'Alpha SA', statut: 'REFUSE', date_recu: day(-30) },
    { id: 4, numero: 'CH-0004', banque: 'BNA', montant: 450, devise: 'TND', client_id: 2, client_name: 'Beta Industrie', statut: 'RECU', date_recu: day(-2) },
  ],
  '/api/tresorerie/lettres-change': [{ id: 7, numero: 'LC-0001', montant: 900, devise: 'TND', client_name: 'Alpha SA', fournisseur_name: 'Inconnu', statut: 'RECU', date_recu: day(-3), destination_type: 'BANK' }],
  '/api/tresorerie/especes': [{ id: 4, numero: 'ESP-2026-001', montant: 120, devise: 'TND', client_nom: 'Alpha SA', facture_numero: 'FAC-2026-0003', date_recu: day(-5) }],
  '/api/tresorerie/batches': [
    { id: 3, numero: 'BATCH-2026-001', date_soumis: day(-1), montant_total: 1500, devise: 'TND', statut: 'PLANIFIE' },
    { id: 2, numero: 'BATCH-2026-000', date_soumis: day(-10), montant_total: 2300, devise: 'TND', statut: 'SOUMIS', reference_banque: 'REM-12' },
  ],
}

const tab = (re) => async (p) => { await p.getByRole('tab', { name: re }).click(); await p.waitForTimeout(400) }
export const STATES = [
  ['/finance/treasury (cheques tab)', tab(/Chèques|Cheques/)],
  ['/finance/treasury (cheque drawer)', async (p) => { await tab(/Chèques|Cheques/)(p); await p.getByText('CH-0002').first().click(); await p.waitForTimeout(400) }],
  ['/finance/treasury (cheque delete confirm)', async (p) => { await tab(/Chèques|Cheques/)(p); await p.getByText('CH-0001').first().click(); await p.getByRole('button', { name: /Supprimer le chèque|Delete cheque/ }).click(); await p.waitForTimeout(300) }],
  ['/finance/treasury (new deposit)', async (p) => { await tab(/Remises|Bank deposits/)(p); await p.getByRole('button', { name: /Nouvelle remise|New deposit/ }).click(); await p.waitForTimeout(400) }],
]
