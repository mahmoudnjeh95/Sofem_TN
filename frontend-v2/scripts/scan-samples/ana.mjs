// Canned data for the Analyses page (contrast scanner). /api/analytics/cashflow keeps the shape defined in trs.mjs.
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const mat = { id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_actuel: 12, stock_minimum: 20, prix_unitaire: 80, prix_wac: 82.5, stock_value: 990 }

export const SAMPLE = {
  '/api/analytics/business': {
    revenue_mensuel: [{ mois: '2026-09', mois_label: 'Sep 26', montant: 12000, nb_ofs: 4 }, { mois: '2026-10', mois_label: 'Oct 26', montant: 18000.5, nb_ofs: 6 }],
    depenses_mensuel: [{ mois: '2026-10', mois_label: 'Oct 26', montant: 7000 }],
    revenue_ytd: 90000.5, depenses_ytd: 40000, marge_ytd: 25000, marge_pct_ytd: 27.8, cout_ytd: 65000.5, nb_ofs_ytd: 30,
    revenue_mois: 18000.5, nb_ofs_mois: 6, pipeline_value: 55000, pipeline_marge: 12000, pipeline_count: 9,
    top_produits: [{ nom: 'Axe transmission Ø120', nb_ofs: 8, qte_totale: 120, ca_total: 30000, marge_moy_pct: 31.5 }],
    projection_hebdo: 3465.4, projection_mensuelle: 15000.2, projection_annuelle: 180002.4,
  },
  '/api/analytics/mom': { production: { total_delta: 12.5, completes_delta: -4, retards_delta: 20 }, achats: { depenses_delta: -8.2 }, qualite: { taux_delta: 1.5, rebuts_delta: null }, operateurs: { ops_delta: 5 } },
  '/api/analytics/production': {
    par_mois: [{ mois: '2026-10', mois_label: 'Oct 2026', total: 10, completes: 7, annules: 1, urgents: 2 }],
    statuts: [{ statut: 'IN_PROGRESS', n: 5 }, { statut: 'COMPLETED', n: 9 }],
    retards: [{ id: 7, numero: 'OF-0007', date_echeance: day(-18), statut: 'IN_PROGRESS', priorite: 'URGENT', produit_nom: 'Axe transmission Ø120', client_nom: 'Sotrapil', jours_retard: 18 }],
    couts_produits: [{ produit_nom: 'Axe transmission Ø120', nb_ofs: 8, cout_mat_moyen: 52.4 }],
    ateliers: [{ atelier: 'Atelier A', n: 4, en_cours: 2 }],
    price_history: [{ nom: 'Axe transmission Ø120', code: 'AX-120', nb_ofs: 8, prix_min: 120, prix_moyen: 123.5, prix_max: 125, dernier_prix: 125 }],
    variants: [],
  },
  '/api/analytics/price-history': [{ numero: 'OF-0001', date_label: '01/09/26', prix: 120, quantite: 10, statut: 'COMPLETED' }, { numero: 'OF-0007', date_label: '05/10/26', prix: 125, quantite: 5, statut: 'IN_PROGRESS' }],
  '/api/analytics/materiaux': [mat],
  '/api/analytics/alerts': {
    alerts: [{ category: 'STOCK', level: 'CRITIQUE', title: 'Tôle acier S355', message: 'Rupture dans 2 jour(s)', action: 'Créer une DA', action_link: 'achats' }, { category: 'PRODUCTION', level: 'ATTENTION', title: 'OF OF-0007 — 18j de retard', message: 'Client: Sotrapil', action: 'Voir les OFs', action_link: 'production' }],
    total: 2, critique: 1, attention: 1, info: 0,
    stock_predictions: [{ id: 2, nom: 'Tôle acier S355', code: 'M-002', unite: 'm²', stock_actuel: 12, stock_minimum: 20, avg_daily_consumption: 6, days_remaining: 2, stock_value: 990 }],
  },
  '/api/analytics/fournisseurs': [{ fournisseur: 'ACME SARL', nb_commandes: 6, taux_livraison_pct: 90, delai_moyen_jours: 5.5, variance_prix_pct: 2.1, taux_nc_pct: 0, score: 92.4 }],
  '/api/analytics/qualite': {
    par_mois: [{ mois: '2026-10', mois_label: 'Oct 2026', total: 20, conformes: 18, total_rebut: 3, total_controlees: 200, taux: 90 }],
    defauts: [{ type_defaut: 'Dimension hors tolérance', n: 4 }], nc_par_severite: [{ severite: 'CRITIQUE', n: 2, ouvertes: 1 }],
    rebuts_produit: [{ produit_nom: 'Axe transmission Ø120', total_rebut: 5, nb_cq: 3 }],
    nc_ouvertes: [{ id: 1, nc_numero: 'NC-2026-0001', type_defaut: 'Dimension hors tolérance', gravite: 'CRITIQUE', created_at: `${day(-27)}T08:00:00`, of_numero: 'OF-0007', produit_nom: 'Axe transmission Ø120', resp_nom: 'Trabelsi', resp_prenom: 'Sami', age_jours: 27, sla_target: 3, sla_overdue: true }],
    kpis: { total_cq: 20, conformes: 18, non_conformes: 2, taux_global: 90, total_rebut: 5, total_controlees: 200 },
    nc_kpis: { total_nc: 5, ouvertes: 2, critiques: 1, majeures: 1, mineures: 0, delai_moy_jours: 4.5 },
  },
}

const tab = (name) => async (p) => { await p.getByRole('tab', { name }).click(); await p.waitForTimeout(600) }
export const STATES = [
  ['/analytics (production)', tab(/^(Production)$/)],
  ['/analytics (qualité)', tab(/^(Qualité|Quality)$/)],
  ['/analytics (alertes)', tab(/^(Alertes|Alerts)$/)],
]
