// Response shapes of backend/routes/analytics.py (current file), canned for tests.
export const BUSINESS = {
  revenue_mensuel: [{ mois: '2026-09', mois_label: 'Sep 26', montant: 12000, nb_ofs: 4 }, { mois: '2026-10', mois_label: 'Oct 26', montant: 18000.5, nb_ofs: 6 }],
  depenses_mensuel: [{ mois: '2026-10', mois_label: 'Oct 26', montant: 7000 }],
  revenue_ytd: 90000.5, depenses_ytd: 40000, marge_ytd: 25000, marge_pct_ytd: 27.8, cout_ytd: 65000.5, nb_ofs_ytd: 30,
  nb_factures_ytd: 42, nb_avoirs_ytd: 3, revenue_mois: 18000.5, nb_factures_mois: 7, pipeline_value: 55000, pipeline_marge: 12000, pipeline_count: 9,
  top_produits: [{ nom: 'Axe transmission Ø120', nb_ofs: 8, qte_totale: 120, ca_total: 30000, marge_moy_pct: 31.5 }, { nom: 'Bague bronze Ø45', nb_ofs: 3, qte_totale: 60, ca_total: 4000, marge_moy_pct: 12 }],
  projection_hebdo: 3465.4, projection_mensuelle: 15000.2, projection_annuelle: 180002.4,
}
export const MOM = {
  production: { total_delta: 12.5, completes_delta: -4, retards_delta: 20, total_cur: 14, completes_cur: 9 },
  achats: { depenses_delta: -8.2, dep_cur: 7000 },
  qualite: { taux_delta: 1.5, rebuts_delta: null, taux_cur: 96 },
  operateurs: { ops_delta: 5, ops_cur: 40 },
}
export const PRODUCTION = {
  par_mois: [{ mois: '2026-10', mois_label: 'Oct 2026', total: 10, completes: 7, annules: 1, urgents: 2 }, { mois: '2026-11', mois_label: 'Nov 2026', total: 6, completes: 2, annules: 0, urgents: 1 }],
  statuts: [{ statut: 'IN_PROGRESS', n: 5 }, { statut: 'COMPLETED', n: 9 }],
  retards: [{ id: 7, numero: 'OF-0007', date_echeance: '2026-11-10', statut: 'IN_PROGRESS', priorite: 'URGENT', produit_nom: 'Axe transmission Ø120', client_nom: 'Sotrapil', jours_retard: 18 }],
  couts_produits: [{ produit_nom: 'Axe transmission Ø120', nb_ofs: 8, cout_mat_moyen: 52.4 }],
  ateliers: [{ atelier: 'Atelier A', n: 4, en_cours: 2 }],
  price_history: [{ nom: 'Axe transmission Ø120', code: 'AX-120', nb_ofs: 8, prix_min: 120, prix_moyen: 123.5, prix_max: 125, dernier_prix: 125 }],
  variants: [{ produit_nom: 'Bague bronze Ø45', produit_code: 'BG-45', variant_key: 'COULEUR=ROUGE', nb_ofs: 2, qte_totale: 40, delta_moyen: 5, ca_estime: 1800 }],
}
export const PRICE_POINTS = [{ numero: 'OF-0001', date_label: '01/09/26', date_sort: '2026-09-01T08:00:00', prix: 120, quantite: 10, statut: 'COMPLETED' }, { numero: 'OF-0007', date_label: '05/10/26', date_sort: '2026-10-05T08:00:00', prix: 125, quantite: 5, statut: 'IN_PROGRESS' }]
export const ACHATS = {
  stock: [{ nom: 'Tôle acier S355', code: 'M-002', unite: 'm²', stock_actuel: 12, stock_minimum: 20, pct: 60, prix_unitaire: 80, valeur_stock: 960 }],
  stock_health: { critique: 1, bas: 2, ok: 6, total: 9, valeur_totale: 15250.5 }, valeur_totale_stock: 15250.5,
  da_statuts: [{ statut: 'PENDING', n: 3 }], pipeline: { da_pending: 3, bc_envoye: 2, br_attente: 1 }, overdue_bc: 2,
  depenses_mensuelles: [{ mois: '2026-10', mois_label: 'Oct 2026', nb_brs: 3, montant: 7000 }],
  top_fournisseurs: [{ fournisseur: 'ACME SARL', nb_bc: 4, montant_total: 9000 }],
  delai_livraison: { delai_moyen_jours: 6.5, nb_commandes: 12 },
  mouvements: [{ type: 'ENTREE', quantite: 20, stock_avant: 12, stock_apres: 32, motif: 'Réappro', created_at: '2026-11-20T09:00:00', materiau_nom: 'Tôle acier S355', unite: 'm²', of_numero: null }],
  brs_attente: [{ br_numero: 'BR-0004', created_at: '2026-11-25T09:00:00', bc_numero: 'BC-0010', fournisseur: 'ACME SARL', da_numero: 'DA-0002' }],
}
export const INVENTORY = {
  period: 'month', year: null, month: null, scope_label: '12 derniers mois', scope_start: '2025-11-28', scope_end: '2026-11-29',
  summary: { mouvements: 14, materiaux: 5, entree_qty: 120, sortie_qty: 45, net_qty: 75 },
  timeline: [{ period_label: '2026-10', period_start: '2026-10-01', mouvements: 6, materiaux: 3, entree_qty: 50, sortie_qty: 20, net_qty: 30 }],
  by_type: [{ type: 'ENTREE', mouvements: 8, quantite: 120 }, { type: 'SORTIE', mouvements: 6, quantite: 45 }],
}
export const FOURNISSEURS = [
  { fournisseur: 'ACME SARL', nb_commandes: 6, taux_livraison_pct: 90, delai_moyen_jours: 5.5, variance_prix_pct: 2.1, taux_nc_pct: 0, score: 92.4 },
  { fournisseur: 'Métal Sfax', nb_commandes: 3, taux_livraison_pct: 50, delai_moyen_jours: 12, variance_prix_pct: -4, taux_nc_pct: 10, score: 61 },
]
export const FOUR_BCS = [{ id: 1, bc_numero: 'BC-0010', bc_statut: 'ENVOYE', created_at: '2026-10-01T08:00:00', date_livraison_prevue: '2026-10-15', notes: null, montant_recu: 4200, nb_br: 2, nb_br_complet: 1, receptions: [], lignes: [{ bc_id: 1, description: 'Tôle 3mm', unite: 'm²', quantite: 40, materiau_nom: 'Tôle acier S355' }] }]
export const QUALITE = {
  par_mois: [{ mois: '2026-10', mois_label: 'Oct 2026', total: 20, conformes: 18, total_rebut: 3, total_controlees: 200, taux: 90 }],
  defauts: [{ type_defaut: 'Dimension hors tolérance', n: 4 }],
  nc_ouvertes: [{ id: 1, nc_numero: 'NC-2026-0001', type_defaut: 'Dimension hors tolérance', description: 'Ø trop grand', gravite: 'CRITIQUE', action_corrective: null, created_at: '2026-11-01T08:00:00', of_numero: 'OF-0007', produit_nom: 'Axe transmission Ø120', resp_nom: 'Trabelsi', resp_prenom: 'Sami', age_jours: 27, sla_target: 3, sla_overdue: true }],
  nc_par_severite: [{ severite: 'CRITIQUE', n: 2, ouvertes: 1 }],
  rebuts_produit: [{ produit_nom: 'Axe transmission Ø120', total_rebut: 5, nb_cq: 3 }],
  kpis: { total_cq: 20, conformes: 18, non_conformes: 2, taux_global: 90, total_rebut: 5, total_controlees: 200 },
  nc_kpis: { total_nc: 5, ouvertes: 2, critiques: 1, majeures: 1, mineures: 0, delai_moy_jours: 4.5 },
}
export const OPERATEURS = {
  performance: [{ id: 1, nom: 'Trabelsi', prenom: 'Sami', specialite: 'Fraisage', role: 'OPERATEUR', taux_horaire: 8, taux_piece: 0, type_taux: 'HORAIRE', total_ops: 10, ops_terminees: 8, duree_totale_min: 600, ofs_impliques: 4 }],
  specialites: [{ specialite: 'Fraisage', n: 2 }],
  cout_par_operation: [{ operation_nom: 'Fraisage', nb: 8, duree_moy_min: 75, cout_total: 320.5 }],
}
export const CASHFLOW = {
  summary: { total_sorties: 4000, total_entrees: 9000.5, solde_net: 5000.5, en_attente: 2500 },
  flux: [{ date: '2026-11-10', type: 'ENTREE', numero: 'ENC', tiers: 'Encaissement client', montant: 9000.5, statut: 'Reçu', mois: '2026-11' }, { date: '2026-11-12', type: 'SORTIE', numero: 'FA', tiers: 'ACME SARL', montant: 4000, statut: 'Payée', mois: '2026-11' }],
}
export const OEE = {
  machines: [{ id: 1, code: 'MCH-0001', nom: 'Tour CNC', atelier: 'Atelier A', disponibilite_pct: 92.5, oee_pct: 92.5, nb_maintenances: 2, ops_completes: 30, pannes: 1 }],
  trend: [{ mois: '2026-10', type_maintenance: 'PREVENTIVE', n: 3, heures: 12 }, { mois: '2026-10', type_maintenance: 'CORRECTIVE', n: 1, heures: 4 }],
}
export const MATERIAUX = [
  { id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_actuel: 12, stock_minimum: 20, prix_unitaire: 80, prix_wac: 82.5, stock_value: 990 },
  { id: 3, code: 'M-003', nom: 'Bronze CuSn8', unite: 'kg', stock_actuel: 80, stock_minimum: 30, prix_unitaire: 20, prix_wac: 21, stock_value: 1680 },
]
export const MATERIAU_DETAIL = {
  materiau: MATERIAUX[0],
  mouvements: [{ date: '2026-10-01', created_at: '2026-10-01T08:00', type: 'ENTREE', quantite: 20, prix_unitaire: 80, wac: 80, stock: 20, stock_value: 1600, document_type: 'BR', reference: 'BR-0001', motif: null }],
  stats: { prix_min: 78, prix_max: 85, prix_last: 80, wac_actuel: 82.5, stock_value: 990, nb_entrees: 3, nb_sorties: 2 },
}
export const ALERTS = {
  alerts: [{ category: 'STOCK', level: 'CRITIQUE', title: 'Tôle acier S355', message: 'Rupture dans 2 jour(s) · Conso moy: 6/j', action: 'Créer une DA', action_link: 'achats' }, { category: 'PRODUCTION', level: 'ATTENTION', title: 'OF OF-0007 — 18j de retard', message: 'Client: Sotrapil', action: 'Voir les OFs', action_link: 'production' }],
  total: 2, critique: 1, attention: 1, info: 0,
  stock_predictions: [{ id: 2, nom: 'Tôle acier S355', code: 'M-002', unite: 'm²', stock_actuel: 12, stock_minimum: 20, avg_daily_consumption: 6, days_remaining: 2, stock_value: 990 }],
}
