// Visits every route in both themes and fails if any visible text is below WCAG AA contrast.
// Usage: BASE_URL=http://localhost:5173/app npm run contrast   (SCAN_SELFTEST=1 must exit non-zero)
import { readFileSync, readdirSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { SAMPLE_PRODUCTION, STATES_PRODUCTION } from './scan-sample-production.mjs'

const BASE = (process.env.BASE_URL ?? 'http://localhost:5173/app').replace(/\/$/, '')
const nav = readFileSync(new URL('../src/app/nav.ts', import.meta.url), 'utf8')
const routes = ['/login', ...[...nav.matchAll(/item\('[^']+',\s*\w+,\s*'([^']+)'/g)].map((m) => m[1])]

/** Runs in the page: returns [{text, selector, ratio, need}] for failing elements. */
function scan() {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return { r, g, b, a } }
  const over = (top, bottom) => { const a = top.a + bottom.a * (1 - top.a); return { r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / a, g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / a, b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / a, a } }
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const bgOf = (el) => {
    const stack = []
    for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 0.99) break } }
    let acc = { r: 255, g: 255, b: 255, a: 1 }
    if (!stack.length || stack[stack.length - 1].a < 0.99) { const root = parse(getComputedStyle(document.body).backgroundColor); if (root && root.a > 0) acc = root }
    for (let i = stack.length - 1; i >= 0; i--) acc = over(stack[i], acc)
    return acc
  }
  const out = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const seen = new Set()
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.textContent.trim()
    const el = n.parentElement
    if (!text || !el || seen.has(el)) continue
    seen.add(el)
    const cs = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0 || rect.width < 2 || rect.height < 2) continue
    if (el.closest('[disabled],[aria-disabled=true],.sr-only')) continue
    const fg = parse(cs.color)
    if (!fg) continue
    const bg = bgOf(el)
    const f = over(fg, bg)
    const [l1, l2] = [lum(f), lum(bg)].sort((a, b) => b - a)
    const ratio = (l1 + 0.05) / (l2 + 0.05)
    const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700
    const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5
    if (ratio < need) out.push({ text: text.slice(0, 40), selector: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''), ratio: +ratio.toFixed(2), need })
  }
  return out
}

// Canned API so pages render with data (no backend needed).
const SAMPLE = {
  '/api/clients': [{ id: 5, code: 'C001', nom: 'Delta Mécanique', ville: 'Sfax', telephone: '74 000 000', mode_reglement: 'Virement', delai_paiement_jours: 30, plafond_credit: 5000, actif: true, pays: 'Tunisie' }, { id: 6, code: 'C002', nom: 'Tunisie Câbles', ville: 'Tunis', actif: true }],
  '/api/produits': [{ id: 1, code: 'AX-120', nom: 'Axe transmission Ø120', unite: 'pièce', prix_vente_ht: 125, famille: 'Arbres' }],
  '/api/settings/flat': { tva_rate: '19', fodec_rate: '1', timbre_montant: '1' },
  '/api/devis': [{ id: 3, numero: 'DEV-0003', client_name: 'Delta Mécanique', date_devis: '2026-11-01', date_validite: '2026-12-01', montant_ht: 250, montant_ttc: 301.475, statut: 'ENVOYE' }, { id: 4, numero: 'DEV-0004', client_name: 'Tunisie Câbles', date_devis: '2026-11-02', montant_ht: 90, montant_ttc: 110, statut: 'REFUSE' }, { id: 5, numero: 'DEV-0005', client_name: 'Delta', date_devis: '2026-11-03', montant_ht: 90, montant_ttc: 110, statut: 'EXPIRE' }, { id: 6, numero: 'DEV-0006', client_name: 'Delta', date_devis: '2026-11-03', montant_ht: 90, montant_ttc: 110, statut: 'CONVERTI' }, { id: 7, numero: 'DEV-0007', client_name: 'Delta', date_devis: '2026-11-03', montant_ht: 90, montant_ttc: 110, statut: 'BROUILLON' }, { id: 8, numero: 'DEV-0008', client_name: 'Delta', date_devis: '2026-11-03', montant_ht: 90, montant_ttc: 110, statut: 'ACCEPTE' }],
  '/api/commandes-client': [{ id: 40, numero: 'CMD-0040', devis_numero: 'DEV-0003', client_name: 'Delta Mécanique', date_commande: '2026-11-10', montant_ttc: 301.475, statut_global: 'EN_PRODUCTION', statut_production: 'PARTIELLEMENT_LIVRE', statut_facturation: 'PARTIELLEMENT_FACTURE', statut_paiement: 'PARTIELLEMENT_PAYE' }, { id: 41, numero: 'CMD-0041', client_name: 'X', date_commande: '2026-11-11', montant_ttc: 10, statut_global: 'ANNULEE', statut_production: 'ANNULEE', statut_facturation: 'NON_FACTURE', statut_paiement: 'ANNULEE' }],
  '/api/commandes-client/40': { id: 40, numero: 'CMD-0040', devis_id: 3, devis_numero: 'DEV-0003', client_name: 'Delta Mécanique', date_commande: '2026-11-10', date_livraison_prevue: '2026-12-10', montant_ht: 250, montant_fodec: 2.5, taux_tva: 19, montant_tva: 47.975, timbre: 1, montant_ttc: 301.475, statut: 'CONFIRMEE', statut_global: 'EN_PRODUCTION', statut_production: 'PARTIELLEMENT_LIVRE', statut_facturation: 'PARTIELLEMENT_FACTURE', statut_paiement: 'PARTIELLEMENT_PAYE', montant_facture: 150, montant_paye_total: 100, lignes: [{ id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125, montant_ht: 250 }], ordres_fabrication: [{ id: 7, numero: 'OF-0007', statut: 'IN_PROGRESS', quantite: 2, quantite_livree: 1, bl_numero: 'BL-0003', facture_numero: 'FA-0009' }], bons_livraison: [{ id: 3, numero: 'BL-0010', date_livraison: '2026-11-20', montant_ttc: 120, facture_numero: 'FA-0011' }], encaissements: [{ id: 1, numero: 'ENC-0001', methode: 'VIREMENT', montant: 100, date_paiement: '2026-11-25', montant_affecte: 100 }], restes: [{ id: 1, designation: 'Axe transmission Ø120', quantite: 2, livre: 1, prevu: 0, reste: 1 }] },
  '/api/bl': [{ id: 10, numero: 'BL-0010', type_bl: 'STOCK', statut: 'DRAFT', client_nom: 'Delta Mécanique', commande_numero: 'CMD-0040', produit_nom: 'Axe transmission Ø120', quantite: 2, date_livraison: '2026-11-20', montant_ttc: 301.475 }, { id: 11, numero: 'BL-0011', type_bl: 'OF', statut: 'LIVRE', client_nom: 'X', of_numero: 'OF-0007', produit_nom: 'Bague', quantite: 10 }, { id: 12, numero: 'BL-0012', type_bl: 'STOCK', statut: 'LIVRE_PARTIEL', client_nom: 'Y' }, { id: 13, numero: 'BL-0013', type_bl: 'STOCK', statut: 'ANNULE', client_nom: 'Z' }],
  '/api/bl/10/detail': { id: 10, numero: 'BL-0010', type_bl: 'STOCK', statut: 'DRAFT', client_nom: 'Delta Mécanique', commande_numero: 'CMD-0040', date_livraison: '2026-11-20', destinataire: 'Delta', adresse: 'Route de Gabès', montant_ht: 250, montant_ttc: 301.475, lignes: [{ id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125, montant_ht: 250 }] },
  '/api/factures': [{ id: 21, numero: 'FAC-0021', client_name: 'Delta Mécanique', date_facture: '2026-11-21', date_echeance: '2026-12-21', statut: 'BROUILLON', montant_ttc: 301.475, reste_a_payer: 301.475, bl_numeros: 'BL-0010' }, { id: 22, numero: 'FAC-0022', client_name: 'X', date_facture: '2026-11-01', statut: 'PAYEE', montant_ttc: 10, reste_a_payer: 0 }, { id: 23, numero: 'FAC-0023', client_name: 'Y', date_facture: '2026-11-01', statut: 'PARTIELLE', montant_ttc: 10, reste_a_payer: 5 }, { id: 24, numero: 'FAC-0024', client_name: 'Z', date_facture: '2026-11-01', statut: 'ANNULEE', montant_ttc: 10, reste_a_payer: 0 }],
  '/api/factures/stats': { total: 12, brouillon: 2, total_ttc: 5000, total_paye: 3200, total_du: 1800 },
  '/api/factures/21': { id: 21, numero: 'FAC-0021', client_name: 'Delta Mécanique', date_facture: '2026-11-21', date_echeance: '2026-12-21', statut: 'PARTIELLE', montant_ht: 250, montant_fodec: 2.5, montant_tva: 47.975, timbre: 1, montant_ttc: 301.475, montant_paye: 100, reste_a_payer: 201.475, lignes: [{ id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125, remise_pct: 0, taux_tva: 19, montant_ht: 250, bl_numero: 'BL-0010' }], tva_recap: [{ taux_tva: 19, base: 252.5, montant_tva: 47.975 }], bls: [{ id: 10, numero: 'BL-0010' }] },
  '/api/factures/bl-a-facturer': { clients: [{ client_id: 5, client_nom: 'Delta Mécanique', nb_bl: 2, montant_ttc: 400 }], bls: [{ id: 10, numero: 'BL-0010', client_id: 5, date_livraison: '2026-11-20', montant_ttc: 301.475, commande_numero: 'CMD-0040' }, { id: 11, numero: 'BL-0011', client_id: 5, date_livraison: '2026-11-22', montant_ttc: 98.5 }] },
  '/api/factures/estimate-bls': { totaux: { montant_ht: 250, montant_fodec: 2.5, montant_tva: 47.975, timbre: 1, montant_ttc: 301.475 }, tva_recap: [] },
  '/api/pricing/conditions': [{ id: 1, condition_type: 'REMISE_CLIENT', client_nom: 'Delta Mécanique', produit_id: 1, min_qty: 0, value_type: 'PERCENT', value: 10, valid_to: '2026-12-31', notes: 'Contrat' }, { id: 2, condition_type: 'MAJORATION', min_qty: 100, value_type: 'AMOUNT', value: 2.5 }, { id: 3, condition_type: 'BASE', produit_id: 1, min_qty: 0, value_type: 'AMOUNT', value: 125 }, { id: 4, condition_type: 'REMISE_VOLUME', min_qty: 50, value_type: 'PERCENT', value: 5 }],
  '/api/creances/summary': { clients: [{ client_id: 5, client_nom: 'Delta Mécanique', nb_factures: 2, total_facture: 600, total_paye: 100, total_du: 500, non_echu: 200, j_1_30: 300, j_31_60: 0, j_61_90: 0, j_90_plus: 0, niveau_relance: 1 }, { client_id: 6, client_nom: 'Tunisie Câbles', nb_factures: 1, total_facture: 90, total_paye: 0, total_du: 90, non_echu: 0, j_1_30: 0, j_31_60: 0, j_61_90: 0, j_90_plus: 90, niveau_relance: 4 }, { client_id: 7, client_nom: 'Alu Maghreb', nb_factures: 1, total_facture: 90, total_paye: 0, total_du: 90, non_echu: 0, j_1_30: 0, j_31_60: 90, j_61_90: 0, j_90_plus: 0, niveau_relance: 2 }, { client_id: 8, client_nom: 'Sotupa', nb_factures: 1, total_facture: 90, total_paye: 0, total_du: 90, non_echu: 0, j_1_30: 0, j_31_60: 0, j_61_90: 90, j_90_plus: 0, niveau_relance: 3 }], totals: { total_du: 770, non_echu: 200, j_1_30: 300, j_31_60: 90, j_61_90: 90, j_90_plus: 90, nb_clients: 4 } },
  '/api/creances/client/5': { client: { id: 5, nom: 'Delta Mécanique' }, factures: [{ id: 21, numero: 'FAC-0021', date_echeance: '2026-11-01', reste: 300, jours_retard: 26 }, { id: 22, numero: 'FAC-0022', date_echeance: '2026-12-20', reste: 200, jours_retard: 0 }], paiements: [{ id: 1, source: 'ENCAISSEMENT', type: 'VIREMENT', numero: 'ENC-2026-001', montant: 100, date_paiement: '2026-10-20' }], relances: [{ id: 1, niveau: 1, canal: 'EMAIL', notes: 'Premier rappel', date_relance: '2026-11-05' }] },
  '/api/factures/eligible-ofs': [{ id: 7, numero: 'OF-0007', quantite: 10, client_id: 5, client_nom: 'Delta Mécanique', produit_nom: 'Bague bronze Ø45' }],
  '/api/avoirs/preparation/21': { ttc_max: 300, lignes: [{ id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125, montant_ht: 250, qte_retour_deja: 0, qte_retour_max: 2, stockable: true }] },
  '/api/bl/stock/disponible': { stocke: true, disponible: 10, lots: [{ lot_numero: 'L1', quantite: 1.5, date_expiration: '2027-01-31' }, { lot_numero: 'L2', quantite: 8.5, date_expiration: '2027-06-30' }] },
  '/api/bl/11/detail': { id: 11, numero: 'BL-0011', type_bl: 'OF', statut: 'DRAFT', client_nom: 'Tunisie Câbles', of_numero: 'OF-0007', produit_nom: 'Bague bronze', quantite: 10, destinataire: 'Tunisie Câbles', adresse: 'Zone industrielle', lignes: [] },
  '/api/fournisseurs': [{ id: 3, code: 'FOURN-001', nom: 'Aciers du Sahel', ville: 'Sfax', telephone: '74 111 111', statut: 'ACTIF', mode_reglement: 'Virement', delai_paiement_jours: 60 }, { id: 4, code: 'FOURN-002', nom: 'Bronze Import', ville: 'Tunis', statut: 'INACTIF' }],
  '/api/materiaux': [{ id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_actuel: 12, stock_minimum: 20, prix_wac: 96, fournisseur: 'Aciers du Sahel' }, { id: 3, code: 'M-003', nom: 'Bronze CuSn8', unite: 'kg', stock_actuel: 80, stock_minimum: 30, prix_wac: 24, fournisseur: 'Bronze Import' }],
  '/api/achats/bc': [{ id: 14, numero: 'BC-0014', fournisseur: 'Aciers du Sahel', statut: 'DRAFT', date_commande: '2026-11-20', date_livraison_prevue: '2026-12-05', lignes: [{ id: 1, description: 'Tôle acier S355 10 mm', quantite: 20, unite: 'm²' }] }, { id: 15, numero: 'BC-0015', fournisseur: 'Bronze Import', statut: 'RECU', lignes: [] }, { id: 16, numero: 'BC-0016', fournisseur: 'X', statut: 'ENVOYE', lignes: [] }, { id: 17, numero: 'BC-0017', fournisseur: 'Y', statut: 'ANNULE', lignes: [] }, { id: 18, numero: 'BC-0018', fournisseur: 'Z', statut: 'RECU_PARTIEL', lignes: [] }],
  '/api/achats/bc/14': { id: 14, numero: 'BC-0014', fournisseur: 'Aciers du Sahel', statut: 'DRAFT', date_commande: '2026-11-20', date_livraison_prevue: '2026-12-05', notes: 'Urgent', lignes: [{ id: 1, description: 'Tôle acier S355 10 mm', quantite: 20, unite: 'm²' }] },
  '/api/achats/br': [{ id: 30, numero: 'BR-0030', bc_id: 14, bc_numero: 'BC-0014', fournisseur: 'Aciers du Sahel', statut: 'EN_ATTENTE', date_reception: '2026-11-25', posted_to_stock: false, lignes: [{ id: 101, bc_ligne_id: 1, description: 'Tôle acier S355 10 mm', unite: 'm²', quantite_commandee: 20, prix_wac: 96 }, { id: 102, bc_ligne_id: 2, description: 'Visserie', unite: 'boîte', quantite_commandee: 4, prix_wac: 0 }] }, { id: 31, numero: 'BR-0031', bc_id: 15, bc_numero: 'BC-0015', fournisseur: 'Bronze Import', statut: 'COMPLET', posted_to_stock: true, montant_ht: 1920, lignes: [] }, { id: 32, numero: 'BR-0032', bc_id: 16, bc_numero: 'BC-0016', statut: 'PARTIEL', lignes: [] }, { id: 33, numero: 'BR-0033', bc_id: 17, bc_numero: 'BC-0017', statut: 'ANNULE', lignes: [] }],
  '/api/achats/fa': [{ id: 50, fournisseur_id: 3, numero: 'FA-0050', fournisseur: 'Aciers du Sahel', numero_fournisseur: 'F-889', date_facture: '2026-11-22', date_echeance: '2027-01-21', statut: 'NEW', montant_ht: 1920, montant_tva: 364.8, timbre: 1, montant_ttc: 2285.8, montant_paye: 0 }, { id: 52, fournisseur_id: 3, numero: 'FA-0052', fournisseur: 'Aciers du Sahel', date_facture: '2026-10-01', date_echeance: '2026-12-01', statut: 'PARTIELLE', montant_ttc: 500, montant_paye: 100 }, { id: 51, fournisseur_id: 4, numero: 'FA-0051', fournisseur: 'Bronze Import', date_facture: '2026-10-01', statut: 'PAYEE', montant_ttc: 90, montant_paye: 90 }, { id: 53, fournisseur_id: 4, numero: 'FA-0053', fournisseur: 'Bronze Import', date_facture: '2026-10-01', statut: 'ANNULEE', montant_ttc: 90, montant_paye: 0 }],
  '/api/achats/fa/50': { id: 50, numero: 'FA-0050', fournisseur: 'Aciers du Sahel', numero_fournisseur: 'F-889', date_facture: '2026-11-22', date_echeance: '2027-01-21', statut: 'NEW', montant_ht: 1920, montant_tva: 364.8, timbre: 1, montant_ttc: 2285.8, montant_paye: 0, lignes: [{ id: 1, description: 'Tôle acier S355 10 mm', quantite: 20, prix_unitaire_snapshot: 96, montant: 1920, taux_tva: 19 }] },
  '/api/achats/br-a-facturer': { brs: [{ id: 30, numero: 'BR-0030', date_reception: '2026-11-25', bc_numero: 'BC-0014', fournisseur_id: 3, fournisseur_nom: 'Aciers du Sahel', montant_ht: 1000 }, { id: 31, numero: 'BR-0031', date_reception: '2026-11-26', bc_numero: 'BC-0015', fournisseur_id: 3, fournisseur_nom: 'Aciers du Sahel', montant_ht: 500 }], litiges: [{ id: 40, numero: 'BR-0040', fournisseur_id: 3 }] },
  '/api/achats/paiements': [{ id: 1, numero: 'PF-2026-001', fournisseur_nom: 'Aciers du Sahel', date_paiement: '2026-11-10', montant_total: 300, moyens: 'VIREMENT 300', factures: 'FA-0052', disponible: 0, statut: 'VALIDE' }],
  '/api/achats/da': [{ id: 1, numero: 'DA-2026-001', da_numero: 'DA-2026-001', materiau_nom: 'Tôle acier S355', description: 'Tôle acier S355', quantite: 30, unite: 'm²', urgence: 'URGENT', statut: 'PENDING', demandeur_nom: 'Sami B', notes: 'Pour OF-12', bc: null }, { id: 2, numero: 'DA-2026-002', da_numero: 'DA-2026-002', description: 'Bronze', quantite: 10, unite: 'kg', urgence: 'NORMALE', statut: 'ORDERED', bc: { id: 14, bc_numero: 'BC-0014' } }, { id: 3, numero: 'DA-2026-003', description: 'A', quantite: 1, urgence: 'NORMAL', statut: 'REJECTED' }, { id: 4, numero: 'DA-2026-004', description: 'B', quantite: 1, urgence: 'NORMAL', statut: 'DRAFT' }, { id: 5, numero: 'DA-2026-005', description: 'C', quantite: 1, urgence: 'NORMAL', statut: 'RECEIVED' }, { id: 6, numero: 'DA-2026-006', description: 'D', quantite: 1, urgence: 'NORMAL', statut: 'CANCELLED' }, { id: 7, numero: 'DA-2026-007', description: 'E', quantite: 1, urgence: 'NORMAL', statut: 'APPROVED' }],
  '/api/achats/demandes-prix': [{ id: 5, numero: 'DP-2026-005', objet: 'Acier S355', statut: 'OUVERTE', date_limite: '2026-12-10', nb_lignes: 3, nb_fournisseurs: 2, nb_reponses: 2, fournisseurs: 'Aciers du Sahel, Bronze Import' }, { id: 6, numero: 'DP-2026-006', objet: 'Bronze', statut: 'COMMANDEE', nb_lignes: 1, nb_fournisseurs: 1, nb_reponses: 1 }, { id: 7, numero: 'DP-2026-007', statut: 'ANNULEE', nb_lignes: 1, nb_fournisseurs: 1, nb_reponses: 0 }],
  '/api/achats/demandes-prix/5': { id: 5, numero: 'DP-2026-005', objet: 'Acier S355', statut: 'OUVERTE', date_limite: '2026-12-10', lignes: [{ id: 11, description: 'Tôle acier S355', quantite: 20, unite: 'm²', dernier_prix_min: 94, offres: { '3': { prix_unitaire: 96, delai_jours: 7 }, '4': { prix_unitaire: 92, delai_jours: 14 } } }, { id: 12, description: 'Visserie', quantite: 4, unite: 'boîte', offres: { '3': { prix_unitaire: 40 } } }], fournisseurs: [{ fournisseur_id: 3, nom: 'Aciers du Sahel' }, { fournisseur_id: 4, nom: 'Bronze Import' }], bcs: [] },
  '/api/mrp/run': { rows: [{ id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', on_hand: 12, reserved: 30, incoming: 5, reorder_point: 20, reorder_qty: 10, net: -13, suggested_qty: 40, action: 'PURCHASE' }, { id: 5, code: 'M-005', nom: 'Visserie M12', unite: 'boîte', on_hand: 100, reserved: 0, incoming: 0, reorder_point: 10, reorder_qty: 0, net: 100, suggested_qty: 0, action: null }], nb_suggestions: 1, total_materials: 9 },
  '/api/devis/3': { id: 3, numero: 'DEV-0003', client_name: 'Delta Mécanique', date_devis: '2026-11-01', date_validite: '2026-12-01', montant_ht: 250, montant_fodec: 2.5, taux_tva: 19, montant_tva: 47.975, timbre: 1, montant_ttc: 301.475, statut: 'ENVOYE', notes: 'Livraison sous 15 j', lignes: [{ id: 1, produit_id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125, montant_ht: 250 }] },
}
Object.assign(SAMPLE, SAMPLE_PRODUCTION)
// One sample file per feature (scripts/scan-samples/*.mjs) exporting { SAMPLE, STATES }.
const EXTRA_STATES = []
for (const f of readdirSync(new URL('./scan-samples/', import.meta.url)).filter((x) => x.endsWith('.mjs')).sort()) {
  const m = await import(new URL('./scan-samples/' + f, import.meta.url))
  Object.assign(SAMPLE, m.SAMPLE ?? {})
  EXTRA_STATES.push(...(m.STATES ?? []))
}
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' })
let failures = 0
let viewCount = 0
for (const theme of ['dark', 'light']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme })
  await ctx.addInitScript((t) => {
    localStorage.setItem('sofem-theme', t)
    if (!location.pathname.endsWith('/login')) { localStorage.setItem('token', 'scan'); localStorage.setItem('role', 'ADMIN'); localStorage.setItem('prenom', 'Scan') }
  }, theme)
  await ctx.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const body = SAMPLE[path] ?? (path.startsWith('/api/auth') ? {} : [])
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  const page = await ctx.newPage()
  const states = []
  for (const r of routes) states.push([r, async () => {}])
  states.push(['/ (palette open)', async (p) => { await p.keyboard.press('Control+k') }])
  states.push(['/sales/quotes/new (client list open)', async (p) => { await p.getByLabel('Client').click() }])
  states.push(['/sales/quotes/new (item chosen, line filled)', async (p) => { const r = p.getByRole('row').nth(1); await r.getByLabel('Article').click(); await p.keyboard.press('Enter') }])
  states.push(['/sales/quotes/3', async () => {}])
  states.push(['/sales/orders/40', async () => {}])
  states.push(['/sales/delivery/10', async () => {}])
  states.push(['/sales/delivery/new (item chosen)', async (p) => { const r = p.getByRole('row').nth(1); await r.getByLabel('Article').click(); await p.keyboard.press('Enter') }])
  states.push(['/sales/invoices/21', async () => {}])
  states.push(['/sales/invoices/21 (credit note)', async (p) => { await p.getByRole('button', { name: /Créer un avoir|Create a credit note/ }).click(); await p.waitForTimeout(400) }])
  states.push(['/sales/invoices/new (from OF)', async (p) => { await p.getByRole('button', { name: /ordre de fabrication|production order/i }).click(); await p.getByLabel(/Ordre de fabrication terminé|Completed production/).click(); await p.waitForTimeout(300) }])
  states.push(['/sales/pricing (new drawer)', async (p) => { await p.getByRole('button', { name: /Nouvelle condition|New condition/ }).click(); await p.waitForTimeout(300) }])
  states.push(['/sales/receivables (customer drawer)', async (p) => { await p.getByText('Delta Mécanique').click(); await p.waitForTimeout(500) }])
  states.push(['/sales/receivables (payment form)', async (p) => { await p.getByText('Delta Mécanique').click(); await p.getByRole('button', { name: /Encaisser|Collect/ }).click(); await p.getByLabel(/Montant reçu|Amount received/).fill('350'); await p.waitForTimeout(400) }])
  states.push(['/sales/delivery/11', async () => {}])
  states.push(['/purchasing/suppliers (drawer)', async (p) => { await p.getByText('Aciers du Sahel').click(); await p.waitForTimeout(300) }])
  states.push(['/purchasing/orders/14', async () => {}])
  states.push(['/purchasing/orders/new (item chosen)', async (p) => { const r = p.getByRole('row').nth(1); await r.getByLabel('Article').click(); await p.keyboard.press('Enter') }])
  states.push(['/purchasing/receipts/30', async () => {}])
  states.push(['/purchasing/invoices', async () => {}])
  states.push(['/purchasing/invoices/50', async () => {}])
  states.push(['/purchasing/invoices/new (supplier chosen)', async (p) => { await p.getByLabel(/Fournisseur avec des BR/).click(); await p.keyboard.press('Enter'); await p.getByLabel(/Montant TTC de la facture papier/).fill('1700'); await p.waitForTimeout(400) }])
  states.push(['/purchasing/payments (form)', async (p) => { await p.getByRole('button', { name: /Nouveau règlement/ }).click(); await p.getByLabel(/Fournisseur avec des factures/).click(); await p.keyboard.press('Enter'); await p.getByRole('row').nth(1).getByLabel('Montant').fill('1000'); await p.waitForTimeout(500) }])
  states.push(['/purchasing/requests (drawer)', async (p) => { await p.getByText('DA-2026-001').click(); await p.waitForTimeout(400) }])
  states.push(['/purchasing/rfq/5', async (p) => { await p.getByLabel(/^Prix /).first().waitFor(); await p.waitForTimeout(300) }])
  states.push(['/purchasing/rfq/new', async () => {}])
  states.push(['/stock/materials (drawer)', async (p) => { await p.getByText('Tôle acier S355').click(); await p.waitForTimeout(400) }])
  states.push(['/sales/delivery/10 (lot panel)', async (p) => { await p.getByRole('button', { name: /Choisir les quantités|Choose quantities/ }).click(); await p.waitForTimeout(500) }])
  states.push(['/sales/invoices/new (customer chosen)', async (p) => { await p.getByLabel(/Client avec des BL/).click(); await p.keyboard.press('Enter'); await p.waitForTimeout(400) }])
  states.push(['/sales/customers (drawer open)', async (p) => { await p.getByText('Delta Mécanique').click() }])
  states.push(['/sales/customers (new drawer, name error)', async (p) => { await p.getByRole('button', { name: /Nouveau client|New customer/ }).click(); await p.getByRole('button', { name: /Enregistrer|Save/ }).click() }])
  states.push(...STATES_PRODUCTION)
  states.push(...EXTRA_STATES)
  // SCAN_ONLY=<regex> limits the run to matching view labels (e.g. to re-check views that timed out).
  const only = process.env.SCAN_ONLY ? new RegExp(process.env.SCAN_ONLY) : null
  const run = only ? states.filter(([label]) => only.test(label)) : states
  viewCount = run.length
  for (const [label, act] of run) {
    const path = label.split(' ')[0]
    if (process.env.SCAN_VERBOSE) console.log(`[${theme}] ${label}`)
    let bad
    try {
      await page.goto(BASE + (path === '/' ? '/' : path), { waitUntil: 'networkidle' })
      await page.waitForTimeout(150)
      await act(page)
      // SCAN_SELFTEST=1 injects deliberately unreadable text: the scan must then fail.
      if (process.env.SCAN_SELFTEST) await page.addStyleTag({ content: 'h1,h2{color:#6b7280!important}' })
      await page.waitForTimeout(150)
      // A late navigation (e.g. Vite reloading after optimizing a new dependency) destroys the context: measure again once.
      bad = await page.evaluate(scan).catch(async () => { await page.waitForLoadState('networkidle'); return page.evaluate(scan) })
    } catch (e) {
      // A broken state is a failure of the scan, not a crash: report it with its label and keep going.
      failures++; console.log(`ERROR [${theme}] ${label}: ${String(e.message).split('\n')[0]}`)
      continue
    }
    for (const b of bad) { failures++; console.log(`FAIL [${theme}] ${label}: "${b.text}" <${b.selector}> ${b.ratio} < ${b.need}`) }
  }
  await ctx.close()
}
await browser.close()
console.log(failures ? `\n${failures} contrast failure(s)` : `\nOK: ${viewCount} views x 2 themes, no contrast failures`)
process.exit(failures ? 1 : 0)
