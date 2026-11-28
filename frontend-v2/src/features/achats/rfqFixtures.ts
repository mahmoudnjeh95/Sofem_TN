export const DP = {
  id: 5, numero: 'DP-2026-005', objet: 'Acier S355', statut: 'OUVERTE', date_limite: '2026-12-10', notes: null,
  lignes: [
    { id: 11, materiau_id: 2, description: 'Tôle acier S355', quantite: 20, unite: 'm²', dernier_prix_min: 94, offres: { '3': { ligne_id: 11, fournisseur_id: 3, prix_unitaire: 96, delai_jours: 7 }, '4': { ligne_id: 11, fournisseur_id: 4, prix_unitaire: 92, delai_jours: 14 } }, meilleur_fournisseur_id: 4, meilleur_prix: 92 },
    { id: 12, materiau_id: null, description: 'Visserie', quantite: 4, unite: 'boîte', dernier_prix_min: null, offres: { '3': { ligne_id: 12, fournisseur_id: 3, prix_unitaire: 40, delai_jours: null } }, meilleur_fournisseur_id: 3, meilleur_prix: 40 },
    { id: 13, materiau_id: null, description: 'Peinture', quantite: 2, unite: 'L', dernier_prix_min: null, offres: {}, meilleur_fournisseur_id: null, meilleur_prix: null },
  ],
  fournisseurs: [{ fournisseur_id: 3, nom: 'Aciers du Sahel' }, { fournisseur_id: 4, nom: 'Bronze Import' }],
  bcs: [],
}
export const DP_LIST = [
  { id: 5, numero: 'DP-2026-005', objet: 'Acier S355', statut: 'OUVERTE', date_limite: '2026-12-10', nb_lignes: 3, nb_fournisseurs: 2, nb_reponses: 2, fournisseurs: 'Aciers du Sahel, Bronze Import' },
  { id: 6, numero: 'DP-2026-006', objet: 'Bronze', statut: 'COMMANDEE', nb_lignes: 1, nb_fournisseurs: 1, nb_reponses: 1, fournisseurs: 'Bronze Import' },
]
