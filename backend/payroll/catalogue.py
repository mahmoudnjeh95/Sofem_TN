"""Catalogue des paramètres financiers (spec P0.8, Appendix C).

Each entry describes one parameter: label, sub-section, unit, type, default, whether it is dated,
legal source, "À CONFIRMER" flag, who may edit it (A = ADMIN only, AF = ADMIN + FINANCE), and its
seed rows. The migration 0034 seed (``parametres_financiers_catalogue`` and ``parametres_financiers``)
is generated from this module by ``scripts/gen_param_catalogue.py``; ``tests/test_payroll_params.py``
checks they agree. A later change of the catalogue is a new migration.

Seed values: a plain string, or ("SETTING", key, fallback) = the company's current setting, or
("COMPTA", role, fallback) = the current account of that role in compta_parametres.
Undated parameters and "since always" values are stored with date_effet 1900-01-01.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

ORIGINE = "1900-01-01"

# Decided (open question 23): ADMIN + FINANCE edit every parameter; the A/AF column of the spec is
# kept as information only. Change this mapping to restrict "A" parameters to ADMIN again.
EDIT_ROLES = {"A": ("ADMIN", "FINANCE"), "AF": ("ADMIN", "FINANCE")}
READ_ROLES = ("ADMIN", "MANAGER", "FINANCE")

SOUS_SECTIONS = {
    "paie_cnss": "Paie & CNSS",
    "irpp_css": "IRPP & CSS",
    "taxes_employeur": "Taxes employeur",
    "smig_smag": "SMIG-SMAG",
    "heures_sup": "Heures sup & majorations",
    "conges": "Congés",
    "rubriques": "Rubriques & exonérations",
    "echeances": "Échéances déclaratives",
    "comptes": "Comptes comptables",
    "fiscalite": "Fiscalité ventes / achats",
    "tej": "TEJ",
    "systeme": "Constantes de calcul (non modifiables)",
}

NUMERIC = {"POURCENT", "MONTANT_TND", "NOMBRE", "HEURES", "JOURS", "MOIS", "JOUR_DU_MOIS"}


@dataclass
class P:
    cle: str
    libelle: str
    ss: str
    unite: str
    type: str
    defaut: object = ""
    dated: bool = True
    source: str = ""
    ac: bool = False
    edit: str = "A"
    enum: Optional[tuple] = None
    min: Optional[str] = None
    max: Optional[str] = None
    seeds: Optional[list] = None          # [(date, value, a_confirmer)]; None = one row at ORIGINE with defaut
    aide: str = ""
    systeme: bool = False
    ordre: int = 0
    alias: tuple = field(default_factory=tuple)   # legacy settings keys that display this value


def _pct(cle, lib, ss, defaut, source="", ac=False, edit="A", min="0", max="100", **kw):
    return P(cle, lib, ss, "%", "POURCENT", defaut, source=source, ac=ac, edit=edit, min=min, max=max, **kw)


CATALOGUE: list[P] = [
    # ── C.1 Paie & CNSS ───────────────────────────────────────────────
    _pct("cnss_salarie", "Cotisation CNSS salarié", "paie_cnss", "9.18", "Régime CNSS non agricole",
         seeds=[("2019-01-01", "9.18", False)], alias=("taux_cnss_salarie",)),
    _pct("perte_emploi_salarie", "Assurance perte d'emploi — part salariale", "paie_cnss", "0.50", "LF 2025 (art. 17 as reported)", ac=True,
         seeds=[("2025-01-01", "0.50", True)]),
    _pct("cnss_patronal", "Cotisation CNSS patronale", "paie_cnss", "16.57", "Régime CNSS non agricole",
         seeds=[("2019-01-01", "16.57", False)], alias=("taux_cnss_patronal",)),
    _pct("perte_emploi_patronal", "Assurance perte d'emploi — part patronale", "paie_cnss", "0.50", "LF 2025", ac=True,
         seeds=[("2025-01-01", "0.50", True)]),
    _pct("accident_travail", "Accident du travail (taux notifié par la CNSS)", "paie_cnss", "0.50", "Notification CNSS (classe de risque)",
         ac=True, seeds=[("2019-01-01", ("SETTING", "taux_accident_travail", "0.5"), True)], alias=("taux_accident_travail",)),
    P("cnss_plafond_mensuel", "Plafond mensuel de l'assiette CNSS (vide = pas de plafond)", "paie_cnss", "TND", "MONTANT_TND", "",
      source="Régime CNSS", ac=True, min="0"),
    P("irpp_perte_emploi_deductible", "La cotisation perte d'emploi salariale est déductible du revenu imposable", "paie_cnss", "bool",
      "BOOLEEN", "true", source="CIRPP art. 25 (cotisations sociales obligatoires)", ac=True, seeds=[("2025-01-01", "true", True)]),
    # dated (review R0.7): it changes the hourly divisor and the SMIG used; read on the last day of the period
    P("paie_regime_horaire_defaut", "Régime horaire par défaut", "paie_cnss", "enum", "ENUM", "48", source="CT art. 79 et s.",
      ac=True, edit="AF", enum=("48", "40", "PARTIEL")),
    P("heures_mensuelles_48", "Heures mensuelles — régime 48 h", "paie_cnss", "h", "HEURES", "208", source="Pratique (48×52/12) / convention",
      ac=True, edit="AF", min="1", max="400", seeds=[("2000-01-01", "208", True)]),
    P("heures_mensuelles_40", "Heures mensuelles — régime 40 h", "paie_cnss", "h", "HEURES", "173.333", source="Pratique (40×52/12) / convention",
      ac=True, edit="AF", min="1", max="400", seeds=[("2000-01-01", "173.333", True)]),
    P("jours_ouvrables_mois", "Jours ouvrables par mois — régime 48 h (méthode JOURS_26)", "paie_cnss", "j", "JOURS", "26",
      source="Pratique", edit="AF", min="1", max="31", seeds=[("2000-01-01", "26", False)]),
    # review RF.5: a 40 h employee works Monday to Friday (5 × 52 / 12 days a month); "Jours travaillés" of the payslip
    P("jours_ouvrables_mois_40", "Jours ouvrables par mois — régime 40 h (lundi au vendredi)", "paie_cnss", "j", "JOURS", "21.67",
      source="Pratique (5×52/12) / convention", ac=True, edit="AF", min="1", max="31", seeds=[("2000-01-01", "21.67", True)]),
    P("paie_methode_journalier", "Méthode du taux journalier / prorata", "paie_cnss", "enum", "ENUM", "JOURS_OUVRES_CALENDRIER",
      source="Convention / pratique", ac=True, edit="AF", enum=("JOURS_OUVRES_CALENDRIER", "JOURS_26", "JOURS_30")),
    _pct("temps_partiel_max_pct", "Durée maximale du temps partiel (% de la durée normale)", "paie_cnss", "70", "CT art. 94-2", ac=True),
    P("paie_jour_paiement", "Jour de paiement prévu (0 = dernier jour du mois ; N = jour N du mois suivant)", "paie_cnss", "n°",
      "JOUR_DU_MOIS", "0", dated=False, edit="AF", min="0", max="31"),
    P("maladie_jours_payes_employeur", "Jours de maladie maintenus par l'employeur", "paie_cnss", "j", "JOURS", "0",
      source="Convention collective", ac=True, edit="AF", min="0", max="365"),
    P("maternite_jours", "Durée du congé de maternité", "paie_cnss", "j", "JOURS", "", source="CT / loi CNSS", ac=True, min="0", max="365"),
    _pct("retenue_max_pct_net", "Retenues (avances, prêts, oppositions) — maximum en % du net", "paie_cnss", "100",
         "CT (quotité saisissable)", ac=True),
    _pct("retenue_alerte_pct_net", "Retenues — seuil d'alerte en % du net", "paie_cnss", "30", edit="AF", dated=False),
    P("prime_alerte_mois_consecutifs", "Alerte « prime exceptionnelle qui semble régulière » après", "paie_cnss", "mois", "MOIS", "3",
      dated=False, edit="AF", min="1", max="12"),
    P("attestation_salaire_nb_mois", "Attestation de salaire : nombre de mois moyennés", "paie_cnss", "mois", "MOIS", "3", dated=False,
      edit="AF", min="1", max="24"),
    P("paie_impression_max_fiches", "Impression groupée : nombre maximal de fiches", "paie_cnss", "n", "NOMBRE", "500", dated=False,
      min="1", max="5000"),
    P("archivage_paie_annees", "Durée de conservation des documents de paie", "paie_cnss", "ans", "NOMBRE", "10", dated=False,
      source="CT / Code de commerce", ac=True, min="1", max="100"),
    P("cnss_tolerance_ecart", "Tolérance d'écart d'arrondi CNSS (fiches vs DS)", "paie_cnss", "TND", "MONTANT_TND", "0.010", dated=False,
      edit="AF", min="0", max="10"),
    P("cnss_ds_lignes_par_page", "Lignes par page de l'état DS", "paie_cnss", "n", "NOMBRE", "12", dated=False, source="Formulaire CNSS",
      ac=True, edit="AF", min="1", max="100"),
    P("employeur_cnss_numero", "N° d'affiliation CNSS employeur (+ clé, ex. 12345678-12)", "paie_cnss", "texte", "TEXTE", "", dated=False,
      source="CNSS", aide="Obligatoire pour imprimer une fiche de paie validée"),
    P("employeur_cnss_code_exploitation", "Code d'exploitation CNSS", "paie_cnss", "texte", "TEXTE", "", dated=False, source="CNSS", ac=True),
    P("employeur_activite", "Activité de l'employeur", "paie_cnss", "texte", "TEXTE", "", dated=False),
    P("employeur_code_activite", "Code d'activité de l'employeur", "paie_cnss", "texte", "TEXTE", "", dated=False),
    P("paie_convention_collective", "Convention collective applicable", "paie_cnss", "texte", "TEXTE", "", source="Convention sectorielle",
      ac=True),
    P("paie_compte_virement_id", "Compte bancaire de virement des salaires (trésorerie)", "paie_cnss", "compte trésorerie", "TEXTE", "",
      dated=False, edit="AF", aide="Identifiant d'un compte de trésorerie de type banque, actif (Finance › Comptes)"),
    P("paie_signataire_nom", "Signataire des attestations — nom", "paie_cnss", "texte", "TEXTE", "", dated=False),
    P("paie_signataire_qualite", "Signataire des attestations — qualité", "paie_cnss", "texte", "TEXTE", "", dated=False),
    # Q-DEV-14: "Je soussigné" (M.) / "Je soussignée" (Mme); empty keeps "Je soussigné(e)"
    P("paie_signataire_civilite", "Signataire des attestations — civilité (M. ou Mme ; vide = « soussigné(e) »)", "paie_cnss", "texte",
      "TEXTE", "", dated=False, edit="AF"),
    P("paie_signataires_virement", "Signataires des ordres de virement (1 ou 2 noms séparés par ;)", "paie_cnss", "texte", "TEXTE", "",
      dated=False),
    P("virement_format", "Format du fichier de virement", "paie_cnss", "enum", "ENUM", "GENERIC_CSV", dated=False, source="Banque", ac=True,
      edit="AF", enum=("GENERIC_CSV",)),
    P("virement_mouvement_groupe", "Ordre de virement exécuté : un seul mouvement bancaire", "paie_cnss", "bool", "BOOLEEN", "false",
      dated=False, source="Banque", ac=True, edit="AF"),
    P("fiche_mention_bas", "Mention libre en bas de la fiche de paie", "paie_cnss", "texte", "TEXTE", "", dated=False, edit="AF"),
    # additions needed by phase 1 (not in Appendix C, see DEV_NOTES)
    P("paie_lieu_edition", "Lieu d'édition des documents de paie (vide = ville de la société)", "paie_cnss", "texte", "TEXTE", "",
      dated=False, edit="AF"),
    P("certificat_libre_engagement", "Certificat de travail : mention « libre de tout engagement »", "paie_cnss", "bool", "BOOLEEN", "true",
      dated=False, edit="AF"),
    # ── C.2 IRPP & CSS ────────────────────────────────────────────────
    P("bareme_irpp", "Barème annuel de l'IRPP (tranches, taux)", "irpp_css", "JSON", "BAREME_JSON",
      "[[5000,0],[10000,15],[20000,25],[30000,30],[40000,33],[50000,36],[70000,38],[null,40]]", source="CIRPP art. 44, LF 2025",
      seeds=[("2025-01-01", "[[5000,0],[10000,15],[20000,25],[30000,30],[40000,33],[50000,36],[70000,38],[null,40]]", False)]),
    P("irpp_calcul_auto", "Calcul automatique de l'IRPP et de la CSS", "irpp_css", "bool", "BOOLEEN",
      ("SETTING", "irpp_calcul_auto", "true"), dated=False, edit="AF"),
    _pct("irpp_frais_pro_taux", "Abattement frais professionnels", "irpp_css", "10", "CIRPP art. 25",
         seeds=[("2017-01-01", "10", False)], alias=("irpp_frais_pro_taux",)),
    P("irpp_frais_pro_plafond", "Plafond annuel des frais professionnels", "irpp_css", "TND/an", "MONTANT_TND", "2000", source="CIRPP art. 25",
      min="0", seeds=[("2017-01-01", "2000", False)], alias=("irpp_frais_pro_plafond",)),
    P("irpp_deduction_chef_famille", "Déduction chef de famille", "irpp_css", "TND/an", "MONTANT_TND", "300", source="CIRPP art. 40", min="0",
      seeds=[("2017-01-01", "300", False)], alias=("irpp_deduction_chef_famille",)),
    P("irpp_deduction_enfant", "Déduction par enfant à charge", "irpp_css", "TND/an", "MONTANT_TND", "100", source="CIRPP art. 40", min="0",
      seeds=[("2017-01-01", "100", False)], alias=("irpp_deduction_enfant",)),
    P("irpp_enfants_max", "Nombre maximal d'enfants ouvrant droit à déduction", "irpp_css", "n", "NOMBRE", "4", source="CIRPP art. 40",
      min="0", max="20", seeds=[("2017-01-01", "4", False)]),
    P("irpp_deduction_etudiant", "Déduction enfant étudiant non boursier", "irpp_css", "TND/an", "MONTANT_TND", "1000", source="CIRPP art. 40",
      ac=True, min="0", seeds=[("2017-01-01", "1000", True)]),
    P("irpp_deduction_handicape", "Déduction enfant handicapé", "irpp_css", "TND/an", "MONTANT_TND", "2000", source="CIRPP art. 40", ac=True,
      min="0", seeds=[("2017-01-01", "2000", True)]),
    P("irpp_enfants_speciaux_dans_max", "Les enfants étudiants / handicapés comptent dans le maximum", "irpp_css", "bool", "BOOLEEN", "true",
      source="CIRPP art. 40", ac=True),
    _pct("irpp_parent_taux", "Déduction parents à charge (% du revenu net)", "irpp_css", "5", "CIRPP art. 40", ac=True,
         seeds=[("2017-01-01", "5", True)]),
    P("irpp_parent_plafond", "Plafond de la déduction par parent à charge", "irpp_css", "TND/an", "MONTANT_TND", "150",
      source="CIRPP art. 40 (LF 2020 ?)", ac=True, min="0", seeds=[("2017-01-01", "150", True)]),
    P("irpp_date_situation_famille", "Date d'appréciation de la situation de famille", "irpp_css", "JJ-MM", "DATE_JJ_MM", "01-01",
      dated=False, source="CIRPP", ac=True),
    _pct("css_taux", "Contribution sociale de solidarité — salariés (% du revenu imposable)", "irpp_css", "0.5",
         "LF 2018, LF 2025, LF 2026 art. 87", ac=True, seeds=[("2025-01-01", "0.5", False), ("2027-01-01", "1.0", True)],
         alias=("css_taux",)),
    P("css_seuil_exoneration", "Exonération CSS si revenu annuel imposable ≤", "irpp_css", "TND/an", "MONTANT_TND", "5000",
      source="LF 2025 / LF 2026", min="0", seeds=[("2025-01-01", "5000", False)]),
    P("regul_decembre", "Régularisation annuelle de l'IRPP en décembre", "irpp_css", "bool", "BOOLEEN", "true", dated=False,
      source="Pratique", ac=True),
    P("regul_remboursement_autorise", "La régularisation peut rembourser l'IRPP retenu en trop", "irpp_css", "bool", "BOOLEEN", "true",
      dated=False, source="Pratique", ac=True),
    P("regul_sortie", "Régularisation de l'IRPP au départ du salarié", "irpp_css", "bool", "BOOLEEN", "true", dated=False,
      source="Pratique", ac=True),
    P("regul_css", "Régulariser aussi la CSS (un seul taux annuel)", "irpp_css", "bool", "BOOLEEN", "false", dated=False, ac=True),
    # ── C.3 Taxes employeur ───────────────────────────────────────────
    _pct("tfp", "Taxe de formation professionnelle (1 % industries manufacturières, 2 % autres)", "taxes_employeur", "1", "Loi TFP",
         seeds=[("2019-01-01", ("SETTING", "tfp_taux", "1"), False)], alias=("tfp_taux",)),
    P("tfp_exoneree", "Entreprise exonérée de TFP", "taxes_employeur", "bool", "BOOLEEN", "false", source="Régime d'incitation", ac=True),
    _pct("foprolos", "FOPROLOS (à la charge de l'employeur)", "taxes_employeur", "1", "Loi FOPROLOS",
         seeds=[("2019-01-01", ("SETTING", "foprolos_taux", "1"), False)], alias=("foprolos_taux",)),
    P("provision_13eme", "Provisionner le 13e mois chaque mois", "taxes_employeur", "bool", "BOOLEEN", "false", dated=False, edit="AF"),
    # ── C.4 SMIG-SMAG ─────────────────────────────────────────────────
    P("smig_mensuel_48", "SMIG mensuel — régime 48 h", "smig_smag", "TND", "MONTANT_TND", "554.736", source="Décret 67-2026", min="0",
      seeds=[("2025-01-01", "528.320", False), ("2026-01-01", "554.736", False), ("2027-01-01", "582.400", True)]),
    P("smig_mensuel_40", "SMIG mensuel — régime 40 h", "smig_smag", "TND", "MONTANT_TND", "470.251", source="Décret 67-2026", min="0",
      seeds=[("2025-01-01", "448.238", False), ("2026-01-01", "470.251", False)]),
    P("smig_horaire_48", "SMIG horaire — régime 48 h", "smig_smag", "TND/h", "MONTANT_TND", "2.667", source="Décret 67-2026", ac=True,
      min="0", seeds=[("2026-01-01", "2.667", True), ("2027-01-01", "2.800", True)]),
    P("smig_horaire_40", "SMIG horaire — régime 40 h", "smig_smag", "TND/h", "MONTANT_TND", "2.713", source="Décret 67-2026", ac=True,
      min="0", seeds=[("2026-01-01", "2.713", True)]),
    P("smag_journalier", "SMAG journalier (salariés agricoles — non utilisé chez SOFEM)", "smig_smag", "TND/j", "MONTANT_TND", "",
      source="Décret SMAG", ac=True, min="0"),
    # ── C.5 Heures sup & majorations ─────────────────────────────────
    _pct("maj_hs_48", "Majoration HS au-delà de 48 h (régime 48 h)", "heures_sup", "75", "CT art. 90", max="300",
         seeds=[("2000-01-01", "75", False)]),
    P("hs_40_tranche1_heures", "Régime 40 h : heures de la 1re tranche", "heures_sup", "h/sem.", "HEURES", "8", source="CT art. 90", ac=True,
      min="0", max="40", seeds=[("2000-01-01", "8", True)]),
    _pct("maj_hs_40_tranche1", "Régime 40 h : majoration 1re tranche", "heures_sup", "25", "CT art. 90", ac=True, max="300",
         seeds=[("2000-01-01", "25", True)]),
    _pct("maj_hs_40_tranche2", "Régime 40 h : majoration au-delà", "heures_sup", "50", "CT art. 90", ac=True, max="300",
         seeds=[("2000-01-01", "50", True)]),
    _pct("maj_hs_temps_partiel", "Majoration des heures au-delà de l'horaire contractuel (temps partiel)", "heures_sup", "50",
         "CT art. 94-6", ac=True, max="300", seeds=[("2000-01-01", "50", True)]),
    _pct("maj_jour_ferie_travaille", "Majoration jour férié chômé payé travaillé", "heures_sup", "100", "CT art. 112 / convention", ac=True,
         max="300", seeds=[("2000-01-01", "100", True)]),
    _pct("maj_repos_hebdo", "Majoration jour de repos hebdomadaire travaillé", "heures_sup", "100", "Convention", ac=True, max="300"),
    P("hs_max_hebdo_total", "Durée hebdomadaire maximale (HS comprises)", "heures_sup", "h", "HEURES", "60", source="CT art. 93", min="1",
      max="100", seeds=[("2000-01-01", "60", False)]),
    # ── C.6 Congés ────────────────────────────────────────────────────
    P("conge_jours_par_mois", "Congé acquis par mois de travail effectif", "conges", "j", "JOURS", "1", source="CT art. 113", min="0", max="5"),
    P("conge_jours_par_mois_moins18", "Idem, salariés de moins de 18 ans", "conges", "j", "JOURS", "2", source="CT art. 113", ac=True,
      min="0", max="5"),
    P("conge_jours_par_mois_18_20", "Idem, salariés de 18 à 20 ans", "conges", "j", "JOURS", "1.5", source="CT art. 113", ac=True,
      min="0", max="5"),
    P("conge_anciennete_tranche_ans", "Ancienneté donnant un jour supplémentaire (par tranche de)", "conges", "ans", "NOMBRE", "5",
      source="CT art. 113", min="1", max="50"),
    P("conge_anciennete_jours_par_tranche", "Jours supplémentaires par tranche", "conges", "j", "JOURS", "1", source="CT art. 113",
      min="0", max="10"),
    P("conge_max_jours", "Plafond annuel du congé", "conges", "j", "JOURS", "18", source="CT art. 113", min="0", max="60"),
    P("conge_periode_reference_debut", "Début de la période de référence", "conges", "JJ-MM", "DATE_JJ_MM", "01-01", dated=False,
      source="CT / convention", ac=True),
    P("conge_methode_indemnite", "Méthode de l'indemnité de congé", "conges", "enum", "ENUM", "MAINTIEN", source="CT art. 117", ac=True,
      enum=("MAINTIEN", "DIXIEME", "MAX")),
    P("conge_prorata_absence", "Règle d'acquisition en cas d'absence", "conges", "enum", "ENUM", "MOIS_COMPLET_SI_24J", source="CT art. 118",
      ac=True, enum=("MOIS_COMPLET_SI_24J", "PRORATA_JOURS")),
    P("conge_jours_assimiles", "Absences assimilées à du travail effectif (codes)", "conges", "JSON", "LISTE_JSON",
      '["CP","AT","MATERNITE","FERIE"]', source="CT art. 118", ac=True),
    P("conge_solde_negatif_autorise", "Autoriser un solde de congé négatif", "conges", "bool", "BOOLEEN", "false", dated=False, edit="AF"),
    # ── C.7 Rubriques & exonérations (keys; the rubrique tables come with phase 2) ──
    P("indemnite_licenciement_jours_par_mois", "Indemnité de licenciement : jours de salaire par mois d'ancienneté", "rubriques", "j",
      "JOURS", "1", source="CT art. 22", ac=True, min="0", max="31"),
    P("indemnite_licenciement_plafond_mois", "Indemnité de licenciement : plafond (mois de salaire)", "rubriques", "mois", "MOIS", "3",
      source="CT art. 22", ac=True, min="0", max="60"),
    P("cdd_cas_autorises", "Cas légaux de recours au CDD", "rubriques", "JSON", "LISTE_JSON", "", source="Loi 2025-9, CT art. 6-4", ac=True),
    # ── C.8 Échéances déclaratives ────────────────────────────────────
    P("teledeclaration_adherent", "SOFEM adhère à la télédéclaration / télépaiement", "echeances", "bool", "BOOLEEN", "true", source="DGI",
      ac=True),
    P("declaration_mensuelle_jour", "Jour limite de la déclaration mensuelle — télédéclarants", "echeances", "n°",
      "JOUR_DU_MOIS", "20", source="DGI calendrier fiscal", ac=True, min="1", max="28"),
    # Q-DEV-4 (accountant's review): used when teledeclaration_adherent is false
    P("declaration_mensuelle_jour_non_teledeclarant", "Jour limite de la déclaration mensuelle — non télédéclarants", "echeances",
      "n°", "JOUR_DU_MOIS", "28", source="DGI — calendrier fiscal", min="1", max="28"),
    P("cnss_echeance_jour", "Jour limite de la déclaration / paiement CNSS après le trimestre", "echeances", "n°", "JOUR_DU_MOIS", "15",
      source="Régime CNSS", min="1", max="28"),
    P("declaration_employeur_date", "Date limite de la déclaration d'employeur (année N+1)", "echeances", "JJ-MM", "DATE_JJ_MM", "30-04",
      source="DGI calendrier 2026", ac=True),
    P("is_declaration_date", "Date limite déclaration IS", "echeances", "JJ-MM", "DATE_JJ_MM", "25-03", source="CIRPP"),
    P("is_acomptes_dates", "Dates des acomptes provisionnels IS", "echeances", "JSON", "LISTE_JSON", '["28-06","28-09","28-12"]',
      source="CIRPP"),
    P("tej_code_salaires", "Code d'opération TEJ — salaires", "echeances", "texte", "TEXTE", "", source="Plateforme TEJ", ac=True, edit="AF"),
    P("tej_code_css_salaires", "Code d'opération TEJ — CSS sur salaires", "echeances", "texte", "TEXTE", "", source="Plateforme TEJ",
      ac=True, edit="AF"),
    P("tej_salaire_certificat_par", "Certificat TEJ salaires : par MOIS ou par PAIEMENT", "echeances", "enum", "ENUM", "MOIS", dated=False,
      source="Plateforme TEJ", ac=True, edit="AF", enum=("MOIS", "PAIEMENT")),
    P("alerte_fin_essai_jours", "Alerte RH avant la fin de la période d'essai", "echeances", "j", "JOURS", "15", dated=False, edit="AF",
      min="0", max="365"),
    P("alerte_fin_cdd_jours", "Alerte RH avant la fin d'un CDD", "echeances", "j", "JOURS", "30", dated=False, edit="AF", min="0", max="365"),
    P("alerte_fin_aide_jours", "Alerte RH avant la fin d'une aide à l'emploi", "echeances", "j", "JOURS", "60", dated=False, edit="AF",
      min="0", max="365"),
    # ── C.9 Comptes comptables (dated) ────────────────────────────────
    P("compte_salaires", "Salaires bruts", "comptes", "compte", "COMPTE", ("COMPTA", "salaires", "640"), edit="AF"),
    P("compte_charges_sociales", "CNSS patronale, perte d'emploi, accident du travail", "comptes", "compte", "COMPTE",
      ("COMPTA", "charges_sociales", "647"), edit="AF"),
    P("compte_taxes_salaires", "TFP et FOPROLOS (charge)", "comptes", "compte", "COMPTE", ("COMPTA", "taxes_salaires", "661"), edit="AF"),
    P("compte_etat_taxes_salaires", "TFP et FOPROLOS à payer", "comptes", "compte", "COMPTE", ("COMPTA", "etat_taxes_salaires", "4372"),
      edit="AF"),
    P("compte_personnel", "Personnel, rémunérations dues", "comptes", "compte", "COMPTE", ("COMPTA", "personnel", "425"), edit="AF"),
    P("compte_avances_personnel", "Personnel, avances et acomptes", "comptes", "compte", "COMPTE", "421", ac=True, edit="AF"),
    P("compte_prets_personnel", "Prêts au personnel", "comptes", "compte", "COMPTE", "421", ac=True, edit="AF"),
    P("compte_oppositions", "Personnel, oppositions", "comptes", "compte", "COMPTE", "427", ac=True, edit="AF"),
    P("compte_cnss", "CNSS", "comptes", "compte", "COMPTE", ("COMPTA", "cnss", "453"), edit="AF"),
    P("compte_irpp_salaires", "État, IRPP retenu sur salaires", "comptes", "compte", "COMPTE", ("COMPTA", "rs_operees", "4353"), ac=True,
      edit="AF"),
    P("compte_css_salaires", "État, CSS retenue sur salaires", "comptes", "compte", "COMPTE", ("COMPTA", "rs_operees", "4353"), ac=True,
      edit="AF"),
    P("compte_conges_a_payer", "Dettes provisionnées pour congés payés", "comptes", "compte", "COMPTE", "4282", ac=True, edit="AF"),
    P("compte_charges_sociales_conges", "Charges sociales sur congés à payer", "comptes", "compte", "COMPTE", "4286", ac=True, edit="AF"),
    P("compte_indemnites_rupture", "Indemnités de licenciement", "comptes", "compte", "COMPTE", "6405", ac=True, edit="AF"),
    P("compte_frais_mission", "Frais de mission remboursés (hors salaire)", "comptes", "compte", "COMPTE", "6251", ac=True, edit="AF"),
    P("compte_provision_13eme", "13e mois à payer", "comptes", "compte", "COMPTE", "4286", ac=True, edit="AF"),
    # ── C.10 Fiscalité ventes / achats, TEJ (moved from the settings page) ──
    _pct("tva_rate", "Taux de TVA par défaut", "fiscalite", ("SETTING", "tva_rate", "19"), "Code de la TVA", alias=("tva_pourcentage",)),
    _pct("fodec_rate", "FODEC (% des ventes de produits fabriqués)", "fiscalite", ("SETTING", "fodec_rate", "1"), "Loi FODEC"),
    P("timbre_montant", "Droit de timbre par facture", "fiscalite", "TND", "MONTANT_TND", ("SETTING", "timbre_montant", "1"),
      source="Code des droits d'enregistrement et de timbre", min="0"),
    _pct("retenue_source_taux", "Retenue à la source faite par nos clients", "fiscalite", ("SETTING", "retenue_source_taux", "1"),
         "CIRPP art. 52"),
    P("retenue_source_seuil", "Seuil de la retenue client : facture TTC hors timbre ≥", "fiscalite", "TND", "MONTANT_TND",
      ("SETTING", "retenue_source_seuil", "1000"), source="CIRPP art. 52", min="0"),
    _pct("retenue_fournisseur_taux", "Retenue à la source sur nos paiements fournisseurs (défaut)", "fiscalite",
         ("SETTING", "retenue_fournisseur_taux", "1"), "CIRPP art. 52"),
    P("retenue_fournisseur_seuil", "Retenue fournisseur (achats) : seulement si la facture TTC ≥", "fiscalite", "TND", "MONTANT_TND",
      ("SETTING", "retenue_fournisseur_seuil", "1000"), source="CIRPP art. 52", min="0"),
    _pct("retenue_honoraires_taux", "Retenue à la source sur honoraires, commissions, courtages", "fiscalite",
         ("SETTING", "retenue_honoraires_taux", "10"), "CIRPP art. 52"),
    _pct("retenue_loyers_taux", "Retenue à la source sur loyers", "fiscalite", ("SETTING", "retenue_loyers_taux", "10"), "CIRPP art. 52"),
    _pct("retenue_non_resident_taux", "Retenue à la source sur prestations de non-résidents", "fiscalite",
         ("SETTING", "retenue_non_resident_taux", "15"), "CIRPP art. 52"),
    _pct("retenue_tva_taux", "Retenue à la source TVA faite par les organismes publics (% de la TVA)", "fiscalite",
         ("SETTING", "retenue_tva_taux", "25"), "Code de la TVA"),
    _pct("tcl_taux", "TCL : taxe sur les établissements (% du CA local TTC)", "fiscalite", ("SETTING", "tcl_taux", "0.2"), "Code de la fiscalité locale"),
    P("plafond_especes_fournisseur", "Paiement fournisseur en espèces : confirmation à partir de", "fiscalite", "TND", "MONTANT_TND",
      ("SETTING", "plafond_especes_fournisseur", "5000"), dated=False, edit="AF", min="0"),
    P("seuil_approbation_charge", "Charges : approbation d'un responsable au-dessus de (TTC)", "fiscalite", "TND", "MONTANT_TND",
      ("SETTING", "seuil_approbation_charge", "500"), dated=False, edit="AF", min="0"),
    P("delai_paiement_fournisseur_jours", "Délai de paiement fournisseur par défaut", "fiscalite", "j", "JOURS",
      ("SETTING", "delai_paiement_fournisseur_jours", "30"), dated=False, edit="AF", min="0", max="365"),
    P("tej_code_achats", "Code d'opération TEJ — retenue sur achats", "tej", "texte", "TEXTE", ("SETTING", "tej_code_achats", ""), edit="AF"),
    P("tej_code_honoraires", "Code d'opération TEJ — honoraires", "tej", "texte", "TEXTE", ("SETTING", "tej_code_honoraires", ""), edit="AF"),
    P("tej_code_loyers", "Code d'opération TEJ — loyers", "tej", "texte", "TEXTE", ("SETTING", "tej_code_loyers", ""), edit="AF"),
    P("tej_code_non_resident", "Code d'opération TEJ — non-résidents", "tej", "texte", "TEXTE", ("SETTING", "tej_code_non_resident", ""),
      edit="AF"),
    P("tej_categorie_declarant", "Catégorie du déclarant TEJ", "tej", "enum", "ENUM", ("SETTING", "tej_categorie_declarant", "PM"),
      dated=False, edit="AF", enum=("PM", "PP")),
    P("tej_acte_depot", "TEJ : type de dépôt (ActeDepot)", "tej", "texte", "TEXTE", ("SETTING", "tej_acte_depot", "0"), dated=False, edit="AF"),
    P("tej_cnpc", "TEJ : CNPC", "tej", "texte", "TEXTE", ("SETTING", "tej_cnpc", "0"), dated=False, edit="AF"),
    P("tej_p_charge", "TEJ : P_Charge", "tej", "texte", "TEXTE", ("SETTING", "tej_p_charge", "0"), dated=False, edit="AF"),
    # ── C.11 constants of the code (review R0.8): shown read-only, never editable, not stored ──
    P("precision_monetaire", "Précision des montants (décimales : le millime)", "systeme", "décimales", "TEXTE", "3", dated=False,
      systeme=True, seeds=[], aide="Règle de calcul fixée dans le code"),
    P("arrondi", "Arrondi des montants", "systeme", "méthode", "TEXTE", "HALF_UP (au millime le plus proche, 0,5 vers le haut)",
      dated=False, systeme=True, seeds=[], aide="Règle de calcul fixée dans le code"),
    P("facteur_annualisation", "Annualisation du salaire mensuel pour l'IRPP", "systeme", "×", "TEXTE", "12", dated=False, systeme=True,
      seeds=[], source="CIRPP", aide="Règle de calcul fixée dans le code"),
    P("methode_css", "Méthode de la CSS", "systeme", "méthode", "TEXTE",
      "taux × revenu imposable annuel total si > seuil d'exonération, divisé par 12", dated=False, systeme=True, seeds=[],
      source="LF 2018 modifiée", aide="Règle de calcul fixée dans le code"),
]

for _i, _p in enumerate(CATALOGUE):
    _p.ordre = _i + 1

BY_KEY = {p.cle: p for p in CATALOGUE}

# Legacy settings key -> parameter key (the settings page shows them read-only, "déplacé")
ALIASES = {a: p.cle for p in CATALOGUE for a in p.alias}
for _p in CATALOGUE:
    if _p.ss in ("fiscalite", "tej") or (isinstance(_p.defaut, tuple) and _p.defaut[0] == "SETTING"):
        ALIASES.setdefault(_p.cle, _p.cle)

# Keys read on the payment date (tax law applies to income paid); every other dated key is read on
# the last day of the slip's period (spec D1).
FISCAL_KEYS = {"bareme_irpp", "irpp_frais_pro_taux", "irpp_frais_pro_plafond", "irpp_deduction_chef_famille", "irpp_deduction_enfant",
               "irpp_enfants_max", "irpp_deduction_etudiant", "irpp_deduction_handicape", "irpp_enfants_speciaux_dans_max",
               "irpp_parent_taux", "irpp_parent_plafond", "css_taux", "css_seuil_exoneration", "irpp_perte_emploi_deductible",
               "tfp", "foprolos", "tfp_exoneree"}


# Lock scope of a dated value (review R0.6): what may stop a value dated in the past from being added.
PAYROLL_SECTIONS = ("paie_cnss", "irpp_css", "taxes_employeur", "smig_smag", "heures_sup", "conges", "rubriques")
INFORMATIVE_KEYS = {p.cle for p in CATALOGUE if p.ss == "echeances" or p.cle.startswith("alerte_")}


def lock_scope(cle: str) -> str:
    """PAIE (payroll slips, CNSS quarters, monthly returns), FISCAL (monthly returns), COMPTES (closed
    periods) or AUCUN (informative: due dates, alert delays, signatories, formats)."""
    p = BY_KEY.get(cle)
    if p is None or cle in INFORMATIVE_KEYS or not p.dated:
        return "AUCUN"
    if p.ss in PAYROLL_SECTIONS:
        return "PAIE"
    if p.ss in ("fiscalite", "tej"):
        return "FISCAL"
    if p.ss == "comptes":
        return "COMPTES"
    return "AUCUN"


# Q-DEV-3 (accountant's review): sales and purchase documents still read the value of the day they are
# issued, so these keys refuse a value dated in the future until those modules read dated values.
NO_FUTURE_KEYS = {"tva_rate", "fodec_rate", "timbre_montant", "retenue_source_taux", "retenue_fournisseur_taux",
                  "retenue_honoraires_taux", "retenue_loyers_taux", "retenue_non_resident_taux", "retenue_tva_taux"}


def seed_rows(p: P) -> list:
    """[(date_effet, value, a_confirmer)] of a parameter's seed."""
    if p.seeds is not None:
        return list(p.seeds)
    if p.defaut in ("", None):
        return []
    return [(ORIGINE, p.defaut, p.ac)]


# ── Typing of stored values (text) ───────────────────────────────────
import json as _json
from decimal import Decimal as _Dec, InvalidOperation as _Inv


def parse_bareme(v) -> list:
    """'[[5000,0],...,[null,40]]' -> [(Decimal('5000'), Decimal('0')), ..., (None, Decimal('40'))].
    ValueError if the bounds are not strictly increasing, a rate is outside 0-100 or the last bound is not null."""
    raw = _json.loads(v) if isinstance(v, str) else v
    out, prev = [], _Dec(-1)
    if not isinstance(raw, list) or not raw:
        raise ValueError("bareme vide")
    for i, item in enumerate(raw):
        plafond, taux = item
        t = _Dec(str(taux))
        if not (0 <= t <= 100):
            raise ValueError("taux hors 0-100")
        if plafond is None:
            if i != len(raw) - 1:
                raise ValueError("plafond null avant la dernière tranche")
            out.append((None, t))
        else:
            b = _Dec(str(plafond))
            if b <= prev:
                raise ValueError("plafonds non croissants")
            prev = b
            out.append((b, t))
    if out[-1][0] is not None:
        raise ValueError("dernière tranche sans plafond null")
    return out


def typed(cle: str, raw):
    """A stored text value as the engine uses it: Decimal (numeric types), bool, scale (list of tuples),
    list (LISTE_JSON) or str. Empty text -> None."""
    p = BY_KEY.get(cle)
    t = p.type if p else "TEXTE"
    if raw is None:
        return None
    if not isinstance(raw, str):
        raw = str(raw)
    raw = raw.strip()
    if raw == "":
        return None
    if t in NUMERIC:
        return _Dec(raw.replace(",", "."))
    if t == "BOOLEEN":
        return raw.lower() in ("1", "true", "oui", "yes")
    if t == "BAREME_JSON":
        return parse_bareme(raw)
    if t == "LISTE_JSON":
        return _json.loads(raw)
    return raw


def default_text(p: P) -> str:
    d = p.defaut
    return str(d[2]) if isinstance(d, tuple) else str(d if d is not None else "")


def default_of(cle: str):
    """The catalogue default of a key, typed (used only when no dated value exists)."""
    return typed(cle, default_text(BY_KEY[cle]))
