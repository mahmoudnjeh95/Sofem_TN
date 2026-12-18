# 6. Rôles, approbations, contrôles et dépannage

[← Guide Finance](README.md) · Précédent : [Comptabilité, fiscalité et clôture](05-accounting-tax-closing.md) · Suivant : [Paramètres financiers](07-financial-parameters.md)

## Qui peut faire quoi en Finance

Les rôles qui travaillent dans le module finance sont **Finance**, **Responsable** et **Administrateur**. Quelques autres rôles interviennent en périphérie.

| Capacité | Finance | Responsable | Admin | Autres |
|---|:--:|:--:|:--:|---|
| Devis, commandes, factures, avoirs, clients, tarification | ✔ | ✔ | ✔ | |
| Enregistrer paiements clients, échéanciers, retenues, remboursements, relances | ✔ | ✔ | ✔ | |
| Annuler un avoir, un remboursement ou un abandon | | ✔ | ✔ | |
| **Abandonner** un solde | | ✔ | ✔ | |
| Supprimer un client ; forcer une livraison au-delà du plafond de crédit | | ✔ | ✔ | |
| Enregistrer et payer les factures fournisseurs | ✔ | ✔ | ✔ | Le chef magasin les consulte |
| Annuler un règlement ou un avoir fournisseur | | ✔ | ✔ | |
| Banque et caisse : enregistrer, virer, compter, importer, rapprocher | ✔ | ✔ | ✔ | |
| Créer ou modifier un compte bancaire / une caisse ; mouvement manuel | | ✔ | ✔ | |
| Imprimer chèques et traites | ✔ | ✔ | ✔ | |
| **Saisir** une charge | ✔ | ✔ | ✔ | Superviseur, chef d'atelier, chef magasin |
| **Approuver / refuser / annuler** une charge | | ✔ | ✔ | |
| Payer une charge | ✔ | ✔ | ✔ | |
| Paie : préparer, modifier, payer | ✔ | ✔ | ✔ | |
| Paie : **valider**, annuler une fiche | | ✔ | ✔ | |
| Comptabilité, immobilisations, déclaration (lecture, export) | ✔ | ✔ | ✔ | |
| **Déposer** une déclaration (marquer déposée) | | ✔ | ✔ | |
| Annuler le dépôt de la dernière déclaration | | | ✔ | |
| E-factures : exporter, marquer soumises | ✔ | ✔ | ✔ | |
| Certificat e-facture et connexion TTN | | | ✔ | |
| **Clôturer** un mois | | ✔ | ✔ | |
| Forcer une clôture malgré des points bloquants ; **rouvrir** le dernier mois | | | ✔ | |
| Verrouiller / déverrouiller une période (trésorerie) | | | ✔ | |
| Gabarits d'impression des chèques / traites | | | ✔ | |
| Paramètres de la société, taux, seuils | | | ✔ | |
| Plafonds d'approbation par rôle | | | ✔ | |
| Approuver un document en attente | ✔ (dans son plafond) | ✔ | ✔ | Superviseur |

> **Deux verrous.** Toute requête doit passer **les deux** : une **politique d'accès** (quels rôles peuvent appeler quel domaine, un tableau unique et relisible) et le **contrôle de l'action elle-même** (par exemple « seul un Responsable peut approuver »). Un rôle absent du tableau est refusé même sur un écran qu'il voit. Un Administrateur est autorisé partout. L'accès exact de chaque rôle à chaque point d'entrée est listé dans `docs/ACCESS_MATRIX.md`.

---

<a id="approvals"></a>
## Approbations : documents au-dessus du plafond d'un rôle

Un Administrateur peut fixer, pour un rôle et un type de document, un **montant maximum** que le rôle peut valider seul. Types pouvant porter un plafond : **demandes d'achat (DA)**, **bons de commande (BC)**, **factures de vente**, **échéanciers** et **paiements clients**. Aucun plafond configuré signifie **aucune limite**. Les administrateurs ne sont jamais limités. Les plafonds se règlent dans l'ancienne interface d'administration (*Paramètres*).

**Que se passe-t-il quand un utilisateur Finance dépasse le plafond.** Dans l'exemple ci-dessous, la Finance peut émettre des factures jusqu'à 3 000 TND ; la facture en brouillon est de 5 356 TND TTC.

1. L'utilisateur clique **Émettre la facture** et confirme la date. Le système **n'émet pas** la facture. Il répond **« Approbation requise — votre demande a été soumise à un responsable »** et enregistre une *demande d'approbation en attente*.

   ![La Finance tente d'émettre une facture de 5 356 TND : approbation requise](../../finance/images/c23-invoice-needs-approval.png)

2. Un Responsable (ou un Superviseur, ou la Finance dans son propre plafond) ouvre **Ma journée › Approbations**. L'onglet **En attente** liste la demande : document, type, action, montant, demandeur, date.

   ![Approbations en attente](../../finance/images/a12-approvals.png)

3. Cliquez la demande : son détail indique qui l'a faite et pourquoi, avec **Ouvrir le document**, **Approuver** et **Refuser**. L'approbateur doit lui-même être **dans son propre plafond** pour ce montant (un Administrateur l'est toujours).

   ![Une demande d'approbation : ouvrir le document, approuver ou refuser](../../finance/images/a12b-approvals-detail.png)

4. Après **Approuver**, le demandeur **retente l'action** (Émettre la facture à nouveau). L'approbation est **consommée** : elle autorise cette action **une seule fois**.

Les onglets **Historique** et **Toutes** conservent la trace de qui a approuvé ou refusé quoi.

---

## Contrôles qui protègent la comptabilité

| Contrôle | Ce qu'il fait |
|---|---|
| **Pas de modification après émission** | Une facture, un avoir, un paiement ou une écriture émis se corrigent par un nouveau document (avoir, extourne, annulation avec motif), jamais en les altérant. |
| **Motifs obligatoires** | Annuler, refuser une charge, abandonner une créance, rouvrir un mois, un écart de caisse : un motif est exigé. |
| **Numérotation chronologique des factures** | Une facture ne peut pas être datée avant la dernière facture émise de la série ; une facture numérotée n'est jamais supprimée. |
| **Verrou de période** | Après la clôture d'un mois, rien de daté dedans ne peut être créé, modifié ou annulé. |
| **Piste d'audit** | Chaque action est enregistrée : qui, quand, depuis quelle adresse, ce qui a changé. Les administrateurs la lisent dans *Administration › Activité* ; chaque document garde aussi son historique (voir l'« Historique » de la facture). |
| **Plafonds de montant et approbations** | Voir ci-dessus. |
| **Contrôles de doublon** | Le même numéro de chèque pour le même client et la même banque est refusé sauf confirmation. Une facture fournisseur est créée une fois par réception. Les charges récurrentes sont générées une fois par mois. |
| **Plafond de crédit** | Les livraisons de stock au-delà du plafond de crédit d'un client sont refusées sauf si un Responsable les force (tracé). |
| **Une caisse ne peut pas être négative** | Les virements depuis une caisse sont refusés au-delà de son solde. |
| **Clés de signature jamais affichées** | La clé privée du certificat e-facture et le mot de passe TTN ne sont jamais affichés. |

---

## Dépannage : messages que vous rencontrerez

| Message (abrégé) | Où | Pourquoi | Que faire |
|---|---|---|---|
| « la numérotation doit rester chronologique… choisissez une date au … ou après » | Émission d'une facture | Sa date est antérieure à la dernière facture émise | Émettre avec la date du jour ou la date indiquée ; émettre les factures dans l'ordre des dates |
| « impossible d'affecter un paiement à une facture brouillon » | Enregistrement d'un paiement | La facture est encore en brouillon (`PROV-`) | Émettre d'abord la facture, puis enregistrer le paiement |
| « déjà couverts par un paiement en attente d'encaissement… ne peut pas être affecté une seconde fois » | Panneau de paiement | Un chèque/une traite couvre déjà ce montant | Marquer l'effet **Encaissé** à son encaissement, ou l'annuler, au lieu de payer deux fois |
| « Le total affecté dépasse le montant » | Nouvel encaissement | Vous avez affecté plus que le paiement | Baisser les montants **Affecté** ; l'excédent serait une avance |
| « Avoir impossible sur une facture brouillon ou annulée » | Avoir | Seules les factures émises peuvent être créditées | Émettre la facture, ou annuler le brouillon |
| « Facture introuvable, brouillon ou annulée » | Abandon | Idem : seulement une facture émise et ouverte | Choisir une facture émise ayant un solde |
| « Approbation requise — votre demande a été soumise à un responsable » | Émission, paiement… | Le montant dépasse le plafond de votre rôle | Demander à un Responsable d'approuver dans **Approbations**, puis réessayer |
| « Cette charge n'attend pas d'approbation » | Approbation d'une charge | Elle est déjà approuvée (montant sous le seuil, ou saisie par un Responsable) | Passer directement à **Payer** |
| « Ligne 2 : montant invalide » | Règlement fournisseur | Une ligne de moyen n'a pas de montant (un chèque ou un virement exige un montant ; seule la retenue est calculée) | Saisir le montant de chaque ligne de moyen |
| « Seul un mouvement manuel s'annule ici » | Journal de trésorerie | Vous avez tenté d'annuler un mouvement issu d'un document | Annuler le document lui-même (règlement, charge, salaire…) |
| « …dans la période clôturée jusqu'au JJ/MM/AAAA » | Tout document | Sa date est dans un mois clos | Utiliser une date postérieure au verrou, ou demander à un Administrateur de rouvrir le dernier mois clôturé |
| « On ne clôture qu'un mois terminé » | Clôture mensuelle | Le mois n'est pas fini | Clôturer après le dernier jour du mois |
| Bouton de clôture inactif / « Corrigez les points bloquants » | Clôture mensuelle | Un contrôle bloquant est rouge | Le corriger (brouillons, charges à approuver, fiches non validées, employés sans fiche). Seul un Administrateur peut forcer |
| « Matricule fiscal … invalide : format attendu 1234567A/A/M/000 » | Clients, E-Facture | Matricule qui n'est pas 7 chiffres + lettre + `/A/M/000` | Corriger le matricule ; pour celui de la société, un Administrateur le modifie dans *Paramètres › Informations société* |
| Documents e-facture « bloqués » | E-Facture | Donnée exigée par la TTN manquante ou invalide (matricule, adresse…) | Ouvrir la raison affichée sur le document et la corriger à la source |
| Un chèque apparaît deux fois dans les encaissements | Encaissements | Le même chèque a été saisi deux fois | Annuler le doublon avec un motif, ne jamais le supprimer |
| Une facture reste « En règlement » | Liste des factures | Elle est couverte par un échéancier | Encaisser chaque échéance (« Encaisser ») dans le plan |
| La caisse montre un écart négatif au comptage | Arrêté de caisse | Compté < solde théorique | Saisir la justification ; l'écart est inscrit comme *écart de caisse* |
| Ligne de relevé non rapprochée | Rapprochement | Aucun mouvement de même montant, même sens et date à ±7 jours (ex. chèque pas encore débité) | Attendre, rapprocher manuellement, ou créer le mouvement depuis la ligne |

---

## Paramètres dont dépend la Finance

Les informations de la société, les plafonds d'approbation et le délai d'inactivité sont modifiés par un **Administrateur** dans *Administration › Paramétrage › Paramètres*. Tous les taux, taxes, seuils et valeurs de paie sont des **paramètres financiers datés**, modifiés par la Finance ou un Administrateur dans **Comptabilité & fiscalité › Paramètres financiers** ([07](07-financial-parameters.md)) ; l'ancienne page des paramètres les affiche en lecture seule.

![Paramètres : informations société et taxes](../../finance/images/a13-settings.png)

| Paramètre | Défaut | Où | Utilisé pour |
|---|---|---|---|
| Matricule fiscal de la société | à renseigner | Paramètres | En-tête des factures, e-factures |
| TVA, FODEC, droit de timbre | 19 %, 1 %, 1,000 TND | Paramètres financiers | Factures, devis |
| Taux / seuil de retenue client | 1 % / 1 000 TND | Paramètres financiers | Clients qui retiennent à la source |
| Taux / seuil de retenue fournisseur | 1 % / 1 000 TND | Paramètres financiers | Règlements fournisseurs |
| Espèces à un fournisseur, confirmation à partir de | 5 000 TND | Paramètres financiers | Règlement fournisseur |
| Seuil d'approbation des charges | 500 TND TTC | Paramètres financiers | Charges |
| CNSS, barème IRPP, CSS, TFP, FOPROLOS, SMIG (40 h / 48 h), heures sup. | valeurs datées, voir les onglets | Paramètres financiers | Paie |
| Plafonds d'approbation par rôle et type de document | aucun | Paramètres | Approbations |
| Délai d'inactivité de la session | valeur de la société | Paramètres | Déconnexion automatique |

[← Guide Finance](README.md) · Précédent : [Comptabilité, fiscalité et clôture](05-accounting-tax-closing.md) · Suivant : [Paramètres financiers](07-financial-parameters.md)
