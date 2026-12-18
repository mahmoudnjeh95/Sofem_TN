"""Fixed labels of the payroll documents (spec P1.3: "French strings fixed in payroll/labels.py").

``L[key]`` is the French label; ``AR[key]`` its Arabic counterpart, printed under / next to it when a
document is asked with ``lang=FR_AR``. ``MENTIONS`` lists, for each mandatory item 1-19 of the payslip,
the labels that must appear on it (the test T-P1.3-2 checks each one is in the PDF).
"""

L = {
    # header — employer (items 1-3)
    "raison_sociale": "Raison sociale",
    "adresse": "Adresse",
    "matricule_fiscal": "Matricule fiscal",
    "cnss_employeur": "N° d'affiliation CNSS employeur",
    "code_exploitation": "Code d'exploitation",
    "convention": "Convention collective",
    # employee (items 4-11)
    "nom_prenom": "Nom et prénom",
    "matricule": "Matricule",
    "piece": "Pièce d'identité",
    "cnss_assure": "N° d'assuré social CNSS",
    "emploi": "Emploi",
    "categorie": "Catégorie",
    "echelon": "Échelon",
    "date_embauche": "Date d'embauche",
    "anciennete": "Ancienneté",
    "contrat": "Contrat",
    "chef_famille": "Chef de famille",
    "enfants": "Enfants à charge",
    "parents": "Parents à charge",
    "regime": "Régime horaire",
    # period (items 12-14)
    "periode": "Période de paie",
    "date_paiement": "Date de paiement",
    "mode_paiement": "Mode de paiement",
    "rib": "RIB",
    "jours_travailles": "Jours travaillés",
    "jours_payes": "Jours payés",
    "heures_normales": "Heures normales",
    "heures_absence": "Heures d'absence",
    # body
    "col_code": "Code",
    "col_rubrique": "Rubrique",
    "col_base": "Base",
    "col_nombre": "Nombre",
    "col_taux": "Taux",
    "col_gain": "Gain",
    "col_retenue": "Retenue",
    "brut": "SALAIRE BRUT",
    "base_cnss": "Base CNSS",
    "imposable": "Salaire imposable",
    "net": "NET À PAYER",
    "net_lettres": "Net à payer en lettres",
    # footer (items 15-19)
    "cumuls": "Cumuls annuels",
    "conges": "Congés",
    "conges_acquis": "Acquis",
    "conges_pris": "Pris",
    "conges_solde": "Solde",
    "patronal": "Charges patronales",
    "cout_total": "Coût total employeur",
    "numero": "N° de bulletin",
    "edite_le": "Édité le",
    "page": "Page",
    "signature_employe": "Signature de l'employé",
    "cachet": "Cachet de l'employeur",
    "titre": "BULLETIN DE PAIE",
    "titre_projet": "PROJET DE BULLETIN DE PAIE",
}

AR = {
    "raison_sociale": "الاسم الاجتماعي",
    "adresse": "العنوان",
    "matricule_fiscal": "المعرف الجبائي",
    "cnss_employeur": "رقم انخراط المؤجر بالصندوق الوطني للضمان الاجتماعي",
    "convention": "الاتفاقية المشتركة",
    "nom_prenom": "الاسم واللقب",
    "matricule": "المعرف",
    "piece": "بطاقة التعريف",
    "cnss_assure": "رقم المضمون الاجتماعي",
    "emploi": "الخطة",
    "categorie": "الصنف",
    "echelon": "الدرجة",
    "date_embauche": "تاريخ الانتداب",
    "anciennete": "الأقدمية",
    "contrat": "العقد",
    "chef_famille": "رئيس العائلة",
    "enfants": "الأبناء في الكفالة",
    "parents": "الوالدان في الكفالة",
    "regime": "نظام العمل",
    "periode": "فترة الأجر",
    "date_paiement": "تاريخ الدفع",
    "mode_paiement": "طريقة الدفع",
    "brut": "الأجر الخام",
    "imposable": "الأجر الخاضع للضريبة",
    "net": "الصافي للدفع",
    "cumuls": "المجاميع السنوية",
    "conges": "العطل",
    "patronal": "المساهمات المحمولة على المؤجر",
    "titre": "بطاقة خلاص",
}

# Labels each mandatory mention (P1.3 items 1-19) prints; item 18 is the free text of the setting.
MENTIONS = {
    1: ("raison_sociale", "adresse", "matricule_fiscal"),
    2: ("cnss_employeur",),
    3: ("convention",),
    4: ("nom_prenom", "matricule"),
    5: ("piece",),
    6: ("cnss_assure",),
    7: ("emploi", "categorie", "echelon"),
    8: ("date_embauche", "anciennete"),
    9: ("contrat",),
    10: ("chef_famille", "enfants", "parents"),
    11: ("regime",),
    12: ("periode",),
    13: ("date_paiement", "mode_paiement", "rib"),
    14: ("jours_travailles", "jours_payes", "heures_normales", "heures_absence"),
    15: ("cumuls",),
    16: ("conges",),
    17: ("patronal", "cout_total"),
    19: ("numero", "edite_le", "page"),
}

PIECES = {"CIN": "CIN", "PASSEPORT": "Passeport", "CARTE_SEJOUR": "Carte de séjour"}
MODES = {"ESPECES": "Espèces", "VIREMENT": "Virement", "CHEQUE": "Chèque"}
CONTRATS = {"CDI": "CDI", "CDD": "CDD", "CIVP": "CIVP / SIVP", "KARAMA": "Karama", "APPRENTISSAGE": "Apprentissage",
            "STAGIAIRE": "Stage", "AUTRE": "Autre"}
REGIMES = {"48": "48 h par semaine", "40": "40 h par semaine"}

ATTESTATIONS = {
    "ATTESTATION_TRAVAIL": "ATTESTATION DE TRAVAIL",
    "ATTESTATION_SALAIRE": "ATTESTATION DE SALAIRE",
    "CERTIFICAT_TRAVAIL": "CERTIFICAT DE TRAVAIL",
}
