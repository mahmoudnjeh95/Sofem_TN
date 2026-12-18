# 4. Charges et paie

[← Guide Finance](README.md) · Précédent : [Trésorerie](03-treasury-banking.md) · Suivant : [Comptabilité, fiscalité et clôture](05-accounting-tax-closing.md)

Menu : **Finance › Charges & paie**, deux onglets : **Charges** (dépenses) et **Paie**. Les employés se gèrent depuis **Personnel › Employés** (ou **Gérer les employés** dans l'onglet Paie).

Rôles :

| | Saisir | Approuver / refuser / annuler | Payer | Paie |
|---|:--:|:--:|:--:|:--:|
| Finance | ✔ | | ✔ | préparer, modifier, payer, imprimer, ordres de virement |
| Responsable / Admin | ✔ | ✔ | ✔ | + fiches employés, valider, annuler, recalculer |
| Superviseur, Chef d'atelier, Chef magasin | ✔ (saisie seulement) | | | |

Le chef d'atelier, le superviseur et le chef magasin peuvent **déclarer** une charge (un achat au comptoir, une réparation) pour qu'elle entre en comptabilité, mais ne peuvent ni l'approuver ni la payer.

---

# Charges

Une charge est tout coût qui n'est pas un bon de commande : électricité, carburant, gaz, réparations, petites fournitures, loyer, honoraires. Chacune appartient à une **catégorie** avec un code comptable et un indicateur « TVA déductible ». Les catégories sont préchargées pour un atelier métallique (STEG, SONEDE, gaz/oxygène/argon, carburant, entretien des machines, sous-traitance, transport, équipements de protection, loyer, assurance, honoraires, impôts…).

![Charges : engagé, payé, en attente d'approbation, et seuil d'approbation](../../finance/images/e01-expenses.png)

Les trois tuiles donnent le montant **engagé** (approuvé ou payé), le montant **payé** et le nombre de charges en attente d'approbation. La ligne en dessous indique le **seuil d'approbation** (500 TND TTC par défaut, paramètre de la société).

<a id="e1"></a>
## E1. Saisir une charge

**Où :** *Charges & paie › Charges › Nouvelle charge*.

![Panneau de nouvelle charge](../../finance/images/e02b-new-expense-filled.png)

1. **Catégorie** et **Date**.
2. **Libellé** (de quoi il s'agit), **Fournisseur / bénéficiaire** et **N° de la pièce** (numéro de facture ou de ticket).
3. **Montant HT**, **TVA** (taux), **Timbre**. Le **TTC** est calculé.
4. **Imputer à un OF** (un ordre de fabrication, pour le coût de revient : sous-traitance, transport) **ou à une machine** (coût de maintenance). Facultatif.
5. **Échéance** (quand elle doit être payée, si payée plus tard) et le **justificatif** (photo ou PDF, 5 Mo maximum).
6. **Payée maintenant ?** : choisissez *Non, à payer plus tard*, ou payez immédiatement (voir E3).
7. **Enregistrer**, ou **Brouillon** pour la garder non envoyée.

La suite dépend du montant :

| Cas | Résultat |
|---|---|
| TTC **jusqu'au seuil** (500 par défaut), ou saisie par un Responsable/Admin | **Approuvée** immédiatement |
| TTC **au-dessus du seuil**, saisie par quelqu'un d'autre | **À approuver** : elle attend un Responsable |
| Enregistrée en brouillon | **Brouillon** : rien ne se passe tant qu'elle n'est pas soumise |

Le panneau le dit explicitement : « Au-dessus de 500,000 TND TTC, la charge attend la validation d'un responsable avant d'être payée. »

<a id="e2"></a>
## E2. Approuver ou refuser une charge

🔒 **Responsable / Admin.** La tuile **À approuver** compte celles qui attendent. Cliquez la charge dans la liste :

![Une charge en attente d'approbation : Approuver, Refuser, Annuler la charge](../../finance/images/e06-approve-expense.png)

- **Approuver** : elle devient *Approuvée* et peut être payée.
- **Refuser** : un **motif est obligatoire** (au moins trois caractères). Elle devient *Refusée*.
- **Annuler la charge** : l'annule, avec un motif. Une charge payée annulée est extournée en trésorerie.

<a id="e3"></a>
## E3. Payer une charge

Seule une charge **approuvée** peut être payée. Soit vous le dites à la saisie (« Payée maintenant ? »), soit plus tard : cliquez la charge puis **Payer** :

![Une charge approuvée, prête à payer](../../finance/images/e07-pay-expense.png)

Choisissez le **mode** (espèces depuis une caisse, virement ou chèque depuis une banque), le **compte**, la **date** et la **référence**. Si le fournisseur est soumis à retenue, choisissez la **nature** et le taux. Le paiement va au journal de trésorerie à cette date ([Trésorerie](03-treasury-banking.md)).

Statuts : **Brouillon → À approuver → Approuvée → Payée**, ou **Refusée** / **Annulée**.

<a id="e4"></a>
## E4. Charges récurrentes

Loyer, internet, leasing, assurance : ce qui revient à chaque période.

**Où :** *Charges › Charges fixes*.

![Charges récurrentes : générer le mois et voir les modèles](../../finance/images/e03-recurring.png)

1. Créez un **modèle** : libellé, catégorie, fournisseur, HT, TVA, **jour du mois d'échéance**, périodicité (tous les 1 mois, 3 mois…), mois de début et de fin.
2. Chaque mois, choisissez le **Mois** et cliquez **Générer**. Une charge est créée pour chaque modèle dû ce mois-là, **une seule fois** (le relancer ne crée rien de nouveau). Elles sont créées **approuvées**, prêtes à payer.
3. Supprimer un modèle conserve les charges déjà générées.

Les charges approuvées non payées apparaissent dans les prévisions de trésorerie.

La **TVA déductible** des charges approuvées ou payées dont la catégorie l'autorise va dans la déclaration fiscale mensuelle ([A4](05-accounting-tax-closing.md#a4)).

---

# Paie

La paie se fait mois par mois. Tous les taux, barèmes, plafonds et échéances qu'elle utilise (CNSS, barème IRPP, CSS, TFP, FOPROLOS, SMIG, majorations d'heures sup., comptes) sont des **paramètres financiers datés** : ils sont lus dans **Comptabilité & fiscalité › Paramètres financiers** à la bonne date, jamais écrits dans ce guide ni dans le code. Voir [07 Paramètres financiers](07-financial-parameters.md).

```
Liste de configuration ─► Fiches employés ─► (avance, payée immédiatement) ─┐
                                                                             ▼
 Préparer le mois ─► Modifier les brouillons ─► Valider 🔒 ─► Payer (espèces / chèque / ordre de virement) ─► trésorerie + comptabilité
                                                       │
                     Fiches de paie, livre de paie, état mensuel, attestations
```

Qui fait quoi dans la paie :

| | Finance | Responsable / Admin |
|---|:--:|:--:|
| Préparer le mois, modifier les brouillons, saisir les avances | ✔ | ✔ |
| Modifier un salaire de base sur un brouillon, créer ou modifier un employé | | 🔒 ✔ |
| Valider les brouillons, annuler une fiche, recalculer à la date de paiement | | 🔒 ✔ |
| Payer, préparer / envoyer / exécuter un ordre de virement | ✔ | ✔ |
| Imprimer fiches, livre de paie, état mensuel ; établir les attestations | ✔ | ✔ |
| Annuler une attestation ou une avance | | 🔒 ✔ |
| Modifier les paramètres financiers et la liste des banques | ✔ (Finance) | ✔ (Admin ; le Responsable lit seulement) |

Les captures ci-dessous ont été faites le 18/12/2026 dans une base de démonstration avec des employés fictifs (« EXEMPLE Salarié A…D »), connecté en Finance (Rim Exemple) ou en Responsable (Sami Exemple) pour les actions 🔒.

<a id="p1"></a>
## P1. Avant la première paie : la liste de configuration

**Où :** le bandeau jaune **Configuration de la paie : n points à compléter**, en haut de la page *Paie* et de *Paramètres financiers*. Cliquez dessus pour ouvrir la liste.

![La liste de configuration : un point rouge (code d'exploitation), des conseils et les points faits](../../finance/images/p13-config-checklist.png)

Chaque ligne est un contrôle. Une coche verte : fait. Un avertissement **rouge** : une donnée **imprimée sur les fiches validées, les attestations ou les ordres de virement**, à renseigner avant la première paie. Un cercle orange : un conseil. Chaque ligne est un lien : il ouvre le paramètre à renseigner (la ligne est surlignée) ou la liste des employés.

| Contrôle | Où le renseigner |
|---|---|
| N° d'affiliation CNSS employeur | Paramètres financiers › Paie & CNSS |
| **Code d'exploitation** CNSS | Paramètres financiers › Paie & CNSS |
| Convention collective applicable | Paramètres financiers › Paie & CNSS |
| Signataire des attestations (nom et qualité) | Paramètres financiers › Paie & CNSS |
| Signataires des ordres de virement (un ou deux) | Paramètres financiers › Paie & CNSS |
| Lieu d'édition des documents de paie — conseil : vide, la ville de la société est imprimée | Paramètres financiers › Paie & CNSS |
| Compte bancaire de virement des salaires — liste déroulante des comptes bancaires actifs | Paramètres financiers › Paie & CNSS |
| Paramètres de paie encore **À CONFIRMER** (nombre entre parenthèses) — à faire confirmer par le comptable | Paramètres financiers (badge sur chaque ligne) |
| Régime horaire (**40 h ou 48 h**) de chaque employé — la ligne compte les employés qui suivent le défaut société | Personnel › Employés (P2) |
| Banque de chaque employé payé par virement | Personnel › Employés (P2) |
| SMIG de l'année pour chaque régime | Paramètres financiers › SMIG-SMAG |

**40 h ou 48 h.** Les deux régimes existent côte à côte. Le régime par défaut de la société est un paramètre (*Paie & CNSS*), et chaque régime a ses propres valeurs datées de SMIG et d'heures sup. (*SMIG-SMAG*, *Heures sup & majorations*). Un employé dont le **Régime horaire** est renseigné (P2) suit ce régime ; les autres suivent le défaut société. Le régime est figé sur chaque fiche. Demandez au comptable quel régime s'applique à quels employés avant la première paie : il change le SMIG, le taux horaire et les heures sup.

<a id="p2"></a>
## P2. La fiche employé

**Où :** *Personnel › Employés*, ou **Gérer les employés** sur la page *Paie*. 🔒 Créer ou modifier un employé est réservé au Responsable ou à l'Admin ; la Finance consulte la liste.

![Employés : matricule, poste, salaire de base, mode de paiement, statut](../../finance/images/p03-employees.png)

**Nouvel employé**, ou cliquez sur une ligne pour ouvrir la fiche. Elle a quatre sections :

- **Identité** : matricule (automatique si vide), nom, prénom, **pièce d'identité** (CIN — 8 chiffres —, passeport ou carte de séjour) et son numéro, nationalité, sexe, date et lieu de naissance, adresse, n° CNSS.
- **Emploi et rémunération** : poste, date d'embauche, **type de contrat** (CDI, CDD avec sa date de fin, CIVP/SIVP, Karama, apprentissage, stagiaire), catégorie professionnelle, échelon, qualification, convention collective (vide = celle de la société), centre de coût, département, **salaire de base**, **Régime horaire**, mode de paiement (virement, espèces, chèque), **Banque** et **RIB**, opérateur lié.
- **Situation familiale (IRPP)** : situation familiale, chef de famille, parents à charge (0 à 2), et les **enfants** : une ligne par enfant avec prénom, fin de prise en charge, *à charge*, *étudiant non boursier*, *handicapé*. Les enfants sont comptés pour l'IRPP à la date de référence de l'année fiscale (paramètre financier, 1er janvier par défaut). Sans enfant saisi, le nombre d'enfants à charge est utilisé.
- **Sortie** : date et motif de sortie (nécessaires au certificat de travail, P11).

![La fiche employé : régime horaire, banque et RIB](../../finance/images/p06-employee-form.png)

**Régime horaire** : *Défaut société*, **48 h**, **40 h**, ou *Temps partiel* (avec son pourcentage). Laissez *Défaut société* quand l'employé suit le régime de la société.

**Banque** est une liste déroulante des banques gérées dans *Paramètres financiers › Banques* (F7). Chaque banque affiche son code RIB (les deux premiers chiffres d'un RIB) ; une banque dont le code n'est pas encore vérifié affiche *à confirmer*.

![La liste des banques : chaque banque avec son code RIB](../../finance/images/p06b-bank-dropdown.png)

- Saisir le **RIB** choisit la banque d'après ses deux premiers chiffres.
- Si les deux premiers chiffres du RIB sont ceux d'une autre banque, un avertissement le signale : corrigez le RIB ou la banque.
- Un employé saisi avant la liste affiche l'ancien texte (« Saisie précédente : … ») tant qu'aucune banque n'est choisie.

**Opérateurs d'atelier :** **Importer depuis les opérateurs** crée un employé pour chaque opérateur actif qui n'en a pas, avec le salaire de base à renseigner.

<a id="p3"></a>
## P3. Avance sur salaire

**Où :** *Paie › Avances › Nouvelle avance*.

![Avances](../../finance/images/p02-advances.png)

Choisissez l'employé, le **montant**, la date, le mode (espèces depuis une caisse, ou une banque) et des notes. L'avance (`AVS-…`) est **payée immédiatement** et sort de la trésorerie à cette date. Elle est **déduite automatiquement des fiches suivantes, la plus ancienne d'abord** ; une avance partiellement déduite garde son reste pour le mois suivant.

🔒 Une avance pas encore déduite peut être annulée par un Responsable (avec un motif). Une fois déduite, annulez d'abord la fiche de paie.

<a id="p4"></a>
## P4. Préparer le mois et modifier les brouillons

**Où :** *Paie › Salaires du mois*.

![Paie : totaux du mois, fiches en brouillon et fiches validées](../../finance/images/p01-payroll.png)

**1. Préparer.** Choisissez le **Mois** et cliquez sur **Préparer le mois**. Une **fiche en brouillon** est créée pour chaque employé actif qui n'en a pas ce mois-ci (un employé embauché en cours de mois est payé au prorata ; aucun employé embauché après le mois). Les avances en cours sont déduites. La ligne des taux (« CNSS salarié … %, CNSS patronale … % ») et les tuiles (brut, CNSS, IRPP, avances, net à payer, CNSS patronale, TFP/FOPROLOS/AT, coût total employeur) viennent des paramètres en vigueur.

La **date de paiement prévue** du mois suit le paramètre *Jour de paiement prévu* (0 = dernier jour du mois). L'impôt d'une fiche est calculé à cette date.

**2. Modifier les brouillons.** Pour chaque employé, le tableau des brouillons reçoit :

| Colonne | Quoi saisir |
|---|---|
| **Heures sup. (h)** | Les heures sup. **en heures** : le montant est calculé avec le taux horaire du régime de l'employé et les majorations des paramètres |
| Heures sup. | Un montant d'heures sup., seulement s'il n'est pas calculé à partir d'heures |
| **Primes exceptionnelles uniquement** | Seulement les primes exceptionnelles (13e mois, prime ponctuelle) : elles sont imposées par régularisation annuelle. Une prime versée chaque mois sera une rubrique à part (phase suivante) : ne la saisissez pas ici |
| Indemnités | Les indemnités |
| Absences | Le montant retenu pour absences |
| Autres retenues | Autres retenues |
| Avances | L'avance déduite (au plus les avances en cours) |
| IRPP | Laissez vide : l'IRPP et la CSS sont calculés automatiquement. Saisir une valeur la fixe à la main sur cette fiche |
| Salaire de base | 🔒 Responsable / Admin seulement |

Cliquez sur **Enregistrer les modifications**. Le calcul d'une fiche :

```
brut            = base + heures sup. + primes + indemnités − absences
CNSS salarié    = brut × taux CNSS salarié + brut × taux perte d'emploi (salarié)   (paramètres, Paie & CNSS)
revenu imposable = brut − CNSS salarié (perte d'emploi comprise)
IRPP, CSS       = barème annuel et taux de CSS à la date de paiement prévue, appliqués au revenu imposable
                  après la déduction pour frais professionnels et les déductions familiales (paramètres, IRPP & CSS)
net             = brut − CNSS salarié − IRPP − CSS − autres retenues − avances
coût employeur  = brut + CNSS patronale + perte d'emploi (employeur) + accident du travail + TFP + FOPROLOS
                                                                (paramètres, Paie & CNSS et Taxes employeur)
```

> **Heures sup. d'un salarié à 40 h.** Tant que les heures sup. ne sont pas comptées semaine par semaine (phase suivante), les heures saisies dans **Heures sup. (h)** prennent toutes la première majoration du régime 40 h (+25 %, paramètre). Si un salarié à 40 h a fait **plus de 8 heures sup. dans une même semaine**, saisissez seulement les 8 premières heures de cette semaine dans *Heures sup. (h)* et saisissez les heures au-delà de 8 en **montant** dans *Heures sup.*, calculé à la deuxième majoration (+50 %). Sinon le salarié est sous-payé.

<a id="p5"></a>
## P5. Valider les fiches

🔒 **Responsable / Admin.** Cliquez sur **Valider les brouillons**, puis **Confirmer la validation**.

![La vue du Responsable : « Valider les brouillons » et « Annuler la fiche »](../../finance/images/p05-payroll-manager.png)

Une fiche validée est un **instantané** : elle n'est plus modifiable, les données de l'employé, de l'employeur et les paramètres y sont figés, et ses avances sont marquées déduites. La date de validation est conservée sur la fiche.

Si un paramètre a changé depuis le calcul d'un brouillon et change ses montants, ce brouillon est **recalculé et laissé en brouillon** au lieu d'être validé ; le message le cite (« recalculée(s) avec les paramètres en vigueur, à revoir avant validation »). Vérifiez les nouveaux montants, puis validez à nouveau.

Une fiche validée ou payée ne peut pas être imprimée tant que le n° d'affiliation CNSS employeur est vide (P1).

<a id="p6"></a>
## P6. Payer les fiches

**Où :** **Payer les fiches validées**.

![Le panneau de paiement : mode, compte, date, référence](../../finance/images/p04-pay-panel.png)

Choisissez **Mode de chaque employé** ou un seul mode pour tous, le **Compte** (caisse pour les espèces, banque pour virement ou chèque), la **Date** (aujourd'hui par défaut ; jamais après aujourd'hui) et une **Référence**. **Confirmer le paiement** : le paiement passe en trésorerie et en comptabilité, et la fiche devient **Payée**.

Les employés payés par **virement** sont plutôt payés par un ordre de virement (P10).

**L'impôt est celui en vigueur à la date de paiement.** Si un paramètre fiscal (barème IRPP, CSS…) est différent à la date de paiement de celui de la fiche, et que cela change la fiche, **rien n'est payé** : le message cite les fiches et propose 🔒 **Recalculer à la date de paiement (jj/mm/aaaa)**. Un Responsable clique : les fiches repassent en **brouillon**, recalculées à cette date. Vérifiez-les, validez-les (P5), puis payez. Exception : dans un **trimestre CNSS déposé**, le recalcul ne change que l'impôt et les fiches restent **validées**, prêtes à payer ([P14](#p14)). Voir aussi [P13](#p13).

Un paiement daté avant la validation de la fiche est accepté avec un avertissement.

<a id="p7"></a>
## P7. Annuler une fiche

🔒 **Responsable / Admin :** **Annuler la fiche**, avec un motif. Une fiche payée est **contrepassée en trésorerie** et ses avances redeviennent à déduire. Une fiche dans un ordre de virement s'annule en annulant d'abord l'ordre. Une fiche payée dans un mois déclaré ne s'annule plus (P14).

<a id="p8"></a>
## P8. Imprimer les fiches de paie

**Une fiche :** l'icône de document sur la ligne de la fiche. **Langue des fiches** choisit **Français** ou **Français + arabe** (chaque libellé français avec l'arabe en dessous). Un brouillon s'imprime avec le filigrane **PROJET**.

![Une fiche de paie en français et en arabe](../../finance/images/p12-payslip-fr-ar.png)

La fiche montre l'employeur (raison sociale, n° CNSS, code d'exploitation, convention), l'employé (matricule, CIN, n° CNSS, catégorie, contrat, régime, situation familiale), les rubriques avec base, taux et montant, les charges patronales, les cumuls de l'année, le net à payer en chiffres et en lettres (aussi en arabe sur une fiche bilingue), et le mode de paiement. La ligne **Jours travaillés** reprend les jours ouvrables par mois du régime de l'employé, deux paramètres datés dans *Paramètres financiers › Paie & CNSS* : 26 pour 48 h, 21,67 pour 40 h (au prorata pour le temps partiel).

**Plusieurs fiches :** **Imprimer les fiches** ouvre le panneau d'impression.

![Impression groupée : cocher les fiches, choisir l'ordre, PDF ou ZIP](../../finance/images/p07-print-panel.png)

Cochez les fiches (les brouillons s'impriment avec le filigrane PROJET), choisissez l'**Ordre** (matricule, nom ou centre de coût), puis **PDF (n fiches)** — un seul fichier, une page par fiche — ou **ZIP (un PDF par salarié)** — un fichier par employé, pour l'envoi par courriel.

<a id="p9"></a>
## P9. Livre de paie et état mensuel

**Où :** *Paie › Livre & états*.

![Livre & états : le livre et l'état du mois, et le livre annuel](../../finance/images/p08-livre-de-paie.png)

- **Livre de paie** du mois : **PDF**, **Excel** ou **CSV**. Il reprend les fiches validées et payées. Le PDF est en deux bandes, « Partie salarié » et « Partie employeur », pour garder une police lisible ; Excel et CSV ont toutes les colonnes.
- Le livre est **archivé tel quel** (« Livre arrêté le … », date du dépôt) au dépôt de la déclaration mensuelle du mois si toutes les fiches du mois sont payées ; sinon au dépôt du trimestre CNSS. Un téléchargement n'archive jamais : après le dépôt, c'est la copie archivée qui est servie.
- **État mensuel de paie**, **PDF** ou **Excel** : totaux par rubrique et par centre de coût, effectif, entrées et sorties, net par mode de paiement, et montants à payer avec leurs **échéances** (CNSS, IRPP, CSS, TFP, FOPROLOS). Les brouillons sont inclus : il se vise donc **avant la validation**, et porte alors la mention « Provisoire — contient n brouillon(s) ». Quand les fiches du mois sont payées sur des mois différents, l'IRPP à retenir est présenté par mois de paiement.
- **Récapitulatif annuel** : le livre de paie annuel (PDF ou Excel) d'une année.

![L'état mensuel : provisoire, avec les échéances](../../finance/images/p11-monthly-statement.png)

<a id="p10"></a>
## P10. Ordre de virement à la banque

**Où :** *Paie › Virements*. L'ordre reprend les fiches validées payées par virement, avec un RIB, et hors d'un autre ordre.

![Un ordre refusé : deux fiches à recalculer à la date d'exécution](../../finance/images/p09-transfer-order.png)

1. **Compte à débiter** (par défaut : le paramètre compte de virement des salaires) et **Date d'exécution** (aujourd'hui ou plus tard). **Préparer l'ordre**.
2. L'ordre (`OV-…`) est créé avec une ligne par employé. **Fiches non reprises** cite les fiches laissées de côté et pourquoi : pas de RIB, ou **Recalcul requis** avec le net avant et après, quand l'impôt à la date d'exécution diffère de celui de la fiche. 🔒 **Recalculer à la date de paiement** remet cette fiche en brouillon, recalculée à la date d'exécution : validez-la, puis préparez un autre ordre pour elle. Quand aucune fiche ne peut entrer dans l'ordre (la capture), aucun ordre n'est créé et seule cette liste s'affiche.
3. **Lettre à la banque** (PDF avec les signataires) et le fichier de virement. Tant que le format de la banque débitée n'est pas configuré, le fichier est un **CSV de contrôle (pas le format de la banque)** : il sert **seulement à vérifier**, pas à être déposé à la banque.
4. **Marquer envoyé**. Refusé si les paramètres ont changé les fiches depuis la préparation de l'ordre.
5. **Marquer exécuté** le jour où la banque a viré, ou après (jamais une date future) : toutes les fiches deviennent **Payées** à cette date, avec le numéro de l'ordre comme référence.
6. Annuler un ordre (avec un motif) libère ses fiches.

<a id="p11"></a>
## P11. Attestations

**Où :** *Paie › Attestations* › **Établir une attestation**.

![Attestations établies : numéro, type, employé, date](../../finance/images/p10-attestations.png)

Trois types : **Attestation de travail**, **Attestation de salaire** (moyenne des derniers mois payés — le nombre de mois est un paramètre — ou salaire de base actuel) et **Certificat de travail** (seulement pour un employé dont la date de sortie est renseignée ; il ne mentionne ni le motif de départ ni aucune appréciation). **Objet** facultatif (ex. dossier de prêt bancaire). **Établir et imprimer** donne un PDF numéroté (`ATT-…`) signé par le signataire paramétré (nom, qualité et civilité *M.* / *Mme*, dans *Paramètres financiers › Paie & CNSS* ; sans civilité le texte porte « Je soussigné(e) »). Le texte est figé à l'émission. 🔒 Un Responsable peut en annuler une.

<a id="p12"></a>
## P12. État de rattrapage de l'assurance perte d'emploi

**Où :** en bas de *Salaires du mois*, **État de rattrapage — assurance perte d'emploi** (lecture seule).

Il liste, par employé et par trimestre, les fiches validées faites **sans** la cotisation d'assurance perte d'emploi, avec la base et les parts salariale et patronale aux taux en vigueur. **Rien n'est créé** : ni fiche, ni écriture. Récupérer la part salariale ou la prendre en charge est une décision de la société.

> **Avant d'agir**, vérifiez avec le comptable les avis de la CNSS reçus pour ces trimestres : la CNSS a peut-être déjà appelé la cotisation, ou non.

<a id="p13"></a>
## P13. Les salaires de décembre 2026

Le taux de la CSS (contribution sociale de solidarité) change au **1er janvier 2027** dans les paramètres (*IRPP & CSS*, voir [F3](07-financial-parameters.md#f3)). L'impôt retenu est celui **en vigueur à la date de paiement** ; la même fiche de décembre donne donc deux nets différents :

- **Payée au plus tard le 31/12/2026** (par *Payer*, ou un ordre exécuté au plus tard le 31/12) : le taux de CSS 2026. Rien de particulier.
- **Payée en janvier 2027** (un ordre exécuté le 05/01/2027, par exemple) : le taux 2027. L'application refuse de payer les fiches telles que validées et affiche **Recalcul requis**, avec le net avant et après (sur la capture de P10 : 1 392,545 → 1 385,534). Un Responsable clique sur **Recalculer à la date de paiement**, valide à nouveau, et l'ordre est préparé à nouveau.

La déclaration mensuelle de **janvier 2027** déclare alors les salaires **payés en janvier** ; elle est à déposer au plus tard le **20/02/2027**. Leur **CNSS** reste dans la déclaration CNSS du **4e trimestre 2026**, à déposer au plus tard le **15/01/2027**, car la CNSS suit la période travaillée, pas la date de paiement. Si la déclaration du 4e trimestre 2026 est déjà déposée quand les fiches sont payées ([P15](#p15)), le recalcul ne change que l'impôt : les fiches restent validées et leurs montants CNSS restent ceux déclarés. L'application ne choisit pas à votre place : décidez la date de paiement avec le comptable.

<a id="p14"></a>
## P14. Verrous : mois déclarés et périodes clôturées

- Une **période clôturée** (clôture mensuelle) bloque toute avance, paie, paiement ou annulation datée dedans ([A6](05-accounting-tax-closing.md#a6)).
- Une **déclaration mensuelle déposée** déclare les salaires **payés** dans ce mois. Une fiche payée dans un mois déclaré ne peut plus être modifiée, recalculée ni annulée, et aucun paiement ne peut être daté dans ce mois. Une fiche de cette période **pas encore payée** reste payable un mois suivant.
- Un **trimestre CNSS déposé** (« Marquer déposée », [P15](#p15)) verrouille les fiches de ses mois : elles ne peuvent plus être modifiées, recalculées en brouillon ni annulées. Une fiche validée de ce trimestre **pas encore payée** reste payable ; si l'impôt à la date de paiement diffère, **Recalculer à la date de paiement** ne recalcule que l'impôt et la fiche reste validée, avec les montants CNSS déclarés.
- Une fiche verrouillée se corrige par une **fiche de régularisation** sur un mois suivant, jamais en la modifiant.
- Les paramètres suivent la même règle : une valeur ne peut pas prendre effet à un jour déclaré ou clôturé, ni avant ([F5](07-financial-parameters.md#f5)).

> **Clôture du mois.** La clôture bloque tant qu'il reste des fiches non validées, ou des employés actifs sans fiche pour le mois ([A6](05-accounting-tax-closing.md#a6)). Les retenues sur salaires (IRPP + CSS), la TFP et le FOPROLOS alimentent la déclaration mensuelle ([A4](05-accounting-tax-closing.md#a4)).

<a id="p15"></a>
## P15. Déclaration CNSS trimestrielle

**Où :** *Paie › Déclaration CNSS*. Finance, Responsable et Administrateur la consultent ; 🔒 **Finance ou Administrateur** la marque déposée.

![La déclaration CNSS du 4e trimestre 2026 : salaire soumis par mois, assurance perte d'emploi, cotisations et formulaire de dépôt](../../finance/images/p15-cnss-declaration.png)

1. Choisissez le **Trimestre** et l'**Année**. Le tableau reprend, par salarié, son **N° CNSS**, le **salaire soumis à la CNSS** de chacun des trois mois et du trimestre, l'**assurance perte d'emploi** (salarié + employeur) et les **cotisations** dues, avec la ligne de total. Sous le tableau : les parts CNSS salariale et patronale, chaque part de perte d'emploi et l'accident du travail, affichées à part. Les cotisations **comprennent l'assurance perte d'emploi**. La date limite vient du paramètre *Échéances déclaratives › Jour limite de la déclaration / paiement CNSS* (le 15 du mois qui suit le trimestre par défaut).
2. Seules les fiches **validées** ou **payées** sont déclarées. Des **alertes** signalent ce qu'il faut régler avant de déposer :
   - un salarié sans **N° CNSS** (à compléter dans sa fiche employé, [P2](#p2)) ;
   - des fiches du trimestre encore **en brouillon** (validez-les, [P5](#p5), ou annulez-les) ;
   - le **numéro d'affiliation employeur** manquant : renseignez-le dans *Paramètres financiers › Paie & CNSS* ([P1](#p1)).
3. **Exporter en Excel** produit les chiffres à reporter sur la déclaration CNSS (en ligne ou papier) ; **Imprimer la déclaration** produit un PDF avec l'en-tête de la société, à archiver. La TFP et le FOPROLOS ne sont pas dans cette déclaration : ils se paient aux impôts avec la déclaration mensuelle ([A4](05-accounting-tax-closing.md#a4)).
4. Une fois la déclaration déposée à la CNSS, saisissez la **Date du dépôt** (après la fin du trimestre, pas après aujourd'hui) et une **référence** facultative, puis **Marquer déposée**. Le bouton reste grisé tant que des fiches du trimestre sont en brouillon. Le dépôt :
   - fige la déclaration telle que déposée : l'écran, le fichier Excel et le PDF (« Déposée le … ») ne changent plus ;
   - **verrouille les fiches du trimestre** ([P14](#p14)) ;
   - archive le **livre de paie** de chaque mois du trimestre pas encore archivé, « arrêté » à la date du dépôt ([P9](#p9)).
5. 🔒 **Annuler le dépôt** (Finance ou Administrateur, avec un motif) n'est possible que pour le **dernier** trimestre déposé, pour déposer une déclaration corrigée. Les fiches sont déverrouillées et les copies archivées à ce dépôt sont retirées. Les deux actions sont écrites dans le journal d'audit.

[← Guide Finance](README.md) · Précédent : [Trésorerie](03-treasury-banking.md) · Suivant : [Comptabilité, fiscalité et clôture](05-accounting-tax-closing.md)
