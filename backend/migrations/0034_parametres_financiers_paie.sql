-- Payroll, phase 0 (accountant's spec docs/payroll/ACCOUNTANT_SPEC.md, P0.1-P0.8, Appendix C).
--
-- 1. "Paramètres financiers" (P0.8, generalises D1): every rate, amount, scale, due date and payroll
--    account that can change is a dated parameter. The value of a key on a day is the non-cancelled row
--    with the greatest date_effet on or before that day (payment date for tax items, last day of the
--    period for social items). Undated parameters are stored at 1900-01-01; an edit cancels the previous
--    row and inserts a new one, so the history is always kept.
CREATE TABLE IF NOT EXISTS parametres_financiers_catalogue (
    cle                 VARCHAR(60) PRIMARY KEY,
    libelle_fr          TEXT NOT NULL,
    sous_section        VARCHAR(30) NOT NULL,
    unite               VARCHAR(30),
    type                VARCHAR(20) NOT NULL,   -- POURCENT MONTANT_TND NOMBRE HEURES JOURS MOIS DATE_JJ_MM JOUR_DU_MOIS BOOLEEN ENUM BAREME_JSON LISTE_JSON COMPTE TEXTE
    valeurs_enum        TEXT,                   -- ENUM: allowed values, comma separated
    date_effet_requise  BOOLEAN NOT NULL DEFAULT TRUE,
    defaut              TEXT,
    min                 TEXT,
    max                 TEXT,
    source_legale       TEXT,
    a_confirmer         BOOLEAN NOT NULL DEFAULT FALSE,
    roles_edition       VARCHAR(10) NOT NULL DEFAULT 'A',   -- A | AF, mapped to roles in payroll/catalogue.py EDIT_ROLES
    systeme             BOOLEAN NOT NULL DEFAULT FALSE,
    ordre               INTEGER NOT NULL DEFAULT 0,
    aide                TEXT
);

CREATE TABLE IF NOT EXISTS parametres_financiers (
    id          SERIAL PRIMARY KEY,
    cle         VARCHAR(60) NOT NULL REFERENCES parametres_financiers_catalogue(cle),
    date_effet  DATE NOT NULL,
    valeur      TEXT NOT NULL,
    source      TEXT,
    commentaire TEXT,
    a_confirmer BOOLEAN NOT NULL DEFAULT FALSE,   -- this value still has to be confirmed by the accountant
    created_by  INTEGER,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    annule      BOOLEAN NOT NULL DEFAULT FALSE,
    annule_by   INTEGER,
    annule_at   TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_parametres_financiers_cle_date
    ON parametres_financiers (cle, date_effet) WHERE NOT annule;
CREATE INDEX IF NOT EXISTS ix_parametres_financiers_cle ON parametres_financiers (cle, date_effet);

-- BEGIN GENERATED CATALOGUE (scripts/gen_param_catalogue.py)
INSERT INTO parametres_financiers_catalogue (cle, libelle_fr, sous_section, unite, type, valeurs_enum,
    date_effet_requise, defaut, min, max, source_legale, a_confirmer, roles_edition, systeme, ordre, aide) VALUES
    ('cnss_salarie', 'Cotisation CNSS salarié', 'paie_cnss', '%', 'POURCENT', NULL, TRUE, '9.18', '0', '100', 'Régime CNSS non agricole', FALSE, 'A', FALSE, 1, NULL),
    ('perte_emploi_salarie', 'Assurance perte d''emploi — part salariale', 'paie_cnss', '%', 'POURCENT', NULL, TRUE, '0.50', '0', '100', 'LF 2025 (art. 17 as reported)', TRUE, 'A', FALSE, 2, NULL),
    ('cnss_patronal', 'Cotisation CNSS patronale', 'paie_cnss', '%', 'POURCENT', NULL, TRUE, '16.57', '0', '100', 'Régime CNSS non agricole', FALSE, 'A', FALSE, 3, NULL),
    ('perte_emploi_patronal', 'Assurance perte d''emploi — part patronale', 'paie_cnss', '%', 'POURCENT', NULL, TRUE, '0.50', '0', '100', 'LF 2025', TRUE, 'A', FALSE, 4, NULL),
    ('accident_travail', 'Accident du travail (taux notifié par la CNSS)', 'paie_cnss', '%', 'POURCENT', NULL, TRUE, '0.50', '0', '100', 'Notification CNSS (classe de risque)', TRUE, 'A', FALSE, 5, NULL),
    ('cnss_plafond_mensuel', 'Plafond mensuel de l''assiette CNSS (vide = pas de plafond)', 'paie_cnss', 'TND', 'MONTANT_TND', NULL, TRUE, '', '0', NULL, 'Régime CNSS', TRUE, 'A', FALSE, 6, NULL),
    ('irpp_perte_emploi_deductible', 'La cotisation perte d''emploi salariale est déductible du revenu imposable', 'paie_cnss', 'bool', 'BOOLEEN', NULL, TRUE, 'true', NULL, NULL, 'CIRPP art. 25 (cotisations sociales obligatoires)', TRUE, 'A', FALSE, 7, NULL),
    ('paie_regime_horaire_defaut', 'Régime horaire par défaut', 'paie_cnss', 'enum', 'ENUM', '48,40,PARTIEL', FALSE, '48', NULL, NULL, 'CT art. 79 et s.', TRUE, 'AF', FALSE, 8, NULL),
    ('heures_mensuelles_48', 'Heures mensuelles — régime 48 h', 'paie_cnss', 'h', 'HEURES', NULL, TRUE, '208', '1', '400', 'Pratique (48×52/12) / convention', TRUE, 'AF', FALSE, 9, NULL),
    ('heures_mensuelles_40', 'Heures mensuelles — régime 40 h', 'paie_cnss', 'h', 'HEURES', NULL, TRUE, '173.333', '1', '400', 'Pratique (40×52/12) / convention', TRUE, 'AF', FALSE, 10, NULL),
    ('jours_ouvrables_mois', 'Jours ouvrables par mois (méthode JOURS_26)', 'paie_cnss', 'j', 'JOURS', NULL, TRUE, '26', '1', '31', 'Pratique', FALSE, 'AF', FALSE, 11, NULL),
    ('paie_methode_journalier', 'Méthode du taux journalier / prorata', 'paie_cnss', 'enum', 'ENUM', 'JOURS_OUVRES_CALENDRIER,JOURS_26,JOURS_30', TRUE, 'JOURS_OUVRES_CALENDRIER', NULL, NULL, 'Convention / pratique', TRUE, 'AF', FALSE, 12, NULL),
    ('temps_partiel_max_pct', 'Durée maximale du temps partiel (% de la durée normale)', 'paie_cnss', '%', 'POURCENT', NULL, TRUE, '70', '0', '100', 'CT art. 94-2', TRUE, 'A', FALSE, 13, NULL),
    ('paie_jour_paiement', 'Jour de paiement prévu (0 = dernier jour du mois ; N = jour N du mois suivant)', 'paie_cnss', 'n°', 'JOUR_DU_MOIS', NULL, FALSE, '0', '0', '31', NULL, FALSE, 'AF', FALSE, 14, NULL),
    ('maladie_jours_payes_employeur', 'Jours de maladie maintenus par l''employeur', 'paie_cnss', 'j', 'JOURS', NULL, TRUE, '0', '0', '365', 'Convention collective', TRUE, 'AF', FALSE, 15, NULL),
    ('maternite_jours', 'Durée du congé de maternité', 'paie_cnss', 'j', 'JOURS', NULL, TRUE, '', '0', '365', 'CT / loi CNSS', TRUE, 'A', FALSE, 16, NULL),
    ('retenue_max_pct_net', 'Retenues (avances, prêts, oppositions) — maximum en % du net', 'paie_cnss', '%', 'POURCENT', NULL, TRUE, '100', '0', '100', 'CT (quotité saisissable)', TRUE, 'A', FALSE, 17, NULL),
    ('retenue_alerte_pct_net', 'Retenues — seuil d''alerte en % du net', 'paie_cnss', '%', 'POURCENT', NULL, FALSE, '30', '0', '100', NULL, FALSE, 'AF', FALSE, 18, NULL),
    ('prime_alerte_mois_consecutifs', 'Alerte « prime exceptionnelle qui semble régulière » après', 'paie_cnss', 'mois', 'MOIS', NULL, FALSE, '3', '1', '12', NULL, FALSE, 'AF', FALSE, 19, NULL),
    ('attestation_salaire_nb_mois', 'Attestation de salaire : nombre de mois moyennés', 'paie_cnss', 'mois', 'MOIS', NULL, FALSE, '3', '1', '24', NULL, FALSE, 'AF', FALSE, 20, NULL),
    ('paie_impression_max_fiches', 'Impression groupée : nombre maximal de fiches', 'paie_cnss', 'n', 'NOMBRE', NULL, FALSE, '500', '1', '5000', NULL, FALSE, 'A', FALSE, 21, NULL),
    ('archivage_paie_annees', 'Durée de conservation des documents de paie', 'paie_cnss', 'ans', 'NOMBRE', NULL, FALSE, '10', '1', '100', 'CT / Code de commerce', TRUE, 'A', FALSE, 22, NULL),
    ('cnss_tolerance_ecart', 'Tolérance d''écart d''arrondi CNSS (fiches vs DS)', 'paie_cnss', 'TND', 'MONTANT_TND', NULL, FALSE, '0.010', '0', '10', NULL, FALSE, 'AF', FALSE, 23, NULL),
    ('cnss_ds_lignes_par_page', 'Lignes par page de l''état DS', 'paie_cnss', 'n', 'NOMBRE', NULL, FALSE, '12', '1', '100', 'Formulaire CNSS', TRUE, 'AF', FALSE, 24, NULL),
    ('employeur_cnss_numero', 'N° d''affiliation CNSS employeur (+ clé, ex. 12345678-12)', 'paie_cnss', 'texte', 'TEXTE', NULL, FALSE, '', NULL, NULL, 'CNSS', FALSE, 'A', FALSE, 25, 'Obligatoire pour imprimer une fiche de paie validée'),
    ('employeur_cnss_code_exploitation', 'Code d''exploitation CNSS', 'paie_cnss', 'texte', 'TEXTE', NULL, FALSE, '', NULL, NULL, 'CNSS', TRUE, 'A', FALSE, 26, NULL),
    ('employeur_activite', 'Activité de l''employeur', 'paie_cnss', 'texte', 'TEXTE', NULL, FALSE, '', NULL, NULL, NULL, FALSE, 'A', FALSE, 27, NULL),
    ('employeur_code_activite', 'Code d''activité de l''employeur', 'paie_cnss', 'texte', 'TEXTE', NULL, FALSE, '', NULL, NULL, NULL, FALSE, 'A', FALSE, 28, NULL),
    ('paie_convention_collective', 'Convention collective applicable', 'paie_cnss', 'texte', 'TEXTE', NULL, TRUE, '', NULL, NULL, 'Convention sectorielle', TRUE, 'A', FALSE, 29, NULL),
    ('paie_compte_virement_id', 'Compte bancaire de virement des salaires (trésorerie)', 'paie_cnss', 'compte trésorerie', 'TEXTE', NULL, FALSE, '', NULL, NULL, NULL, FALSE, 'AF', FALSE, 30, NULL),
    ('paie_signataire_nom', 'Signataire des attestations — nom', 'paie_cnss', 'texte', 'TEXTE', NULL, FALSE, '', NULL, NULL, NULL, FALSE, 'A', FALSE, 31, NULL),
    ('paie_signataire_qualite', 'Signataire des attestations — qualité', 'paie_cnss', 'texte', 'TEXTE', NULL, FALSE, '', NULL, NULL, NULL, FALSE, 'A', FALSE, 32, NULL),
    ('paie_signataires_virement', 'Signataires des ordres de virement (1 ou 2 noms séparés par ;)', 'paie_cnss', 'texte', 'TEXTE', NULL, FALSE, '', NULL, NULL, NULL, FALSE, 'A', FALSE, 33, NULL),
    ('virement_format', 'Format du fichier de virement', 'paie_cnss', 'enum', 'ENUM', 'GENERIC_CSV', FALSE, 'GENERIC_CSV', NULL, NULL, 'Banque', TRUE, 'AF', FALSE, 34, NULL),
    ('virement_mouvement_groupe', 'Ordre de virement exécuté : un seul mouvement bancaire', 'paie_cnss', 'bool', 'BOOLEEN', NULL, FALSE, 'false', NULL, NULL, 'Banque', TRUE, 'AF', FALSE, 35, NULL),
    ('fiche_mention_bas', 'Mention libre en bas de la fiche de paie', 'paie_cnss', 'texte', 'TEXTE', NULL, FALSE, '', NULL, NULL, NULL, FALSE, 'AF', FALSE, 36, NULL),
    ('paie_lieu_edition', 'Lieu d''édition des documents de paie (vide = ville de la société)', 'paie_cnss', 'texte', 'TEXTE', NULL, FALSE, '', NULL, NULL, NULL, FALSE, 'AF', FALSE, 37, NULL),
    ('certificat_libre_engagement', 'Certificat de travail : mention « libre de tout engagement »', 'paie_cnss', 'bool', 'BOOLEEN', NULL, FALSE, 'true', NULL, NULL, NULL, FALSE, 'AF', FALSE, 38, NULL),
    ('bareme_irpp', 'Barème annuel de l''IRPP (tranches, taux)', 'irpp_css', 'JSON', 'BAREME_JSON', NULL, TRUE, '[[5000,0],[10000,15],[20000,25],[30000,30],[40000,33],[50000,36],[70000,38],[null,40]]', NULL, NULL, 'CIRPP art. 44, LF 2025', FALSE, 'A', FALSE, 39, NULL),
    ('irpp_calcul_auto', 'Calcul automatique de l''IRPP et de la CSS', 'irpp_css', 'bool', 'BOOLEEN', NULL, FALSE, 'true', NULL, NULL, NULL, FALSE, 'AF', FALSE, 40, NULL),
    ('irpp_frais_pro_taux', 'Abattement frais professionnels', 'irpp_css', '%', 'POURCENT', NULL, TRUE, '10', '0', '100', 'CIRPP art. 25', FALSE, 'A', FALSE, 41, NULL),
    ('irpp_frais_pro_plafond', 'Plafond annuel des frais professionnels', 'irpp_css', 'TND/an', 'MONTANT_TND', NULL, TRUE, '2000', '0', NULL, 'CIRPP art. 25', FALSE, 'A', FALSE, 42, NULL),
    ('irpp_deduction_chef_famille', 'Déduction chef de famille', 'irpp_css', 'TND/an', 'MONTANT_TND', NULL, TRUE, '300', '0', NULL, 'CIRPP art. 40', FALSE, 'A', FALSE, 43, NULL),
    ('irpp_deduction_enfant', 'Déduction par enfant à charge', 'irpp_css', 'TND/an', 'MONTANT_TND', NULL, TRUE, '100', '0', NULL, 'CIRPP art. 40', FALSE, 'A', FALSE, 44, NULL),
    ('irpp_enfants_max', 'Nombre maximal d''enfants ouvrant droit à déduction', 'irpp_css', 'n', 'NOMBRE', NULL, TRUE, '4', '0', '20', 'CIRPP art. 40', FALSE, 'A', FALSE, 45, NULL),
    ('irpp_deduction_etudiant', 'Déduction enfant étudiant non boursier', 'irpp_css', 'TND/an', 'MONTANT_TND', NULL, TRUE, '1000', '0', NULL, 'CIRPP art. 40', TRUE, 'A', FALSE, 46, NULL),
    ('irpp_deduction_handicape', 'Déduction enfant handicapé', 'irpp_css', 'TND/an', 'MONTANT_TND', NULL, TRUE, '2000', '0', NULL, 'CIRPP art. 40', TRUE, 'A', FALSE, 47, NULL),
    ('irpp_enfants_speciaux_dans_max', 'Les enfants étudiants / handicapés comptent dans le maximum', 'irpp_css', 'bool', 'BOOLEEN', NULL, TRUE, 'true', NULL, NULL, 'CIRPP art. 40', TRUE, 'A', FALSE, 48, NULL),
    ('irpp_parent_taux', 'Déduction parents à charge (% du revenu net)', 'irpp_css', '%', 'POURCENT', NULL, TRUE, '5', '0', '100', 'CIRPP art. 40', TRUE, 'A', FALSE, 49, NULL),
    ('irpp_parent_plafond', 'Plafond de la déduction par parent à charge', 'irpp_css', 'TND/an', 'MONTANT_TND', NULL, TRUE, '150', '0', NULL, 'CIRPP art. 40 (LF 2020 ?)', TRUE, 'A', FALSE, 50, NULL),
    ('irpp_date_situation_famille', 'Date d''appréciation de la situation de famille', 'irpp_css', 'JJ-MM', 'DATE_JJ_MM', NULL, FALSE, '01-01', NULL, NULL, 'CIRPP', TRUE, 'A', FALSE, 51, NULL),
    ('css_taux', 'Contribution sociale de solidarité — salariés (% du revenu imposable)', 'irpp_css', '%', 'POURCENT', NULL, TRUE, '0.5', '0', '100', 'LF 2018, LF 2025, LF 2026 art. 87', TRUE, 'A', FALSE, 52, NULL),
    ('css_seuil_exoneration', 'Exonération CSS si revenu annuel imposable ≤', 'irpp_css', 'TND/an', 'MONTANT_TND', NULL, TRUE, '5000', '0', NULL, 'LF 2025 / LF 2026', FALSE, 'A', FALSE, 53, NULL),
    ('regul_decembre', 'Régularisation annuelle de l''IRPP en décembre', 'irpp_css', 'bool', 'BOOLEEN', NULL, FALSE, 'true', NULL, NULL, 'Pratique', TRUE, 'A', FALSE, 54, NULL),
    ('regul_remboursement_autorise', 'La régularisation peut rembourser l''IRPP retenu en trop', 'irpp_css', 'bool', 'BOOLEEN', NULL, FALSE, 'true', NULL, NULL, 'Pratique', TRUE, 'A', FALSE, 55, NULL),
    ('regul_sortie', 'Régularisation de l''IRPP au départ du salarié', 'irpp_css', 'bool', 'BOOLEEN', NULL, FALSE, 'true', NULL, NULL, 'Pratique', TRUE, 'A', FALSE, 56, NULL),
    ('regul_css', 'Régulariser aussi la CSS (un seul taux annuel)', 'irpp_css', 'bool', 'BOOLEEN', NULL, FALSE, 'false', NULL, NULL, NULL, TRUE, 'A', FALSE, 57, NULL),
    ('tfp', 'Taxe de formation professionnelle (1 % industries manufacturières, 2 % autres)', 'taxes_employeur', '%', 'POURCENT', NULL, TRUE, '1', '0', '100', 'Loi TFP', FALSE, 'A', FALSE, 58, NULL),
    ('tfp_exoneree', 'Entreprise exonérée de TFP', 'taxes_employeur', 'bool', 'BOOLEEN', NULL, TRUE, 'false', NULL, NULL, 'Régime d''incitation', TRUE, 'A', FALSE, 59, NULL),
    ('foprolos', 'FOPROLOS (à la charge de l''employeur)', 'taxes_employeur', '%', 'POURCENT', NULL, TRUE, '1', '0', '100', 'Loi FOPROLOS', FALSE, 'A', FALSE, 60, NULL),
    ('provision_13eme', 'Provisionner le 13e mois chaque mois', 'taxes_employeur', 'bool', 'BOOLEEN', NULL, FALSE, 'false', NULL, NULL, NULL, FALSE, 'AF', FALSE, 61, NULL),
    ('smig_mensuel_48', 'SMIG mensuel — régime 48 h', 'smig_smag', 'TND', 'MONTANT_TND', NULL, TRUE, '554.736', '0', NULL, 'Décret 67-2026', FALSE, 'A', FALSE, 62, NULL),
    ('smig_mensuel_40', 'SMIG mensuel — régime 40 h', 'smig_smag', 'TND', 'MONTANT_TND', NULL, TRUE, '470.251', '0', NULL, 'Décret 67-2026', FALSE, 'A', FALSE, 63, NULL),
    ('smig_horaire_48', 'SMIG horaire — régime 48 h', 'smig_smag', 'TND/h', 'MONTANT_TND', NULL, TRUE, '2.667', '0', NULL, 'Décret 67-2026', TRUE, 'A', FALSE, 64, NULL),
    ('smig_horaire_40', 'SMIG horaire — régime 40 h', 'smig_smag', 'TND/h', 'MONTANT_TND', NULL, TRUE, '2.713', '0', NULL, 'Décret 67-2026', TRUE, 'A', FALSE, 65, NULL),
    ('smag_journalier', 'SMAG journalier (salariés agricoles — non utilisé chez SOFEM)', 'smig_smag', 'TND/j', 'MONTANT_TND', NULL, TRUE, '', '0', NULL, 'Décret SMAG', TRUE, 'A', FALSE, 66, NULL),
    ('maj_hs_48', 'Majoration HS au-delà de 48 h (régime 48 h)', 'heures_sup', '%', 'POURCENT', NULL, TRUE, '75', '0', '300', 'CT art. 90', FALSE, 'A', FALSE, 67, NULL),
    ('hs_40_tranche1_heures', 'Régime 40 h : heures de la 1re tranche', 'heures_sup', 'h/sem.', 'HEURES', NULL, TRUE, '8', '0', '40', 'CT art. 90', TRUE, 'A', FALSE, 68, NULL),
    ('maj_hs_40_tranche1', 'Régime 40 h : majoration 1re tranche', 'heures_sup', '%', 'POURCENT', NULL, TRUE, '25', '0', '300', 'CT art. 90', TRUE, 'A', FALSE, 69, NULL),
    ('maj_hs_40_tranche2', 'Régime 40 h : majoration au-delà', 'heures_sup', '%', 'POURCENT', NULL, TRUE, '50', '0', '300', 'CT art. 90', TRUE, 'A', FALSE, 70, NULL),
    ('maj_hs_temps_partiel', 'Majoration des heures au-delà de l''horaire contractuel (temps partiel)', 'heures_sup', '%', 'POURCENT', NULL, TRUE, '50', '0', '300', 'CT art. 94-6', TRUE, 'A', FALSE, 71, NULL),
    ('maj_jour_ferie_travaille', 'Majoration jour férié chômé payé travaillé', 'heures_sup', '%', 'POURCENT', NULL, TRUE, '100', '0', '300', 'CT art. 112 / convention', TRUE, 'A', FALSE, 72, NULL),
    ('maj_repos_hebdo', 'Majoration jour de repos hebdomadaire travaillé', 'heures_sup', '%', 'POURCENT', NULL, TRUE, '100', '0', '300', 'Convention', TRUE, 'A', FALSE, 73, NULL),
    ('hs_max_hebdo_total', 'Durée hebdomadaire maximale (HS comprises)', 'heures_sup', 'h', 'HEURES', NULL, TRUE, '60', '1', '100', 'CT art. 93', FALSE, 'A', FALSE, 74, NULL),
    ('conge_jours_par_mois', 'Congé acquis par mois de travail effectif', 'conges', 'j', 'JOURS', NULL, TRUE, '1', '0', '5', 'CT art. 113', FALSE, 'A', FALSE, 75, NULL),
    ('conge_jours_par_mois_moins18', 'Idem, salariés de moins de 18 ans', 'conges', 'j', 'JOURS', NULL, TRUE, '2', '0', '5', 'CT art. 113', TRUE, 'A', FALSE, 76, NULL),
    ('conge_jours_par_mois_18_20', 'Idem, salariés de 18 à 20 ans', 'conges', 'j', 'JOURS', NULL, TRUE, '1.5', '0', '5', 'CT art. 113', TRUE, 'A', FALSE, 77, NULL),
    ('conge_anciennete_tranche_ans', 'Ancienneté donnant un jour supplémentaire (par tranche de)', 'conges', 'ans', 'NOMBRE', NULL, TRUE, '5', '1', '50', 'CT art. 113', FALSE, 'A', FALSE, 78, NULL),
    ('conge_anciennete_jours_par_tranche', 'Jours supplémentaires par tranche', 'conges', 'j', 'JOURS', NULL, TRUE, '1', '0', '10', 'CT art. 113', FALSE, 'A', FALSE, 79, NULL),
    ('conge_max_jours', 'Plafond annuel du congé', 'conges', 'j', 'JOURS', NULL, TRUE, '18', '0', '60', 'CT art. 113', FALSE, 'A', FALSE, 80, NULL),
    ('conge_periode_reference_debut', 'Début de la période de référence', 'conges', 'JJ-MM', 'DATE_JJ_MM', NULL, FALSE, '01-01', NULL, NULL, 'CT / convention', TRUE, 'A', FALSE, 81, NULL),
    ('conge_methode_indemnite', 'Méthode de l''indemnité de congé', 'conges', 'enum', 'ENUM', 'MAINTIEN,DIXIEME,MAX', TRUE, 'MAINTIEN', NULL, NULL, 'CT art. 117', TRUE, 'A', FALSE, 82, NULL),
    ('conge_prorata_absence', 'Règle d''acquisition en cas d''absence', 'conges', 'enum', 'ENUM', 'MOIS_COMPLET_SI_24J,PRORATA_JOURS', TRUE, 'MOIS_COMPLET_SI_24J', NULL, NULL, 'CT art. 118', TRUE, 'A', FALSE, 83, NULL),
    ('conge_jours_assimiles', 'Absences assimilées à du travail effectif (codes)', 'conges', 'JSON', 'LISTE_JSON', NULL, TRUE, '["CP","AT","MATERNITE","FERIE"]', NULL, NULL, 'CT art. 118', TRUE, 'A', FALSE, 84, NULL),
    ('conge_solde_negatif_autorise', 'Autoriser un solde de congé négatif', 'conges', 'bool', 'BOOLEEN', NULL, FALSE, 'false', NULL, NULL, NULL, FALSE, 'AF', FALSE, 85, NULL),
    ('indemnite_licenciement_jours_par_mois', 'Indemnité de licenciement : jours de salaire par mois d''ancienneté', 'rubriques', 'j', 'JOURS', NULL, TRUE, '1', '0', '31', 'CT art. 22', TRUE, 'A', FALSE, 86, NULL),
    ('indemnite_licenciement_plafond_mois', 'Indemnité de licenciement : plafond (mois de salaire)', 'rubriques', 'mois', 'MOIS', NULL, TRUE, '3', '0', '60', 'CT art. 22', TRUE, 'A', FALSE, 87, NULL),
    ('cdd_cas_autorises', 'Cas légaux de recours au CDD', 'rubriques', 'JSON', 'LISTE_JSON', NULL, TRUE, '', NULL, NULL, 'Loi 2025-9, CT art. 6-4', TRUE, 'A', FALSE, 88, NULL),
    ('teledeclaration_adherent', 'SOFEM adhère à la télédéclaration / télépaiement', 'echeances', 'bool', 'BOOLEEN', NULL, TRUE, 'true', NULL, NULL, 'DGI', TRUE, 'A', FALSE, 89, NULL),
    ('declaration_mensuelle_jour', 'Jour limite de la déclaration mensuelle (20 télédéclarants, 28 autres)', 'echeances', 'n°', 'JOUR_DU_MOIS', NULL, TRUE, '20', '1', '28', 'DGI calendrier fiscal', TRUE, 'A', FALSE, 90, NULL),
    ('cnss_echeance_jour', 'Jour limite de la déclaration / paiement CNSS après le trimestre', 'echeances', 'n°', 'JOUR_DU_MOIS', NULL, TRUE, '15', '1', '28', 'Régime CNSS', FALSE, 'A', FALSE, 91, NULL),
    ('declaration_employeur_date', 'Date limite de la déclaration d''employeur (année N+1)', 'echeances', 'JJ-MM', 'DATE_JJ_MM', NULL, TRUE, '30-04', NULL, NULL, 'DGI calendrier 2026', TRUE, 'A', FALSE, 92, NULL),
    ('is_declaration_date', 'Date limite déclaration IS', 'echeances', 'JJ-MM', 'DATE_JJ_MM', NULL, TRUE, '25-03', NULL, NULL, 'CIRPP', FALSE, 'A', FALSE, 93, NULL),
    ('is_acomptes_dates', 'Dates des acomptes provisionnels IS', 'echeances', 'JSON', 'LISTE_JSON', NULL, TRUE, '["28-06","28-09","28-12"]', NULL, NULL, 'CIRPP', FALSE, 'A', FALSE, 94, NULL),
    ('tej_code_salaires', 'Code d''opération TEJ — salaires', 'echeances', 'texte', 'TEXTE', NULL, TRUE, '', NULL, NULL, 'Plateforme TEJ', TRUE, 'AF', FALSE, 95, NULL),
    ('tej_code_css_salaires', 'Code d''opération TEJ — CSS sur salaires', 'echeances', 'texte', 'TEXTE', NULL, TRUE, '', NULL, NULL, 'Plateforme TEJ', TRUE, 'AF', FALSE, 96, NULL),
    ('tej_salaire_certificat_par', 'Certificat TEJ salaires : par MOIS ou par PAIEMENT', 'echeances', 'enum', 'ENUM', 'MOIS,PAIEMENT', FALSE, 'MOIS', NULL, NULL, 'Plateforme TEJ', TRUE, 'AF', FALSE, 97, NULL),
    ('alerte_fin_essai_jours', 'Alerte RH avant la fin de la période d''essai', 'echeances', 'j', 'JOURS', NULL, FALSE, '15', '0', '365', NULL, FALSE, 'AF', FALSE, 98, NULL),
    ('alerte_fin_cdd_jours', 'Alerte RH avant la fin d''un CDD', 'echeances', 'j', 'JOURS', NULL, FALSE, '30', '0', '365', NULL, FALSE, 'AF', FALSE, 99, NULL),
    ('alerte_fin_aide_jours', 'Alerte RH avant la fin d''une aide à l''emploi', 'echeances', 'j', 'JOURS', NULL, FALSE, '60', '0', '365', NULL, FALSE, 'AF', FALSE, 100, NULL),
    ('compte_salaires', 'Salaires bruts', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '640', NULL, NULL, NULL, FALSE, 'AF', FALSE, 101, NULL),
    ('compte_charges_sociales', 'CNSS patronale, perte d''emploi, accident du travail', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '647', NULL, NULL, NULL, FALSE, 'AF', FALSE, 102, NULL),
    ('compte_taxes_salaires', 'TFP et FOPROLOS (charge)', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '661', NULL, NULL, NULL, FALSE, 'AF', FALSE, 103, NULL),
    ('compte_etat_taxes_salaires', 'TFP et FOPROLOS à payer', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '4372', NULL, NULL, NULL, FALSE, 'AF', FALSE, 104, NULL),
    ('compte_personnel', 'Personnel, rémunérations dues', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '425', NULL, NULL, NULL, FALSE, 'AF', FALSE, 105, NULL),
    ('compte_avances_personnel', 'Personnel, avances et acomptes', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '421', NULL, NULL, NULL, TRUE, 'AF', FALSE, 106, NULL),
    ('compte_prets_personnel', 'Prêts au personnel', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '421', NULL, NULL, NULL, TRUE, 'AF', FALSE, 107, NULL),
    ('compte_oppositions', 'Personnel, oppositions', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '427', NULL, NULL, NULL, TRUE, 'AF', FALSE, 108, NULL),
    ('compte_cnss', 'CNSS', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '453', NULL, NULL, NULL, FALSE, 'AF', FALSE, 109, NULL),
    ('compte_irpp_salaires', 'État, IRPP retenu sur salaires', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '4353', NULL, NULL, NULL, TRUE, 'AF', FALSE, 110, NULL),
    ('compte_css_salaires', 'État, CSS retenue sur salaires', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '4353', NULL, NULL, NULL, TRUE, 'AF', FALSE, 111, NULL),
    ('compte_conges_a_payer', 'Dettes provisionnées pour congés payés', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '4282', NULL, NULL, NULL, TRUE, 'AF', FALSE, 112, NULL),
    ('compte_charges_sociales_conges', 'Charges sociales sur congés à payer', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '4286', NULL, NULL, NULL, TRUE, 'AF', FALSE, 113, NULL),
    ('compte_indemnites_rupture', 'Indemnités de licenciement', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '6405', NULL, NULL, NULL, TRUE, 'AF', FALSE, 114, NULL),
    ('compte_frais_mission', 'Frais de mission remboursés (hors salaire)', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '6251', NULL, NULL, NULL, TRUE, 'AF', FALSE, 115, NULL),
    ('compte_provision_13eme', '13e mois à payer', 'comptes', 'compte', 'COMPTE', NULL, TRUE, '4286', NULL, NULL, NULL, TRUE, 'AF', FALSE, 116, NULL),
    ('tva_rate', 'Taux de TVA par défaut', 'fiscalite', '%', 'POURCENT', NULL, TRUE, '19', '0', '100', 'Code de la TVA', FALSE, 'A', FALSE, 117, NULL),
    ('fodec_rate', 'FODEC (% des ventes de produits fabriqués)', 'fiscalite', '%', 'POURCENT', NULL, TRUE, '1', '0', '100', 'Loi FODEC', FALSE, 'A', FALSE, 118, NULL),
    ('timbre_montant', 'Droit de timbre par facture', 'fiscalite', 'TND', 'MONTANT_TND', NULL, TRUE, '1', '0', NULL, 'Code des droits d''enregistrement et de timbre', FALSE, 'A', FALSE, 119, NULL),
    ('retenue_source_taux', 'Retenue à la source faite par nos clients', 'fiscalite', '%', 'POURCENT', NULL, TRUE, '1', '0', '100', 'CIRPP art. 52', FALSE, 'A', FALSE, 120, NULL),
    ('retenue_source_seuil', 'Seuil de la retenue client : facture TTC hors timbre ≥', 'fiscalite', 'TND', 'MONTANT_TND', NULL, TRUE, '1000', '0', NULL, 'CIRPP art. 52', FALSE, 'A', FALSE, 121, NULL),
    ('retenue_fournisseur_taux', 'Retenue à la source sur nos paiements fournisseurs (défaut)', 'fiscalite', '%', 'POURCENT', NULL, TRUE, '1', '0', '100', 'CIRPP art. 52', FALSE, 'A', FALSE, 122, NULL),
    ('retenue_fournisseur_seuil', 'Retenue fournisseur (achats) : seulement si la facture TTC ≥', 'fiscalite', 'TND', 'MONTANT_TND', NULL, TRUE, '1000', '0', NULL, 'CIRPP art. 52', FALSE, 'A', FALSE, 123, NULL),
    ('retenue_honoraires_taux', 'Retenue à la source sur honoraires, commissions, courtages', 'fiscalite', '%', 'POURCENT', NULL, TRUE, '10', '0', '100', 'CIRPP art. 52', FALSE, 'A', FALSE, 124, NULL),
    ('retenue_loyers_taux', 'Retenue à la source sur loyers', 'fiscalite', '%', 'POURCENT', NULL, TRUE, '10', '0', '100', 'CIRPP art. 52', FALSE, 'A', FALSE, 125, NULL),
    ('retenue_non_resident_taux', 'Retenue à la source sur prestations de non-résidents', 'fiscalite', '%', 'POURCENT', NULL, TRUE, '15', '0', '100', 'CIRPP art. 52', FALSE, 'A', FALSE, 126, NULL),
    ('retenue_tva_taux', 'Retenue à la source TVA faite par les organismes publics (% de la TVA)', 'fiscalite', '%', 'POURCENT', NULL, TRUE, '25', '0', '100', 'Code de la TVA', FALSE, 'A', FALSE, 127, NULL),
    ('tcl_taux', 'TCL : taxe sur les établissements (% du CA local TTC)', 'fiscalite', '%', 'POURCENT', NULL, TRUE, '0.2', '0', '100', 'Code de la fiscalité locale', FALSE, 'A', FALSE, 128, NULL),
    ('plafond_especes_fournisseur', 'Paiement fournisseur en espèces : confirmation à partir de', 'fiscalite', 'TND', 'MONTANT_TND', NULL, FALSE, '5000', '0', NULL, NULL, FALSE, 'AF', FALSE, 129, NULL),
    ('seuil_approbation_charge', 'Charges : approbation d''un responsable au-dessus de (TTC)', 'fiscalite', 'TND', 'MONTANT_TND', NULL, FALSE, '500', '0', NULL, NULL, FALSE, 'AF', FALSE, 130, NULL),
    ('delai_paiement_fournisseur_jours', 'Délai de paiement fournisseur par défaut', 'fiscalite', 'j', 'JOURS', NULL, FALSE, '30', '0', '365', NULL, FALSE, 'AF', FALSE, 131, NULL),
    ('tej_code_achats', 'Code d''opération TEJ — retenue sur achats', 'tej', 'texte', 'TEXTE', NULL, TRUE, '', NULL, NULL, NULL, FALSE, 'AF', FALSE, 132, NULL),
    ('tej_code_honoraires', 'Code d''opération TEJ — honoraires', 'tej', 'texte', 'TEXTE', NULL, TRUE, '', NULL, NULL, NULL, FALSE, 'AF', FALSE, 133, NULL),
    ('tej_code_loyers', 'Code d''opération TEJ — loyers', 'tej', 'texte', 'TEXTE', NULL, TRUE, '', NULL, NULL, NULL, FALSE, 'AF', FALSE, 134, NULL),
    ('tej_code_non_resident', 'Code d''opération TEJ — non-résidents', 'tej', 'texte', 'TEXTE', NULL, TRUE, '', NULL, NULL, NULL, FALSE, 'AF', FALSE, 135, NULL),
    ('tej_categorie_declarant', 'Catégorie du déclarant TEJ', 'tej', 'enum', 'ENUM', 'PM,PP', FALSE, 'PM', NULL, NULL, NULL, FALSE, 'AF', FALSE, 136, NULL),
    ('tej_acte_depot', 'TEJ : type de dépôt (ActeDepot)', 'tej', 'texte', 'TEXTE', NULL, FALSE, '0', NULL, NULL, NULL, FALSE, 'AF', FALSE, 137, NULL),
    ('tej_cnpc', 'TEJ : CNPC', 'tej', 'texte', 'TEXTE', NULL, FALSE, '0', NULL, NULL, NULL, FALSE, 'AF', FALSE, 138, NULL),
    ('tej_p_charge', 'TEJ : P_Charge', 'tej', 'texte', 'TEXTE', NULL, FALSE, '0', NULL, NULL, NULL, FALSE, 'AF', FALSE, 139, NULL)
ON CONFLICT (cle) DO UPDATE SET libelle_fr = EXCLUDED.libelle_fr, sous_section = EXCLUDED.sous_section,
    unite = EXCLUDED.unite, type = EXCLUDED.type, valeurs_enum = EXCLUDED.valeurs_enum,
    date_effet_requise = EXCLUDED.date_effet_requise, defaut = EXCLUDED.defaut, min = EXCLUDED.min,
    max = EXCLUDED.max, source_legale = EXCLUDED.source_legale, roles_edition = EXCLUDED.roles_edition,
    systeme = EXCLUDED.systeme, ordre = EXCLUDED.ordre, aide = EXCLUDED.aide;

-- Seed values: never added twice, never overwriting a value already entered.
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'cnss_salarie', DATE '2019-01-01', '9.18', 'Reprise initiale — Régime CNSS non agricole', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'cnss_salarie' AND date_effet = DATE '2019-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'perte_emploi_salarie', DATE '2025-01-01', '0.50', 'Reprise initiale — LF 2025 (art. 17 as reported)', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'perte_emploi_salarie' AND date_effet = DATE '2025-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'cnss_patronal', DATE '2019-01-01', '16.57', 'Reprise initiale — Régime CNSS non agricole', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'cnss_patronal' AND date_effet = DATE '2019-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'perte_emploi_patronal', DATE '2025-01-01', '0.50', 'Reprise initiale — LF 2025', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'perte_emploi_patronal' AND date_effet = DATE '2025-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'accident_travail', DATE '2019-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'taux_accident_travail')), ''), '0.5'), 'Reprise initiale — Notification CNSS (classe de risque)', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'accident_travail' AND date_effet = DATE '2019-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_perte_emploi_deductible', DATE '2025-01-01', 'true', 'Reprise initiale — CIRPP art. 25 (cotisations sociales obligatoires)', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_perte_emploi_deductible' AND date_effet = DATE '2025-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'paie_regime_horaire_defaut', DATE '1900-01-01', '48', 'Reprise initiale — CT art. 79 et s.', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'paie_regime_horaire_defaut' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'heures_mensuelles_48', DATE '2000-01-01', '208', 'Reprise initiale — Pratique (48×52/12) / convention', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'heures_mensuelles_48' AND date_effet = DATE '2000-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'heures_mensuelles_40', DATE '2000-01-01', '173.333', 'Reprise initiale — Pratique (40×52/12) / convention', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'heures_mensuelles_40' AND date_effet = DATE '2000-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'jours_ouvrables_mois', DATE '2000-01-01', '26', 'Reprise initiale — Pratique', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'jours_ouvrables_mois' AND date_effet = DATE '2000-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'paie_methode_journalier', DATE '1900-01-01', 'JOURS_OUVRES_CALENDRIER', 'Reprise initiale — Convention / pratique', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'paie_methode_journalier' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'temps_partiel_max_pct', DATE '1900-01-01', '70', 'Reprise initiale — CT art. 94-2', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'temps_partiel_max_pct' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'paie_jour_paiement', DATE '1900-01-01', '0', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'paie_jour_paiement' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'maladie_jours_payes_employeur', DATE '1900-01-01', '0', 'Reprise initiale — Convention collective', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'maladie_jours_payes_employeur' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'retenue_max_pct_net', DATE '1900-01-01', '100', 'Reprise initiale — CT (quotité saisissable)', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'retenue_max_pct_net' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'retenue_alerte_pct_net', DATE '1900-01-01', '30', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'retenue_alerte_pct_net' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'prime_alerte_mois_consecutifs', DATE '1900-01-01', '3', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'prime_alerte_mois_consecutifs' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'attestation_salaire_nb_mois', DATE '1900-01-01', '3', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'attestation_salaire_nb_mois' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'paie_impression_max_fiches', DATE '1900-01-01', '500', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'paie_impression_max_fiches' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'archivage_paie_annees', DATE '1900-01-01', '10', 'Reprise initiale — CT / Code de commerce', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'archivage_paie_annees' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'cnss_tolerance_ecart', DATE '1900-01-01', '0.010', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'cnss_tolerance_ecart' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'cnss_ds_lignes_par_page', DATE '1900-01-01', '12', 'Reprise initiale — Formulaire CNSS', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'cnss_ds_lignes_par_page' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'virement_format', DATE '1900-01-01', 'GENERIC_CSV', 'Reprise initiale — Banque', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'virement_format' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'virement_mouvement_groupe', DATE '1900-01-01', 'false', 'Reprise initiale — Banque', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'virement_mouvement_groupe' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'certificat_libre_engagement', DATE '1900-01-01', 'true', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'certificat_libre_engagement' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'bareme_irpp', DATE '2025-01-01', '[[5000,0],[10000,15],[20000,25],[30000,30],[40000,33],[50000,36],[70000,38],[null,40]]', 'Reprise initiale — CIRPP art. 44, LF 2025', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'bareme_irpp' AND date_effet = DATE '2025-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_calcul_auto', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'irpp_calcul_auto')), ''), 'true'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_calcul_auto' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_frais_pro_taux', DATE '2017-01-01', '10', 'Reprise initiale — CIRPP art. 25', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_frais_pro_taux' AND date_effet = DATE '2017-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_frais_pro_plafond', DATE '2017-01-01', '2000', 'Reprise initiale — CIRPP art. 25', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_frais_pro_plafond' AND date_effet = DATE '2017-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_deduction_chef_famille', DATE '2017-01-01', '300', 'Reprise initiale — CIRPP art. 40', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_deduction_chef_famille' AND date_effet = DATE '2017-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_deduction_enfant', DATE '2017-01-01', '100', 'Reprise initiale — CIRPP art. 40', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_deduction_enfant' AND date_effet = DATE '2017-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_enfants_max', DATE '2017-01-01', '4', 'Reprise initiale — CIRPP art. 40', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_enfants_max' AND date_effet = DATE '2017-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_deduction_etudiant', DATE '2017-01-01', '1000', 'Reprise initiale — CIRPP art. 40', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_deduction_etudiant' AND date_effet = DATE '2017-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_deduction_handicape', DATE '2017-01-01', '2000', 'Reprise initiale — CIRPP art. 40', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_deduction_handicape' AND date_effet = DATE '2017-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_enfants_speciaux_dans_max', DATE '1900-01-01', 'true', 'Reprise initiale — CIRPP art. 40', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_enfants_speciaux_dans_max' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_parent_taux', DATE '2017-01-01', '5', 'Reprise initiale — CIRPP art. 40', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_parent_taux' AND date_effet = DATE '2017-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_parent_plafond', DATE '2017-01-01', '150', 'Reprise initiale — CIRPP art. 40 (LF 2020 ?)', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_parent_plafond' AND date_effet = DATE '2017-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'irpp_date_situation_famille', DATE '1900-01-01', '01-01', 'Reprise initiale — CIRPP', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'irpp_date_situation_famille' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'css_taux', DATE '2025-01-01', '0.5', 'Reprise initiale — LF 2018, LF 2025, LF 2026 art. 87', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'css_taux' AND date_effet = DATE '2025-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'css_taux', DATE '2027-01-01', '1.0', 'Reprise initiale — LF 2018, LF 2025, LF 2026 art. 87', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'css_taux' AND date_effet = DATE '2027-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'css_seuil_exoneration', DATE '2025-01-01', '5000', 'Reprise initiale — LF 2025 / LF 2026', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'css_seuil_exoneration' AND date_effet = DATE '2025-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'regul_decembre', DATE '1900-01-01', 'true', 'Reprise initiale — Pratique', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'regul_decembre' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'regul_remboursement_autorise', DATE '1900-01-01', 'true', 'Reprise initiale — Pratique', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'regul_remboursement_autorise' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'regul_sortie', DATE '1900-01-01', 'true', 'Reprise initiale — Pratique', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'regul_sortie' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'regul_css', DATE '1900-01-01', 'false', 'Reprise initiale', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'regul_css' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tfp', DATE '2019-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tfp_taux')), ''), '1'), 'Reprise initiale — Loi TFP', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tfp' AND date_effet = DATE '2019-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tfp_exoneree', DATE '1900-01-01', 'false', 'Reprise initiale — Régime d''incitation', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tfp_exoneree' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'foprolos', DATE '2019-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'foprolos_taux')), ''), '1'), 'Reprise initiale — Loi FOPROLOS', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'foprolos' AND date_effet = DATE '2019-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'provision_13eme', DATE '1900-01-01', 'false', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'provision_13eme' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'smig_mensuel_48', DATE '2025-01-01', '528.320', 'Reprise initiale — Décret 67-2026', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'smig_mensuel_48' AND date_effet = DATE '2025-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'smig_mensuel_48', DATE '2026-01-01', '554.736', 'Reprise initiale — Décret 67-2026', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'smig_mensuel_48' AND date_effet = DATE '2026-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'smig_mensuel_48', DATE '2027-01-01', '582.400', 'Reprise initiale — Décret 67-2026', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'smig_mensuel_48' AND date_effet = DATE '2027-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'smig_mensuel_40', DATE '2025-01-01', '448.238', 'Reprise initiale — Décret 67-2026', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'smig_mensuel_40' AND date_effet = DATE '2025-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'smig_mensuel_40', DATE '2026-01-01', '470.251', 'Reprise initiale — Décret 67-2026', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'smig_mensuel_40' AND date_effet = DATE '2026-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'smig_horaire_48', DATE '2026-01-01', '2.667', 'Reprise initiale — Décret 67-2026', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'smig_horaire_48' AND date_effet = DATE '2026-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'smig_horaire_40', DATE '2026-01-01', '2.713', 'Reprise initiale — Décret 67-2026', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'smig_horaire_40' AND date_effet = DATE '2026-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'maj_hs_48', DATE '2000-01-01', '75', 'Reprise initiale — CT art. 90', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'maj_hs_48' AND date_effet = DATE '2000-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'hs_40_tranche1_heures', DATE '2000-01-01', '8', 'Reprise initiale — CT art. 90', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'hs_40_tranche1_heures' AND date_effet = DATE '2000-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'maj_hs_40_tranche1', DATE '2000-01-01', '25', 'Reprise initiale — CT art. 90', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'maj_hs_40_tranche1' AND date_effet = DATE '2000-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'maj_hs_40_tranche2', DATE '2000-01-01', '50', 'Reprise initiale — CT art. 90', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'maj_hs_40_tranche2' AND date_effet = DATE '2000-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'maj_hs_temps_partiel', DATE '2000-01-01', '50', 'Reprise initiale — CT art. 94-6', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'maj_hs_temps_partiel' AND date_effet = DATE '2000-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'maj_jour_ferie_travaille', DATE '2000-01-01', '100', 'Reprise initiale — CT art. 112 / convention', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'maj_jour_ferie_travaille' AND date_effet = DATE '2000-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'maj_repos_hebdo', DATE '1900-01-01', '100', 'Reprise initiale — Convention', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'maj_repos_hebdo' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'hs_max_hebdo_total', DATE '2000-01-01', '60', 'Reprise initiale — CT art. 93', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'hs_max_hebdo_total' AND date_effet = DATE '2000-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'conge_jours_par_mois', DATE '1900-01-01', '1', 'Reprise initiale — CT art. 113', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'conge_jours_par_mois' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'conge_jours_par_mois_moins18', DATE '1900-01-01', '2', 'Reprise initiale — CT art. 113', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'conge_jours_par_mois_moins18' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'conge_jours_par_mois_18_20', DATE '1900-01-01', '1.5', 'Reprise initiale — CT art. 113', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'conge_jours_par_mois_18_20' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'conge_anciennete_tranche_ans', DATE '1900-01-01', '5', 'Reprise initiale — CT art. 113', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'conge_anciennete_tranche_ans' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'conge_anciennete_jours_par_tranche', DATE '1900-01-01', '1', 'Reprise initiale — CT art. 113', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'conge_anciennete_jours_par_tranche' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'conge_max_jours', DATE '1900-01-01', '18', 'Reprise initiale — CT art. 113', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'conge_max_jours' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'conge_periode_reference_debut', DATE '1900-01-01', '01-01', 'Reprise initiale — CT / convention', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'conge_periode_reference_debut' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'conge_methode_indemnite', DATE '1900-01-01', 'MAINTIEN', 'Reprise initiale — CT art. 117', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'conge_methode_indemnite' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'conge_prorata_absence', DATE '1900-01-01', 'MOIS_COMPLET_SI_24J', 'Reprise initiale — CT art. 118', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'conge_prorata_absence' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'conge_jours_assimiles', DATE '1900-01-01', '["CP","AT","MATERNITE","FERIE"]', 'Reprise initiale — CT art. 118', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'conge_jours_assimiles' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'conge_solde_negatif_autorise', DATE '1900-01-01', 'false', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'conge_solde_negatif_autorise' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'indemnite_licenciement_jours_par_mois', DATE '1900-01-01', '1', 'Reprise initiale — CT art. 22', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'indemnite_licenciement_jours_par_mois' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'indemnite_licenciement_plafond_mois', DATE '1900-01-01', '3', 'Reprise initiale — CT art. 22', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'indemnite_licenciement_plafond_mois' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'teledeclaration_adherent', DATE '1900-01-01', 'true', 'Reprise initiale — DGI', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'teledeclaration_adherent' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'declaration_mensuelle_jour', DATE '1900-01-01', '20', 'Reprise initiale — DGI calendrier fiscal', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'declaration_mensuelle_jour' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'cnss_echeance_jour', DATE '1900-01-01', '15', 'Reprise initiale — Régime CNSS', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'cnss_echeance_jour' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'declaration_employeur_date', DATE '1900-01-01', '30-04', 'Reprise initiale — DGI calendrier 2026', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'declaration_employeur_date' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'is_declaration_date', DATE '1900-01-01', '25-03', 'Reprise initiale — CIRPP', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'is_declaration_date' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'is_acomptes_dates', DATE '1900-01-01', '["28-06","28-09","28-12"]', 'Reprise initiale — CIRPP', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'is_acomptes_dates' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tej_salaire_certificat_par', DATE '1900-01-01', 'MOIS', 'Reprise initiale — Plateforme TEJ', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tej_salaire_certificat_par' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'alerte_fin_essai_jours', DATE '1900-01-01', '15', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'alerte_fin_essai_jours' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'alerte_fin_cdd_jours', DATE '1900-01-01', '30', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'alerte_fin_cdd_jours' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'alerte_fin_aide_jours', DATE '1900-01-01', '60', 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'alerte_fin_aide_jours' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_salaires', DATE '1900-01-01', COALESCE((SELECT numero FROM compta_parametres WHERE role = 'salaires' LIMIT 1), '640'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_salaires' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_charges_sociales', DATE '1900-01-01', COALESCE((SELECT numero FROM compta_parametres WHERE role = 'charges_sociales' LIMIT 1), '647'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_charges_sociales' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_taxes_salaires', DATE '1900-01-01', COALESCE((SELECT numero FROM compta_parametres WHERE role = 'taxes_salaires' LIMIT 1), '661'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_taxes_salaires' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_etat_taxes_salaires', DATE '1900-01-01', COALESCE((SELECT numero FROM compta_parametres WHERE role = 'etat_taxes_salaires' LIMIT 1), '4372'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_etat_taxes_salaires' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_personnel', DATE '1900-01-01', COALESCE((SELECT numero FROM compta_parametres WHERE role = 'personnel' LIMIT 1), '425'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_personnel' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_avances_personnel', DATE '1900-01-01', '421', 'Reprise initiale', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_avances_personnel' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_prets_personnel', DATE '1900-01-01', '421', 'Reprise initiale', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_prets_personnel' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_oppositions', DATE '1900-01-01', '427', 'Reprise initiale', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_oppositions' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_cnss', DATE '1900-01-01', COALESCE((SELECT numero FROM compta_parametres WHERE role = 'cnss' LIMIT 1), '453'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_cnss' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_irpp_salaires', DATE '1900-01-01', COALESCE((SELECT numero FROM compta_parametres WHERE role = 'rs_operees' LIMIT 1), '4353'), 'Reprise initiale', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_irpp_salaires' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_css_salaires', DATE '1900-01-01', COALESCE((SELECT numero FROM compta_parametres WHERE role = 'rs_operees' LIMIT 1), '4353'), 'Reprise initiale', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_css_salaires' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_conges_a_payer', DATE '1900-01-01', '4282', 'Reprise initiale', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_conges_a_payer' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_charges_sociales_conges', DATE '1900-01-01', '4286', 'Reprise initiale', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_charges_sociales_conges' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_indemnites_rupture', DATE '1900-01-01', '6405', 'Reprise initiale', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_indemnites_rupture' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_frais_mission', DATE '1900-01-01', '6251', 'Reprise initiale', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_frais_mission' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'compte_provision_13eme', DATE '1900-01-01', '4286', 'Reprise initiale', TRUE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'compte_provision_13eme' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tva_rate', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tva_rate')), ''), '19'), 'Reprise initiale — Code de la TVA', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tva_rate' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'fodec_rate', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'fodec_rate')), ''), '1'), 'Reprise initiale — Loi FODEC', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'fodec_rate' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'timbre_montant', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'timbre_montant')), ''), '1'), 'Reprise initiale — Code des droits d''enregistrement et de timbre', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'timbre_montant' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'retenue_source_taux', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'retenue_source_taux')), ''), '1'), 'Reprise initiale — CIRPP art. 52', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'retenue_source_taux' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'retenue_source_seuil', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'retenue_source_seuil')), ''), '1000'), 'Reprise initiale — CIRPP art. 52', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'retenue_source_seuil' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'retenue_fournisseur_taux', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'retenue_fournisseur_taux')), ''), '1'), 'Reprise initiale — CIRPP art. 52', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'retenue_fournisseur_taux' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'retenue_fournisseur_seuil', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'retenue_fournisseur_seuil')), ''), '1000'), 'Reprise initiale — CIRPP art. 52', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'retenue_fournisseur_seuil' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'retenue_honoraires_taux', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'retenue_honoraires_taux')), ''), '10'), 'Reprise initiale — CIRPP art. 52', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'retenue_honoraires_taux' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'retenue_loyers_taux', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'retenue_loyers_taux')), ''), '10'), 'Reprise initiale — CIRPP art. 52', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'retenue_loyers_taux' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'retenue_non_resident_taux', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'retenue_non_resident_taux')), ''), '15'), 'Reprise initiale — CIRPP art. 52', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'retenue_non_resident_taux' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'retenue_tva_taux', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'retenue_tva_taux')), ''), '25'), 'Reprise initiale — Code de la TVA', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'retenue_tva_taux' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tcl_taux', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tcl_taux')), ''), '0.2'), 'Reprise initiale — Code de la fiscalité locale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tcl_taux' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'plafond_especes_fournisseur', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'plafond_especes_fournisseur')), ''), '5000'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'plafond_especes_fournisseur' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'seuil_approbation_charge', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'seuil_approbation_charge')), ''), '500'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'seuil_approbation_charge' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'delai_paiement_fournisseur_jours', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'delai_paiement_fournisseur_jours')), ''), '30'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'delai_paiement_fournisseur_jours' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tej_code_achats', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tej_code_achats')), ''), ''), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tej_code_achats' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tej_code_honoraires', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tej_code_honoraires')), ''), ''), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tej_code_honoraires' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tej_code_loyers', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tej_code_loyers')), ''), ''), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tej_code_loyers' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tej_code_non_resident', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tej_code_non_resident')), ''), ''), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tej_code_non_resident' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tej_categorie_declarant', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tej_categorie_declarant')), ''), 'PM'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tej_categorie_declarant' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tej_acte_depot', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tej_acte_depot')), ''), '0'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tej_acte_depot' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tej_cnpc', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tej_cnpc')), ''), '0'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tej_cnpc' AND date_effet = DATE '1900-01-01' AND NOT annule);
INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)
SELECT 'tej_p_charge', DATE '1900-01-01', COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tej_p_charge')), ''), '0'), 'Reprise initiale', FALSE
WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = 'tej_p_charge' AND date_effet = DATE '1900-01-01' AND NOT annule);
-- END GENERATED CATALOGUE

-- 2. A slip keeps every rate and base it was computed with (P0.2, P0.4, D3).
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS perte_emploi_salarie NUMERIC(15,3) NOT NULL DEFAULT 0;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS perte_emploi_patronal NUMERIC(15,3) NOT NULL DEFAULT 0;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS taux_cnss_salarie NUMERIC(9,4);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS taux_perte_emploi_salarie NUMERIC(9,4);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS taux_cnss_patronal NUMERIC(9,4);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS taux_perte_emploi_patronal NUMERIC(9,4);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS taux_accident_travail NUMERIC(9,4);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS taux_tfp NUMERIC(9,4);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS taux_foprolos NUMERIC(9,4);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS taux_css NUMERIC(9,4);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS regime_horaire VARCHAR(10);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS heures_mensuelles NUMERIC(9,3);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS date_reference_fiscale DATE;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS date_paiement_prevue DATE;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS base_cnss NUMERIC(15,3);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS base_tfp NUMERIC(15,3);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS salaire_imposable NUMERIC(15,3);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS revenu_annuel_imposable NUMERIC(15,3);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS taux_horaire NUMERIC(15,6);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS hs_heures NUMERIC(10,3) NOT NULL DEFAULT 0;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS hs_majoration NUMERIC(6,2);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS parametres JSONB;              -- every parameter used, as computed
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS type_fiche VARCHAR(10) NOT NULL DEFAULT 'MENSUEL';  -- MENSUEL | REGUL | SOLDE (phases 4-5)
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS fiche_corrigee_id INTEGER;     -- REGUL: the slip it corrects (phase 5)

-- Slips computed before this migration: their rates were the settings of the time (the settings
-- had never been dated), with no job-loss insurance. Recorded so a reprint never shows a later rate.
DO $mig$
DECLARE
    v_cs TEXT := COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'taux_cnss_salarie')), ''), '9.18');
    v_cp TEXT := COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'taux_cnss_patronal')), ''), '16.57');
    v_at TEXT := COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'taux_accident_travail')), ''), '0.5');
    v_tf TEXT := COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'tfp_taux')), ''), '1');
    v_fo TEXT := COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'foprolos_taux')), ''), '1');
    v_cs2 TEXT := COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = 'css_taux')), ''), '0.5');
BEGIN
    UPDATE salaires SET taux_cnss_salarie = v_cs::numeric, taux_perte_emploi_salarie = 0,
                        taux_cnss_patronal = v_cp::numeric, taux_perte_emploi_patronal = 0,
                        taux_accident_travail = v_at::numeric, taux_tfp = v_tf::numeric, taux_foprolos = v_fo::numeric,
                        taux_css = v_cs2::numeric,
                        base_cnss = COALESCE(base_cnss, brut), base_tfp = COALESCE(base_tfp, brut),
                        salaire_imposable = COALESCE(salaire_imposable, brut - cnss_salarie)
     WHERE taux_cnss_salarie IS NULL;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (legacy slip rates): %', SQLERRM;
END $mig$;

-- 3. Working-time regime and part-time rate of an employee (SMIG check by regime, P0.7; P1.1).
ALTER TABLE employes ADD COLUMN IF NOT EXISTS regime_horaire VARCHAR(10);       -- '48' | '40' | 'PARTIEL' (NULL = company default)
ALTER TABLE employes ADD COLUMN IF NOT EXISTS taux_temps_partiel NUMERIC(5,2) NOT NULL DEFAULT 100;

-- 4. CNSS quarterly declaration (P4.1). Only the header is used now: a filed quarter locks its slips (P0.6).
CREATE TABLE IF NOT EXISTS declarations_cnss (
    id          SERIAL PRIMARY KEY,
    annee       INTEGER NOT NULL,
    trimestre   INTEGER NOT NULL CHECK (trimestre BETWEEN 1 AND 4),
    statut      VARCHAR(12) NOT NULL DEFAULT 'BROUILLON',     -- BROUILLON | DEPOSEE
    date_depot  DATE,
    reference   VARCHAR(80),
    totaux      JSONB NOT NULL DEFAULT '{}',
    fichier_sha256 VARCHAR(64),
    created_by  INTEGER,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (annee, trimestre)
);
