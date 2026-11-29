// Canned data for the Comptes & caisse page (contrast scanner, scripts/scan-samples/).
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

const comptes = [
  { id: 1, code: 'BIAT-SFX', nom: 'BIAT agence Sfax', type: 'BANQUE', banque_id: 1, banque_nom: 'BIAT', rib: '08 123 456 789 012 345 67', solde_initial: 5000, date_ouverture: '2026-01-01', par_defaut: true, actif: true, solde: 12345.5, non_rapproches: 3, dernier_arrete: null },
  { id: 2, code: 'CAISSE-ATL', nom: 'Caisse atelier', type: 'CAISSE', banque_id: null, banque_nom: null, rib: null, solde_initial: 500, date_ouverture: '2026-01-01', par_defaut: true, actif: true, solde: 320, non_rapproches: 0, dernier_arrete: day(-2) },
  { id: 3, code: 'STB-OLD', nom: 'STB ancienne', type: 'BANQUE', banque_id: 2, banque_nom: 'STB', rib: null, solde_initial: 0, date_ouverture: '2025-01-01', par_defaut: false, actif: false, solde: -50, non_rapproches: 0, dernier_arrete: null },
]

const mouvements = [
  { id: 10, compte_id: 1, date_mvt: day(-18), sens: 'ENTREE', montant: 2000, libelle: 'Règlement client VIREMENT', tiers: 'Alpha SA', reference: 'ENC-2026-0001', categorie: 'REGLEMENT_CLIENT', source_type: 'ENC', source_id: 3, nature: 'ORIG', contrepasse_de: null, rapproche: true, date_rapprochement: day(-17), solde: 7000, lien_releve: 1 },
  { id: 11, compte_id: 1, date_mvt: day(-9), sens: 'SORTIE', montant: 500, libelle: 'Frais de tenue de compte', tiers: null, reference: null, categorie: 'FRAIS_BANCAIRES', source_type: 'MAN', source_id: 11, nature: 'ORIG', contrepasse_de: null, rapproche: false, date_rapprochement: null, solde: 6500, lien_releve: 0 },
  { id: 12, compte_id: 1, date_mvt: day(-3), sens: 'SORTIE', montant: 1200, libelle: 'Règlement fournisseur VIREMENT', tiers: 'Acier du Sud', reference: 'PF-2026-0004', categorie: 'REGLEMENT_FOURNISSEUR', source_type: 'PFL', source_id: 5, nature: 'ORIG', contrepasse_de: null, rapproche: false, date_rapprochement: null, solde: 5300, lien_releve: 0 },
]

const releve = (c, mv) => ({
  compte: c, du: '2026-01-01', au: day(0), solde_ouverture: 5000,
  total_entrees: mv.filter((m) => m.sens === 'ENTREE').reduce((s, m) => s + m.montant, 0),
  total_sorties: mv.filter((m) => m.sens === 'SORTIE').reduce((s, m) => s + m.montant, 0),
  solde_cloture: 5300, mouvements: mv,
})

export const SAMPLE = {
  '/api/tresorerie/comptes': {
    comptes,
    total_caisse: 320,
    total_banque: 12295.5,
    total: 12615.5,
    periode_cloturee_au: day(-60),
  },
  '/api/tresorerie/banques': [
    { id: 1, code: 'BIAT', nom: 'BIAT', actif: true },
    { id: 2, code: 'STB', nom: 'STB', actif: true },
  ],
  '/api/tresorerie/virements': [
    { id: 5, numero: 'VI-2026-0001', type: 'VERSEMENT', compte_source_id: 2, compte_dest_id: 1, montant: 150, date_virement: day(-2), reference: 'BORD-0012', libelle: null, statut: 'VALIDE', source_nom: 'Caisse atelier', dest_nom: 'BIAT agence Sfax' },
    { id: 6, numero: 'VI-2026-0002', type: 'VIREMENT', compte_source_id: 1, compte_dest_id: 3, montant: 800, date_virement: day(-12), reference: null, libelle: 'Transfert compte', statut: 'ANNULE', source_nom: 'BIAT agence Sfax', dest_nom: 'STB ancienne' },
  ],
  '/api/tresorerie/comptes/1/releve': releve(comptes[0], mouvements),
  '/api/tresorerie/comptes/2/releve': releve(comptes[1], []),
  '/api/tresorerie/comptes/1/rapprochement': {
    lignes_non_rapprochees: [{ id: 77, compte_id: 1, date_operation: day(-5), libelle: 'VIR RECU ALPHA SA', montant: 2000, mouvement_id: null, import_lot: 'lot-1' }],
    mouvements_non_rapproches: [mouvements[1], mouvements[2]],
    dernier_releve: day(-5),
  },
  '/api/tresorerie/arretes': [
    { id: 3, numero: 'AC-2026-0001', compte_id: 2, compte_nom: 'Caisse atelier', date_arrete: day(-2), solde_theorique: 320, montant_compte: 300, ecart: -20, billetage: { '20': 15 }, justification: 'Erreur de rendu' },
  ],
}

const click = (text) => async (p) => { await p.getByText(text, { exact: false }).first().click(); await p.waitForTimeout(500) }

export const STATES = [
  ['/finance/accounts (account drawer)', click('BIAT agence Sfax')],
  ['/finance/accounts (cash count)', async (p) => { await p.getByText('Caisse atelier').first().click(); await p.getByRole('tab', { name: /Arrêtés de caisse|Cash counts/ }).click(); await p.waitForTimeout(400) }],
  ['/finance/accounts (bank reconciliation)', async (p) => { await p.getByText('BIAT agence Sfax').first().click(); await p.getByRole('tab', { name: /Rapprochement bancaire|Bank reconciliation/ }).click(); await p.waitForTimeout(400) }],
  ['/finance/accounts (transfer form)', async (p) => { await p.getByRole('button', { name: /Virement \/ versement|Transfer \/ deposit/ }).click(); await p.waitForTimeout(400) }],
  ['/finance/accounts (new account, errors)', async (p) => { await p.getByRole('button', { name: /Nouveau compte|New account/ }).click(); await p.getByRole('button', { name: /Enregistrer|Save/ }).click(); await p.waitForTimeout(300) }],
  ['/finance/accounts (transfer cancel, reason)', async (p) => { await p.getByRole('tab', { name: /Virements internes|Internal transfers/ }).click(); await p.getByText('VI-2026-0001').first().click(); await p.getByRole('button', { name: /Annuler le virement|Cancel transfer/ }).click(); await p.waitForTimeout(300) }],
]
