export const SUMMARY = {
  clients: [
    { client_id: 5, client_nom: 'Delta Mécanique', nb_factures: 2, total_facture: 600, total_paye: 100, total_du: 500, non_echu: 200, j_1_30: 300, j_31_60: 0, j_61_90: 0, j_90_plus: 0, niveau_relance: 1, derniere_relance_niveau: null, derniere_relance_date: null },
    { client_id: 6, client_nom: 'Tunisie Câbles', nb_factures: 1, total_facture: 90, total_paye: 0, total_du: 90, non_echu: 0, j_1_30: 0, j_31_60: 0, j_61_90: 0, j_90_plus: 90, niveau_relance: 4, derniere_relance_niveau: 3, derniere_relance_date: '2026-11-01' },
  ],
  totals: { total_facture: 690, total_paye: 100, total_du: 590, non_echu: 200, j_1_30: 300, j_31_60: 0, j_61_90: 0, j_90_plus: 90, nb_clients: 2 },
}
export const CLIENT_DETAIL = {
  client: { id: 5, nom: 'Delta Mécanique' },
  factures: [
    { id: 21, numero: 'FAC-0021', date_facture: '2026-10-01', date_echeance: '2026-11-01', montant_ttc: 400, montant_paye: 100, reste: 300, statut: 'PARTIELLE', jours_retard: 26 },
    { id: 22, numero: 'FAC-0022', date_facture: '2026-11-10', date_echeance: '2026-12-20', montant_ttc: 200, montant_paye: 0, reste: 200, statut: 'ENVOYEE', jours_retard: 0 },
  ],
  paiements: [{ id: 1, source: 'ENCAISSEMENT', type: 'VIREMENT', numero: 'ENC-2026-001', montant: 100, date_paiement: '2026-10-20', statut: 'RECU' }],
  relances: [{ id: 1, niveau: 1, canal: 'EMAIL', montant_du: 300, notes: 'Premier rappel', date_relance: '2026-11-05' }],
  avoirs: [], retenues: [], abandons: [], remboursements: [], situation: null,
}
