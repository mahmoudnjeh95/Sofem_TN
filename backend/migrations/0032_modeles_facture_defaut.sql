-- Ready-made invoice templates (Paramètres › Modèles de facture). None is the default:
-- the printed look stays the company's own until a user picks one (or a customer is given one).
-- ON CONFLICT: a template the user already has under the same name is left as it is.
INSERT INTO modeles_document (nom, parametres) VALUES
('Classique bleu', '{"pdf_couleur_principale": "#1F4E79", "pdf_couleur_tableau": "#1F4E79",
  "facture_colonnes": "ref,qte,unite,pu,remise,tva,total_ht"}'),
('Sobre noir et blanc', '{"pdf_couleur_principale": "#111111", "pdf_couleur_tableau": "#444444",
  "facture_colonnes": "qte,unite,pu,tva,total_ht"}'),
('Détaillé (HT et TTC par ligne)', '{"facture_colonnes": "ref,qte,unite,pu,remise,tva,total_ht,total_ttc"}'),
('Bilingue français / arabe', '{"facture_langue": "FR_AR"}'),
('Export (sans TVA)', '{"facture_titre": "FACTURE EXPORT", "facture_colonnes": "ref,qte,unite,pu,remise,total_ht",
  "facture_mention_bas": "Opération d''exportation exonérée de la TVA."}'),
('Prestations de service', '{"pdf_couleur_principale": "#2E7D32", "pdf_couleur_tableau": "#2E7D32",
  "facture_colonnes": "qte,pu,tva,total_ht", "facture_afficher_bl": "false"}')
ON CONFLICT (nom) DO NOTHING;
