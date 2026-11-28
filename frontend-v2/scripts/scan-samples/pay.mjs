// Canned data for Finance > Paie (imported by the contrast scanner).
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const periode = day(0).slice(0, 7)
const z = { heures_sup: 0, primes: 0, indemnites: 0, absences: 0, irpp: 0, autres_retenues: 0, avances: 0 }
const slip = (id, statut, nom, matricule, base, extra = {}) => {
  const cnss = Math.round(base * 9.18) / 100
  return { id, numero: `SAL-${periode}-${matricule}`, employe_id: id, periode, statut, salaire_base: base, ...z, brut: base, cnss_salarie: cnss, net_a_payer: Math.round((base - cnss) * 1000) / 1000, cnss_patronal: Math.round(base * 16.57) / 100, mode_paiement: 'VIREMENT', matricule, employe_nom: nom, poste: 'Opérateur', avances_disponibles: id === 1 ? 300 : 0, ...extra }
}

export const SAMPLE = {
  '/api/paie/salaires': {
    periode,
    salaires: [
      slip(1, 'BROUILLON', 'Trabelsi Sami', 'EMP-001', 1500, { primes: 100, brut: 1600, cnss_salarie: 146.88, net_a_payer: 1453.12, cnss_patronal: 265.12 }),
      slip(2, 'BROUILLON', 'Gharbi Leila', 'EMP-002', 1100),
      slip(3, 'VALIDE', 'Jlassi Omar', 'EMP-003', 1800),
      slip(4, 'PAYE', 'Ben Ali Hedi', 'EMP-004', 2000, { date_paiement: day(-2), reference: 'VIR-0042' }),
      slip(5, 'ANNULE', 'Mejri Ali', 'EMP-005', 900),
    ],
    totaux: { brut: 6500, cnss_salarie: 596.7, irpp: 0, avances: 0, net_a_payer: 5903.3, cnss_patronal: 1076.9, cout_total: 7576.9 },
    employes_sans_fiche: [{ id: 6, nom: 'Karray Nadia' }],
    taux: { cnss_salarie: 9.18, cnss_patronal: 16.57 },
  },
  '/api/paie/employes': [
    { id: 1, matricule: 'EMP-001', nom: 'Trabelsi', prenom: 'Sami', poste: 'Fraiseur', operateur_id: 1, operateur_nom: 'Trabelsi Sami', cin: '09876543', cnss: '12-345678-90', date_embauche: '2021-03-01', salaire_base: 1500, mode_paiement: 'VIREMENT', rib: '08 006 0123456789 12', actif: true, avances_en_cours: 300 },
    { id: 2, matricule: 'EMP-002', nom: 'Gharbi', prenom: 'Leila', poste: 'Soudeuse', salaire_base: 0, mode_paiement: 'ESPECES', actif: true, avances_en_cours: 0 },
    { id: 3, matricule: 'EMP-003', nom: 'Jlassi', prenom: 'Omar', salaire_base: 1800, mode_paiement: 'CHEQUE', actif: false, avances_en_cours: 0 },
  ],
  '/api/paie/avances': [
    { id: 1, numero: 'AVS-2026-0001', employe_id: 1, employe_nom: 'Trabelsi Sami', date_avance: day(-6), montant: 300, montant_deduit: 0, reste: 300, statut: 'VALIDE', mode_paiement: 'ESPECES', deduite_sur: null },
    { id: 2, numero: 'AVS-2026-0002', employe_id: 2, employe_nom: 'Gharbi Leila', date_avance: day(-40), montant: 150, montant_deduit: 150, reste: 0, statut: 'VALIDE', mode_paiement: 'VIREMENT', deduite_sur: '2026-10' },
    { id: 3, numero: 'AVS-2026-0003', employe_id: 3, employe_nom: 'Jlassi Omar', date_avance: day(-20), montant: 80, montant_deduit: 0, reste: 80, statut: 'ANNULE', mode_paiement: 'ESPECES', deduite_sur: null },
  ],
  '/api/tresorerie/comptes': { comptes: [{ id: 1, code: 'CAISSE', nom: 'Caisse principale', type: 'CAISSE', actif: true, solde: 1200 }, { id: 2, code: 'BIAT', nom: 'BIAT Sfax', type: 'BANQUE', actif: true, solde: 25000 }], total_caisse: 1200, total_banque: 25000, total: 26200, periode_cloturee_au: null },
}

export const STATES = [
  ['/finance/payroll (validate confirm)', async (p) => { await p.getByRole('button', { name: /Valider les brouillons|Validate drafts/ }).click(); await p.waitForTimeout(300) }],
  ['/finance/payroll (pay form)', async (p) => { await p.getByRole('button', { name: /Payer les fiches validées|Pay validated slips/ }).click(); await p.waitForTimeout(300) }],
  ['/finance/payroll (cancel slip)', async (p) => { await p.getByRole('button', { name: /Annuler la fiche|Cancel slip/ }).first().click(); await p.waitForTimeout(300) }],
  ['/finance/payroll (employee drawer)', async (p) => { await p.getByRole('tab', { name: /Employés|Employees/ }).click(); await p.getByText('Fraiseur').first().click(); await p.waitForTimeout(400) }],
  ['/finance/payroll (advance form, errors)', async (p) => { await p.getByRole('tab', { name: /Avances|Advances/ }).click(); await p.getByRole('button', { name: /Nouvelle avance|New advance/ }).click(); await p.getByRole('button', { name: /Enregistrer|Save/ }).click(); await p.waitForTimeout(300) }],
]
