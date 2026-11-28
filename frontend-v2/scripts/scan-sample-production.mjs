// Canned data for Stock + Production screens (imported by contrast-scan.mjs).
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const at = (n, h = 8) => `${day(n)}T${String(h).padStart(2, '0')}:00:00`

export const SAMPLE_PRODUCTION = {
  '/api/produits': [
    { id: 1, code: 'AX-120', nom: 'Axe transmission Ø120', unite: 'pièce', prix_vente_ht: 125, famille: 'Arbres', taux_tva: 19, soumis_fodec: true, materiau_id: null, description: 'Acier traité', bom: [{ materiau_id: 2, quantite_par_unite: 2, materiau_nom: 'Tôle acier S355' }, { materiau_id: 3, quantite_par_unite: 0.5 }] },
    { id: 2, code: 'BG-45', nom: 'Bague bronze Ø45', unite: 'pièce', prix_vente_ht: 40, famille: 'Bagues', is_configurable: true, bom: [] },
  ],
  '/api/produits/1/prix-historique': [{ id: 1, price_ancien: 120, price_nouveau: 125, date_changement: day(-30), reason_change: 'Hausse acier', changed_by_nom: 'Sami' }],
  '/api/inventory/dashboard': {
    period: 'month', scope_label: '12 derniers mois',
    summary: { materials: 9, alerts: 2, low_stock: 1, value_total: 15250.5, mouvements: 14, materiaux_mouvements: 5, entree_qty: 120, sortie_qty: 45, net_qty: 75 }, materials: [],
    alerts_list: [{ id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_actuel: 12, stock_minimum: 20, pct_stock: 60 }, { id: 7, code: 'M-007', nom: 'Visserie M12', unite: 'boîte', stock_actuel: 0, stock_minimum: 5, pct_stock: 0 }],
    movements: [{ id: 1, type: 'ENTREE', quantite: 20, stock_avant: 12, stock_apres: 32, motif: 'Réapprovisionnement', created_at: at(-8), materiau_nom: 'Tôle acier S355', unite: 'm²' }, { id: 2, type: 'SORTIE', quantite: 5, stock_avant: 32, stock_apres: 27, created_at: at(-7), materiau_nom: 'Tôle acier S355', unite: 'm²', of_numero: 'OF-12' }],
    timeline: [{ period_label: '2026-09', entree_qty: 30, sortie_qty: 10 }, { period_label: '2026-10', entree_qty: 50, sortie_qty: 20 }, { period_label: '2026-11', entree_qty: 70, sortie_qty: 25 }],
    by_type: [], top_movers: [{ id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', mouvements: 9, quantite_totale: 80 }],
  },
  '/api/warehouses': [{ id: 1, code: 'PRINC', nom: 'Entrepôt principal', adresse: 'Sfax', is_default: true, nb_bins: 3, qte_totale: 250 }, { id: 2, code: 'ATELIER', nom: 'Atelier 2', nb_bins: 0, qte_totale: 0 }],
  '/api/warehouses/1/bins': [{ id: 11, warehouse_id: 1, code: 'A-01', zone: 'A', description: 'Allée A', qte: 120 }],
  '/api/warehouses/stock/overview': [{ id: 101, materiau_code: 'M-002', materiau_nom: 'Tôle acier S355', unite: 'm²', quantity: 12, lot_number: 'L-1', warehouse_code: 'PRINC', bin_code: 'A-01' }, { id: 102, materiau_code: 'M-003', materiau_nom: 'Bronze CuSn8', unite: 'kg', quantity: 80, warehouse_code: 'PRINC' }],
  '/api/atp/overview': [
    { id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_minimum: 20, on_hand: 12, reserved: 30, incoming: 5, available: -18, projected: -13 },
    { id: 3, code: 'M-003', nom: 'Bronze CuSn8', unite: 'kg', stock_minimum: 30, on_hand: 80, reserved: 10, incoming: 0, available: 70, projected: 70 },
    { id: 5, code: 'M-005', nom: 'Peinture', unite: 'L', stock_minimum: 0, on_hand: 20, reserved: 25, incoming: 10, available: -5, projected: 5 },
  ],
  '/api/variants/all': [{ id: 1, code: 'AX-120', nom: 'Axe transmission Ø120', characteristics: [] }, { id: 2, code: 'BG-45', nom: 'Bague bronze Ø45', characteristics: [{ id: 10, produit_id: 2, code: 'COULEUR', label: 'Couleur', required: true, values: [{ id: 100, value: 'ROUGE', label: 'Rouge', price_delta: 5, materiau_id: null, materiau_qty: 0 }, { id: 101, value: 'BLEU', label: 'Bleu', price_delta: 0, materiau_id: 3, materiau_qty: 0.5 }] }] }],
  '/api/machines': [
    { id: 1, code: 'MCH-0001', nom: 'Tour CNC', type: 'Tour', atelier: 'Atelier A', marque: 'Mazak', modele: 'QT-200', statut: 'OPERATIONNELLE' },
    { id: 2, code: 'MCH-0002', nom: 'Fraiseuse', type: 'Fraiseuse', atelier: 'Atelier B', statut: 'EN_PANNE' },
    { id: 3, code: 'MCH-0003', nom: 'Presse', atelier: 'Atelier B', statut: 'EN_MAINTENANCE' },
    { id: 4, code: 'MCH-0004', nom: 'Scie', atelier: 'Atelier A', statut: 'ARRETEE' },
  ],
  '/api/machines/1': { id: 1, code: 'MCH-0001', nom: 'Tour CNC', type: 'Tour', atelier: 'Atelier A', statut: 'OPERATIONNELLE', historique_maintenance: [{ id: 5, numero: 'OM-2026-0001', type: 'PREVENTIVE', statut: 'TERMINE', created_at: at(-20), technicien_nom: 'Gharbi' }] },
  '/api/operateurs': [
    { id: 1, nom: 'Trabelsi', prenom: 'Sami', specialite: 'Fraisage', role: 'OPERATEUR', telephone: '20 111 222', taux_horaire: 8, taux_piece: 0, type_taux: 'HORAIRE', statut: 'ACTIF' },
    { id: 2, nom: 'Gharbi', prenom: 'Leila', specialite: 'Soudure', role: 'TECHNICIEN', taux_horaire: 6, taux_piece: 1.5, type_taux: 'BOTH', statut: 'CONGE', user_id: 9, user_role: 'OPERATOR' },
    { id: 3, nom: 'Jlassi', prenom: 'Omar', specialite: 'Tournage', role: 'CHEF_ATELIER', taux_horaire: 9, type_taux: 'PIECE', taux_piece: 2, statut: 'SUSPENDU' },
    { id: 4, nom: 'Ben Ali', prenom: 'Hedi', specialite: 'Contrôle', role: 'RESPONSABLE', statut: 'RETRAITE' },
  ],
  '/api/operateurs/1': { id: 1, nom: 'Trabelsi', prenom: 'Sami', specialite: 'Fraisage', role: 'OPERATEUR', taux_horaire: 8, type_taux: 'HORAIRE', statut: 'ACTIF', operations_recentes: [{ operation_nom: 'Fraisage', statut: 'COMPLETED', of_numero: 'OF-12', debut: at(-3) }] },
  '/api/maintenance': [
    { id: 1, om_numero: 'OM-2026-0001', titre: 'Roulement tour', type_maintenance: 'CORRECTIVE', priorite: 'HAUTE', statut: 'PLANIFIE', machine_id: 1, machine_nom: 'Tour CNC', technicien_id: 2, technicien_nom: 'Gharbi', technicien_prenom: 'Leila', date_planifiee: day(3), duree_estimee: 90 },
    { id: 2, om_numero: 'OM-2026-0002', titre: 'Révision', type_maintenance: 'PREVENTIVE', priorite: 'NORMAL', statut: 'TERMINE', machine_id: 2, machine_nom: 'Fraiseuse', date_planifiee: day(-10) },
    { id: 3, om_numero: 'OM-2026-0003', titre: 'Panne presse', type_maintenance: 'URGENCE', priorite: 'URGENT', statut: 'EN_COURS', machine_id: 3, machine_nom: 'Presse' },
    { id: 4, om_numero: 'OM-2026-0004', titre: 'Graissage', type_maintenance: 'PREVENTIVE', priorite: 'BASSE', statut: 'ANNULE', machine_id: 4, machine_nom: 'Scie' },
  ],
  '/api/maintenance/stats/overview': { total: 4, en_cours: 1, planifies: 1, urgences: 1, by_type: [], cout_total: 0 },
  '/api/qualite/controles': [
    { id: 1, cq_numero: 'CQ-2026-0001', of_id: 7, of_numero: 'OF-0007', produit_nom: 'Axe transmission Ø120', type_controle: 'FINAL', operateur_nom: 'Trabelsi', operateur_prenom: 'Sami', date_control: day(-5), statut: 'NON_CONFORME', 'quantite_controlée': 10, quantite_conforme: 8, quantite_rebut: 2 },
    { id: 2, cq_numero: 'CQ-2026-0002', type_controle: 'RECEPTION', date_control: day(-4), statut: 'CONFORME', 'quantite_controlée': 5, quantite_conforme: 5, quantite_rebut: 0 },
    { id: 3, cq_numero: 'CQ-2026-0003', type_controle: 'EN_COURS', date_control: day(-3), statut: 'EN_ATTENTE', 'quantite_controlée': 0, quantite_conforme: 0, quantite_rebut: 0 },
  ],
  '/api/qualite/stats': { total_controles: 3, conformes: 1, taux_conformite: 33.3, nc_ouvertes: 2, nc_critiques: 1, nc_by_severite: [] },
  '/api/qualite/nc': [
    { id: 1, nc_numero: 'NC-2026-0001', type_defaut: 'Dimension hors tolérance', description: 'Ø trop grand', gravite: 'CRITIQUE', statut: 'OUVERTE', of_id: 7, of_numero: 'OF-0007', cq_id: 1, cq_numero: 'CQ-2026-0001', responsable_id: 1, responsable_nom: 'Trabelsi', responsable_prenom: 'Sami', detected_at: at(-12), sla_age_days: 12, sla_target_days: 3, sla_overdue: true },
    { id: 2, nc_numero: 'NC-2026-0002', type_defaut: 'Aspect', gravite: 'MINEURE', statut: 'EN_COURS', detected_at: at(-2), sla_age_days: 2, sla_target_days: 14, sla_overdue: false, action_corrective: 'Reprise' },
    { id: 3, nc_numero: 'NC-2026-0003', type_defaut: 'Rayure', gravite: 'MAJEURE', statut: 'CLOTUREE', detected_at: at(-30), sla_age_days: 30, sla_target_days: 7, sla_overdue: true },
  ],
  '/api/qualite/nc/1/timeline': [{ id: 1, timestamp_utc: at(-12), user_nom: 'Admin', changes_summary: 'NC NC-2026-0001 créée' }],
  '/api/qualite/nc/2/timeline': [],
  '/api/planning': [
    { id: 1, type: 'PRODUCTION', titre: 'OF-0007 · Axe', priorite: 'HAUTE', of_id: 7, of_numero: 'OF-0007', machine_id: 1, machine_nom: 'Tour CNC', operateur_id: 1, operateur_nom: 'Trabelsi', operateur_prenom: 'Sami', date_debut: at(1), date_fin: at(3, 17), statut: 'PLANIFIE', progression: 20 },
    { id: 2, type: 'MAINTENANCE', titre: 'Graissage', priorite: 'NORMALE', machine_id: 2, machine_nom: 'Fraiseuse', date_debut: at(2), date_fin: at(2, 12), statut: 'EN_COURS' },
    { id: 3, type: 'LIVRAISON', titre: 'Livraison client', priorite: 'URGENTE', date_debut: at(4), date_fin: at(4, 10), statut: 'PLANIFIE' },
    { id: 4, type: 'ACHAT', titre: 'Réception acier', priorite: 'BASSE', machine_id: 1, machine_nom: 'Tour CNC', date_debut: at(5), date_fin: at(5, 12), statut: 'TERMINE' },
    { id: 5, type: 'QUALITE', titre: 'Audit', priorite: 'NORMALE', machine_id: 3, machine_nom: 'Presse', date_debut: at(6), date_fin: at(6, 12), statut: 'PLANIFIE' },
    { id: 6, type: 'AUTRE', titre: 'Formation', priorite: 'NORMALE', date_debut: at(7), date_fin: at(7, 12), statut: 'PLANIFIE' },
  ],
  '/api/of': [
    { id: 7, numero: 'OF-0007', produit_nom: 'Axe transmission Ø120', quantite: 10, priorite: 'URGENT', statut: 'IN_PROGRESS', client_nom: 'Delta Mécanique', date_echeance: day(-5), atelier: 'Atelier A', operations: [{ id: 1, statut: 'COMPLETED' }, { id: 2, statut: 'IN_PROGRESS' }] },
    { id: 8, numero: 'OF-0008', produit_nom: 'Bague bronze Ø45', quantite: 50, priorite: 'NORMAL', statut: 'DRAFT', client_nom: 'Delta Mécanique', date_echeance: day(30), operations: [] },
    { id: 9, numero: 'OF-0009', produit_nom: 'Axe transmission Ø120', quantite: 5, priorite: 'HAUTE', statut: 'COMPLETED', client_nom: 'Tunisie Câbles', date_echeance: day(-20), operations: [{ id: 3, statut: 'COMPLETED' }] },
    { id: 10, numero: 'OF-0010', produit_nom: 'Bague bronze Ø45', quantite: 5, priorite: 'BASSE', statut: 'APPROVED', date_echeance: day(10), operations: [] },
    { id: 11, numero: 'OF-0011', produit_nom: 'Bague bronze Ø45', quantite: 5, priorite: 'NORMAL', statut: 'CANCELLED', date_echeance: day(10), operations: [] },
  ],
  '/api/of/7': {
    id: 7, numero: 'OF-0007', produit_id: 1, produit_nom: 'Axe transmission Ø120', quantite: 10, priorite: 'URGENT', statut: 'IN_PROGRESS', client_id: 5, client_nom: 'Delta Mécanique', commande_numero: 'CMD-0040',
    date_echeance: day(-5), atelier: 'Atelier A', chef_projet_nom: 'Karim Chef', notes: 'Livrer vite', produit_prix_snapshot: 0, cout_matieres: 40, cout_main_oeuvre: 25.5, cout_sous_traitance: 0, cout_revient: 65.5,
    operations: [{ id: 1, ordre: 1, operation_nom: 'Tournage', statut: 'PENDING', machine_id: 1, machine_nom: 'Tour CNC', operateurs_noms: 'Sami Trabelsi' }, { id: 2, ordre: 2, operation_nom: 'Rectification', statut: 'IN_PROGRESS', machine_nom: 'Rectifieuse', operateurs_noms: '', duree_reelle: 30 }, { id: 3, ordre: 3, operation_nom: 'Contrôle', statut: 'COMPLETED', duree_reelle: 12 }],
    bom: [{ id: 1, materiau_id: 2, materiau_nom: 'Tôle acier S355', unite: 'm²', stock_actuel: 12, quantite_requise: 20 }, { id: 2, materiau_id: 3, materiau_nom: 'Bronze CuSn8', unite: 'kg', stock_actuel: 80, quantite_requise: 5 }],
  },
  '/api/of/7/operations': [{ id: 1, operation_nom: 'Tournage', machine_id: 1, ordre: 1, operateurs: [{ id: 1 }] }],
  '/api/of/7/documents': [{ id: 4, filename: 'plan.pdf', content_type: 'application/pdf', file_size: 20480, uploaded_by: 'Admin', uploaded_at: at(-10) }],
  '/api/operation-types': [{ id: 1, nom: 'Tournage' }, { id: 2, nom: 'Fraisage' }, { id: 3, nom: 'Rectification' }],
  '/api/auth/users': [{ id: 5, nom: 'Chef', prenom: 'Karim', role: 'CHEF_ATELIER', actif: true }],
  '/api/variants/product/2/config': { produit_id: 2, characteristics: [{ id: 10, code: 'COULEUR', label: 'Couleur', required: true, values: [{ id: 100, value: 'ROUGE', label: 'Rouge' }, { id: 101, value: 'BLEU', label: 'Bleu' }] }] },
  '/api/variants/product/1/config': { produit_id: 1, characteristics: [] },
}

const click = (text) => async (p) => { await p.getByText(text, { exact: false }).first().click(); await p.waitForTimeout(500) }
const pickFirst = async (p, label) => { await p.getByLabel(label, { exact: true }).first().click(); await p.keyboard.press('Enter') }

export const STATES_PRODUCTION = [
  ['/stock/warehouses (drawer)', click('Entrepôt principal')],
  ['/stock/warehouses (transfer form)', async (p) => { await p.getByText('Entrepôt principal').first().click(); await p.getByRole('button', { name: /^(Transférer|Transfer)$/ }).first().click(); await p.waitForTimeout(400) }],
  ['/stock/products (drawer)', click('Axe transmission')],
  ['/stock/variants (product with options)', async (p) => { await pickFirst(p, 'Produit'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.waitForTimeout(400) }],
  ['/production/machines (drawer)', click('Tour CNC')],
  ['/production/operators (drawer)', click('Trabelsi')],
  ['/production/maintenance (drawer)', click('Roulement tour')],
  ['/production/maintenance (new, errors)', async (p) => { await p.getByRole('button', { name: /Nouvel ordre|New maintenance/ }).click(); await p.getByRole('button', { name: /Enregistrer|Save/ }).click(); await p.waitForTimeout(300) }],
  ['/production/quality (drawer)', click('CQ-2026-0001')],
  ['/production/non-conformities (drawer)', click('NC-2026-0001')],
  ['/production/non-conformities (closing form)', async (p) => { await p.getByText('NC-2026-0002').first().click(); await p.getByRole('button', { name: /Clôturer|Close/ }).click(); await p.getByRole('button', { name: /Confirmer la clôture|Confirm closure/ }).click(); await p.waitForTimeout(400) }],
  ['/production/planning (list)', async (p) => { await p.getByRole('button', { name: /^(Liste|List)$/ }).click(); await p.waitForTimeout(300) }],
  ['/production/planning (slot drawer)', async (p) => { await p.getByRole('button', { name: /OF-0007/ }).first().click(); await p.waitForTimeout(400) }],
  ['/production/work-orders/7', async (p) => { await p.getByText('Tournage').first().waitFor(); await p.waitForTimeout(300) }],
  ['/production/work-orders/7 (assign operators)', async (p) => { await p.getByRole('button', { name: /Assigner les opérateurs|Assign operators/ }).first().click(); await p.waitForTimeout(300) }],
  ['/production/work-orders/7 (cancel)', async (p) => { await p.getByRole('button', { name: /Annuler l’ordre|Cancel order/ }).click(); await p.getByRole('button', { name: /Confirmer l’annulation|Confirm cancellation/ }).click(); await p.waitForTimeout(300) }],
  ['/production/work-orders/new (product chosen)', async (p) => { await pickFirst(p, 'Produit'); await p.waitForTimeout(500) }],
  ['/production/work-orders/new (errors)', async (p) => { await p.getByRole('button', { name: /Créer l’ordre|Create the order/ }).click(); await p.waitForTimeout(300) }],
  ['/production/work-orders/7/edit', async (p) => { await p.getByLabel('Quantité', { exact: true }).waitFor(); await p.waitForTimeout(400) }],
]
