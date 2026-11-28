// Canned data for credit notes, customer payments and payment plans (contrast scanner).
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const click = (text) => async (p) => { await p.getByText(text).first().click(); await p.waitForTimeout(500) }

const AVOIRS = [
  { id: 1, numero: 'AV-2026-001', facture_id: 5, facture_numero: 'FA-2026-005', client_id: 3, client_nom: 'Sotex', date_avoir: day(-10), motif: 'Retour de marchandise', montant_ht: 100, montant_ttc: 119, statut: 'VALIDE', montant_affecte: 19, montant_rembourse: 0, disponible: 100 },
  { id: 2, numero: 'AV-2026-002', facture_id: 6, facture_numero: 'FA-2026-006', client_id: 4, client_nom: 'Medis', date_avoir: day(-8), motif: 'Erreur de prix', montant_ttc: 50, statut: 'ANNULE', montant_affecte: 0, montant_rembourse: 0, disponible: 0, annule_motif: 'Doublon' },
]
const ENC = [
  { id: 1, numero: 'ENC-2026-001', methode: 'CHEQUE', montant: 500, client_id: 3, client_nom: 'Sotex', date_paiement: day(-5), reference: 'CH-77', statut: 'EN_ATTENTE', rapproche: false, montant_affecte: 200, montant_avance: 300 },
  { id: 2, numero: 'ENC-2026-002', methode: 'VIREMENT', montant: 1000, client_id: 4, client_nom: 'Medis', date_paiement: day(-3), statut: 'RECU', rapproche: true, date_rapprochement: day(-2), montant_affecte: 1000, montant_avance: 0 },
  { id: 3, numero: 'ENC-2026-003', methode: 'TRAITE', montant: 800, client_id: 3, client_nom: 'Sotex', date_paiement: day(-20), statut: 'REFUSE', rapproche: false, montant_affecte: 0, montant_avance: 800 },
]
const PLANS = [
  { id: 1, numero: 'ECH-2026-001', client_id: 3, client_nom: 'Sotex', client_nom_live: 'Sotex', montant_total: 900, nb_echeances: 3, premiere_echeance: day(10), statut: 'EN_COURS', montant_encaisse: 300 },
  { id: 2, numero: 'ECH-2026-002', client_id: 4, client_nom: 'Medis', client_nom_live: 'Medis', montant_total: 400, nb_echeances: 2, premiere_echeance: day(-60), statut: 'SOLDE', montant_encaisse: 400 },
]

export const SAMPLE = {
  '/api/avoirs': AVOIRS,
  '/api/avoirs/1': { ...AVOIRS[0], lignes: [{ id: 1, designation: 'Axe transmission Ø120', quantite: 1, prix_unitaire_ht: 100, montant_ttc: 119 }], affectations: [{ id: 9, facture_id: 7, facture_numero: 'FA-2026-007', montant: 19 }], remboursements: [] },
  '/api/avoirs/2': { ...AVOIRS[1], lignes: [], affectations: [], remboursements: [] },
  '/api/encaissements': ENC,
  '/api/encaissements/1': { ...ENC[0], montant_rembourse: 0, affectations: [{ id: 1, facture_id: 5, facture_numero: 'FA-2026-005', montant_affecte: 200 }] },
  '/api/encaissements/open-invoices': [{ id: 5, numero: 'FA-2026-005', date_echeance: day(15), montant_ttc: 400, montant_paye: 200, reste: 200 }, { id: 6, numero: 'FA-2026-006', date_echeance: day(30), montant_ttc: 150, montant_paye: 0, reste: 150 }],
  '/api/echeanciers': PLANS,
  '/api/echeanciers/1': { ...PLANS[0], montant_restant: 600, factures: [{ facture_id: 5, numero: 'FA-2026-005', montant_ttc: 900, montant_paye: 300, reste: 600 }], lignes: [
    { id: 11, rang: 1, date_echeance: day(-5), montant: 300, instrument: 'VIREMENT', statut: 'ENCAISSE' },
    { id: 12, rang: 2, date_echeance: day(25), montant: 300, instrument: 'TRAITE', reference: 'TR-1', statut: 'PLANIFIE' },
    { id: 13, rang: 3, date_echeance: day(55), montant: 300, instrument: 'CHEQUE', reference: 'CH-3', statut: 'PLACE' },
  ] },
  '/api/echeanciers/open-invoices': { factures: [{ id: 5, numero: 'FA-2026-005', montant_ttc: 1000, montant_paye: 0, reste: 1000 }], total_du: 1000 },
}

export const STATES = [
  ['/sales/credit-notes (drawer)', click('AV-2026-001')],
  ['/sales/credit-notes (cancel confirm)', async (p) => { await p.getByText('AV-2026-001').first().click(); await p.getByRole('button', { name: /Annuler cet avoir|Cancel this credit note/ }).click(); await p.waitForTimeout(400) }],
  ['/sales/collections (drawer)', click('ENC-2026-001')],
  ['/sales/payment-plans (drawer)', click('ECH-2026-001')],
]
