const result = { chiffre_affaires_ht: 48250.5, ventes_ht: 50000, avoirs_ht: 1749.5, nb_factures: 18, achats_ht: 21000, factures_achat_ht: 19500, receptions_non_facturees_ht: 1500, avoirs_fournisseurs_ht: 0, charges_ht: 6200, charges_par_categorie: [{ categorie: 'Loyer', ht: 3500 }, { categorie: 'Énergie', ht: 2700 }], masse_salariale: 9800.25, salaires_bruts: 8600, cnss_patronale: 1200.25, salaires_nets: 7100, nb_fiches: 6, resultat_gestion: 11250.25, ventes_stock_ht: 4000, cout_ventes_stock: 2900, marge_ventes_stock: 1100 }
const figures = (periode, bloquants, alertes, extra = {}) => ({
  periode, du: `${periode}-01`, au: `${periode}-28`, resultat: result,
  tva: { collectee: 9167.6, deductible: 3990, a_payer: 5177.6, credit: 0 },
  tresorerie: { comptes: [{ compte: 'Banque BIAT', type: 'BANQUE', solde: 52300.4 }, { compte: 'Caisse principale', type: 'CAISSE', solde: 1250 }], total: 53550.4 },
  encours: { creances_clients: 31200, dettes_fournisseurs: 18400 }, bloquants, alertes, ...extra,
})
const d = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
const per = (back) => { const x = new Date(); x.setDate(1); x.setMonth(x.getMonth() - back); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}` }
export const SAMPLE = {
  '/api/cloture': { periode_cloturee_au: `${per(2)}-28`, clotures: [
    { id: 2, periode: per(2), statut: 'CLOTUREE', cloture_le: `${d(20)}T09:00:00`, rouvert_le: null, motif_reouverture: null, resultat_gestion: 11250.25, chiffre_affaires_ht: 48250.5 },
    { id: 1, periode: per(3), statut: 'ROUVERTE', cloture_le: `${d(50)}T09:00:00`, rouvert_le: `${d(40)}T09:00:00`, motif_reouverture: 'Facture oubliée', resultat_gestion: 8000, chiffre_affaires_ht: 40000 },
  ] },
  [`/api/cloture/${per(1)}`]: figures(per(1), ['2 facture(s) client en brouillon datée(s) du mois : émettez-les ou supprimez-les', '1 fiche(s) de paie non validée(s)'], ['3 BL livré(s) dans le mois non facturé(s)', '2 caisse(s) sans arrêté ce mois']),
  [`/api/cloture/${per(2)}`]: figures(per(2), [], [], { cloture: { periode: per(2), statut: 'CLOTUREE', cloture_le: `${d(20)}T09:00:00` }, chiffres_cloture: figures(per(2), [], []) }),
}
export const STATES = [
  ['/finance/closing (close confirm, blockers)', async (p) => { await p.getByRole('button', { name: /Clôturer le mois|Close the month/ }).click(); await p.waitForTimeout(300) }],
  ['/finance/closing (closed month, reopen form)', async (p) => { await p.getByRole('row', { name: new RegExp('^' + per(2)) }).click(); await p.getByRole('button', { name: /Rouvrir le mois|Reopen the month/ }).click(); await p.getByRole('button', { name: /Confirmer la réouverture|Confirm reopening/ }).click(); await p.waitForTimeout(300) }],
]
