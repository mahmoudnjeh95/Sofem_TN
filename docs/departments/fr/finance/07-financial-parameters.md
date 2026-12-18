# 7. Paramètres financiers

[← Guide Finance](README.md) · Précédent : [Rôles, contrôles, dépannage](06-roles-controls-troubleshooting.md)

Menu : **Finance › Comptabilité & fiscalité › Paramètres financiers**.

Tous les taux, pourcentages, barèmes, plafonds, échéances et comptes qui peuvent changer avec la loi ou avec les choix de la société se trouvent ici, **avec une date** : paie (CNSS, barème IRPP, CSS, TFP, FOPROLOS, SMIG 40 h et 48 h, majorations d'heures sup., congés), échéances déclaratives, comptes de paie, taxes des ventes et des achats (TVA, FODEC, droit de timbre, retenues), codes TEJ, et la liste des banques. Un changement ne s'écrit jamais par-dessus l'ancienne valeur : c'est une **nouvelle valeur avec une date d'effet**, et l'ancienne reste dans l'historique. Les documents déjà validés gardent la valeur avec laquelle ils ont été faits.

Qui :

| | Consulter | Ajouter une valeur, confirmer, modifier les banques |
|---|:--:|:--:|
| Finance | ✔ | ✔ |
| Admin | ✔ | ✔ |
| Responsable | ✔ | |

Les captures ont été faites le 18/12/2026 dans une base de démonstration, connecté en Finance (Rim Exemple).

<a id="f1"></a>
## F1. Lire les valeurs en vigueur à une date

![Paramètres financiers : l'onglet Paie & CNSS](../../finance/images/f01-financial-parameters.png)

1. **Valeurs en vigueur au** : aujourd'hui par défaut. Choisissez une autre date pour voir les valeurs qui s'appliquaient, ou s'appliqueront, ce jour-là.
2. Un **onglet** par sujet :

| Onglet | Contenu |
|---|---|
| **Paie & CNSS** | Taux CNSS salarié et patronal, assurance perte d'emploi, accident du travail, plafond CNSS, régime horaire par défaut de la société, jours ouvrables par mois pour 48 h et pour 40 h (ligne « Jours travaillés » de la fiche), jour de paiement prévu, n° CNSS employeur et code d'exploitation, convention collective, signataires (avec la civilité M. / Mme du signataire des attestations), lieu d'édition, compte de virement des salaires, réglages des attestations |
| **IRPP & CSS** | Barème annuel de l'IRPP, déduction pour frais professionnels, déductions familiales, taux de CSS |
| **Taxes employeur** | TFP, FOPROLOS, exonérations, provision du 13e mois |
| **SMIG-SMAG** | SMIG mensuel et horaire du régime **48 h** et du régime **40 h** |
| **Heures sup & majorations** | Seuils et majorations d'heures sup. par régime, temps partiel, jours fériés, repos hebdomadaire |
| **Congés** | Acquisition et plafonds des congés payés |
| **Rubriques & exonérations** | Indemnité de licenciement, cas de recours au CDD, rubriques exonérées |
| **Échéances déclaratives** | Échéances de la déclaration mensuelle, de la CNSS, de la déclaration d'employeur, de l'IS ; codes TEJ de la paie ; alertes RH |
| **Comptes comptables** | Comptes de paie (salaires, CNSS, IRPP, CSS, personnel…) |
| **Fiscalité ventes / achats** | TVA, FODEC, droit de timbre, taux et seuils des retenues, plafond des paiements en espèces, seuil d'approbation des charges, délai de paiement fournisseur |
| **TEJ** | Codes de la plateforme TEJ pour les retenues |
| **Constantes de calcul** | Règles fixées dans le programme (arrondi au millime, annualisation…) : affichées pour information, jamais modifiables |
| **Banques** | La liste des banques (F7) |

3. Chaque ligne montre la **Valeur**, **Depuis le**, la **Prochaine valeur** (valeur future déjà saisie, avec sa date) et la **Source** (texte légal, avis de la CNSS…). Les icônes à droite ouvrent l'historique (F3) et ajoutent une nouvelle valeur (F4).

<a id="f2"></a>
## F2. Le badge « À CONFIRMER »

![Le bandeau « n paramètres à confirmer par le comptable » et les badges](../../finance/images/f01-financial-parameters.png)

Les valeurs saisies d'après des connaissances générales et pas encore vérifiées par le comptable portent le badge **À CONFIRMER**, et le bandeau jaune les compte (cliquez dessus pour les lister). Quand le comptable a vérifié une valeur avec sa source, cliquez sur **Confirmer** sur sa ligne : le badge disparaît, et la confirmation est inscrite au journal d'audit avec votre nom.

Si la valeur est fausse, ne la confirmez pas : saisissez la bonne valeur avec sa date (F4).

<a id="f3"></a>
## F3. Voir l'historique d'une valeur

Cliquez sur l'icône d'historique d'une ligne.

![Historique du taux de CSS : une valeur depuis 2025, une à partir du 01/01/2027](../../finance/images/f02-parameter-history.png)

Toutes les valeurs du paramètre, avec leur date d'effet, leur source, la personne qui les a saisies et quand. Une valeur **future** (date d'effet après aujourd'hui) pas encore utilisée peut être annulée d'ici (**Annuler cette valeur future**) ; une valeur déjà en vigueur ne s'annule jamais, elle est remplacée par une nouvelle valeur datée. Dans cet exemple, le taux de CSS a une valeur en vigueur depuis 2025 et une nouvelle à partir du 01/01/2027 : c'est pourquoi les salaires de décembre 2026 dépendent de leur date de paiement ([P13](04-expenses-payroll.md#p13)).

<a id="f4"></a>
## F4. Saisir une nouvelle valeur datée

Cliquez sur l'icône **+** d'une ligne : **Nouvelle valeur**.

![Une nouvelle valeur du SMIG 40 h, en vigueur le 01/01/2027 (montant fictif)](../../finance/images/f03-new-dated-value.png)

> **Ne saisissez pas cette valeur.** Le montant de la capture est fictif. Saisissez un nouveau SMIG seulement d'après le décret publié, avec la date d'effet que donne le décret.

1. **Valeur** : la nouvelle valeur (pour le barème IRPP, un tableau modifiable : une ligne par tranche avec son plafond annuel et son taux ; la dernière tranche n'a pas de plafond).
2. **Date d'effet** : la valeur s'applique à partir de ce jour. Les fiches et déclarations déjà validées gardent l'ancienne valeur.
3. **Source** : obligatoire pour une valeur légale (décret, loi de finances, avis de la CNSS…).
4. **Commentaire** (facultatif), puis **Enregistrer la nouvelle valeur**.

Certains réglages ne sont pas datés (un nombre, un signataire, un compte) : la nouvelle valeur remplace l'actuelle, qui reste dans l'historique.

Les valeurs sont contrôlées : taux entre 0 et 100 %, majorations jusqu'à 300 %, nombres entiers pour les comptages, comptes existant dans le plan comptable, dates réelles, n° CNSS employeur avec sa clé, barème IRPP à plafonds croissants.

<a id="f5"></a>
## F5. Verrous

Une valeur **ne peut pas prendre effet à ou avant** :

- une **période clôturée** (clôture mensuelle) ;
- un mois dont la **déclaration mensuelle est déposée**, ou un **trimestre CNSS déposé** ;
- la période ou la date de paiement d'une **fiche de paie validée ou payée**.

La ligne « Dernier jour déclaré : … » sous la date indique jusqu'à quel jour les valeurs sont verrouillées. Pour changer un taux après ce jour, saisissez une nouvelle valeur datée après lui. La même règle s'applique à l'annulation d'une valeur. Le message cite ce qui bloque.

<a id="f6"></a>
## F6. Réglages déplacés ici

Les taux et taxes qui étaient dans *Administration › Paramétrage › Paramètres* (sections *Taxes et retenues*, *Finance*, *Paie*) sont maintenant ici : TVA, FODEC, droit de timbre, retenues clients et fournisseurs, confirmation des paiements en espèces, seuil d'approbation des charges, délai de paiement fournisseur, taux CNSS, codes TEJ. Sur l'ancienne page, ils sont en lecture seule, avec le lien « Déplacé vers Paramètres financiers ». Les informations de la société (raison sociale, matricule fiscal, adresse) restent sur la page des paramètres.

<a id="f7"></a>
## F7. Banques

**Où :** l'onglet **Banques** (le dernier : faites défiler la barre d'onglets vers la droite).

![La liste des banques : code, nom, code RIB, BIC, format du fichier de virement, statut](../../finance/images/f04-banks.png)

Les banques proposées dans la liste **Banque** de la fiche employé ([P2](04-expenses-payroll.md#p2)) et du formulaire de compte de trésorerie ([T1](03-treasury-banking.md#t1)).

| Colonne | Signification |
|---|---|
| Code | Code court (ATB, BIAT, STB…) |
| Nom | Nom de la banque |
| Code RIB | Les deux premiers chiffres d'un RIB de cette banque : sert à reconnaître la banque quand un RIB est saisi |
| BIC | Code SWIFT |
| Format du fichier de virement | Le fichier produit pour un ordre de virement des salaires. *CSV de contrôle (pas le format de la banque)* sert seulement à vérifier, en attendant que le format propre à la banque soit ajouté |
| Statut | Active ou inactive (une banque inactive n'est plus proposée) |

**Nouvelle banque** en ajoute une ; le crayon la modifie. Le formulaire a la case **À CONFIRMER**.

> **Les codes RIB et BIC livrés avec l'application sont marqués À CONFIRMER** : ils n'ont pas été vérifiés sur une liste officielle, et certains sont vides. Faites-les vérifier par le comptable sur la liste de la Banque centrale (BCT), corrigez-les, puis décochez À CONFIRMER.

<a id="f8"></a>
## F8. La liste de configuration de la paie

Le bandeau **Configuration de la paie : n points à compléter** s'affiche ici et sur la page *Paie*. Ses lignes renvoient au paramètre à renseigner (l'onglet s'ouvre et la ligne est surlignée). Voir [P1](04-expenses-payroll.md#p1).

[← Guide Finance](README.md) · Précédent : [Rôles, contrôles, dépannage](06-roles-controls-troubleshooting.md)
