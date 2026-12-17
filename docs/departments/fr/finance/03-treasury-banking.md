# 3. Trésorerie : caisses, comptes bancaires et rapprochement

[← Guide Finance](README.md) · Précédent : [Fournisseurs](02-supplier-payables.md) · Suivant : [Charges et paie](04-expenses-payroll.md)

Menu : **Finance › Banque & caisse**, trois onglets : **Comptes et caisse** (comptes, journaux, virements, arrêtés de caisse, rapprochement), **Trésorerie** (graphiques de flux et registres des chèques et des espèces), **Chèques et traites** (impression sur le formulaire de la banque).

Rôles : la Finance et le Responsable consultent et enregistrent. 🔒 Créer ou modifier un compte, annuler un mouvement manuel : Responsable. 🔒 Verrouiller une période : Administrateur.

## Comment fonctionne le journal de trésorerie

Le **journal de chaque compte** (`mouvements_tresorerie`) est **en ajout seul**. La plupart des mouvements sont **dérivés de documents** déjà saisis : vous ne saisissez jamais un paiement deux fois.

| Document source | Mouvement | Apparaît quand |
|---|---|---|
| Virement / espèces client | entrée d'argent | le jour du paiement |
| Chèque / traite client | entrée d'argent | à l'encaissement (**Encaissé**) ; un impayé ultérieur est extourné |
| Remboursement client | sortie d'argent | le jour même |
| Virement / espèces fournisseur | sortie d'argent | le jour du paiement |
| Notre chèque / traite | sortie d'argent | quand la banque le **débite** |
| Charge payée, avance sur salaire, salaire payé | sortie d'argent | le jour du paiement |
| Retenue à la source | aucun | elle se paie avec la déclaration, pas depuis la banque |

Un document annulé par la suite reçoit une **ligne d'extourne** (contre-passation), jamais une suppression. Le solde d'un compte est :

> **solde d'ouverture + mouvements datés à partir de la date d'ouverture**

Réglez donc le solde d'ouverture sur le **solde réel le jour où vous commencez à utiliser SOFEM** ; les paiements plus anciens restent hors du solde.

![Comptes et caisses avec soldes et nombre de mouvements à rapprocher](../../finance/images/t01-accounts.png)

---

<a id="t1"></a>
## T1. Ouvrir un compte bancaire ou une caisse

**Qui :** 🔒 Responsable. **Où :** *Comptes et caisse*, bouton **Nouveau compte** (réservé aux Responsables).

![Nouveau compte](../../finance/images/t10-new-account.png)

1. **Code** et **Nom** (ex. `BQ1`, « BIAT, compte courant »).
2. **Type** : *Banque* ou *Caisse*. Pour une banque, choisissez la **Banque** (utilisez *Nouvelle banque* pour l'ajouter) et éventuellement le **RIB**.
3. **Solde d'ouverture** et **Date d'ouverture** : le solde réel à cette date.
4. Cochez **Compte par défaut de son type** si les paiements saisis sans choix de compte doivent aller là.
5. **Enregistrer**.

Vous pouvez avoir plusieurs caisses et banques. Chaque écran de paiement (client, fournisseur, charge, salaire) permet de choisir le compte par lequel l'argent passe ; sinon le compte par défaut du type est utilisé. Un paiement imputé au mauvais compte peut être déplacé depuis le journal tant qu'il n'est pas rapproché.

---

<a id="t2"></a>
## T2. Lire le journal d'un compte

Cliquez un compte dans la liste. Le panneau affiche le **solde actuel**, l'ouverture et le nombre de mouvements **non rapprochés**.

![Journal d'un compte : soldes d'ouverture et de clôture, entrées et sorties, origine de chaque ligne](../../finance/images/t02-account-journal.png)

- Choisissez la **période** (Du / Au) ; l'écran donne le solde d'ouverture, le total des entrées, le total des sorties et le solde de clôture.
- Chaque ligne montre la date, le libellé et son origine (« Règlement client VIREMENT », « Frais bancaires »), le tiers, la référence, les montants entrée/sortie et un indicateur **Rapproché**.
- Filtrez par état de rapprochement ou par sens. **Exporter (CSV)** produit un journal de banque/caisse pour Excel (points-virgules, virgules décimales).

L'onglet **Trésorerie** donne la vue globale : encaissements, décaissements, solde net, engagements fournisseurs en attente, un graphique sur 30/90 jours et les registres des chèques et des espèces.

![Flux de trésorerie](../../finance/images/t05-treasury.png)

---

<a id="t3"></a>
## T3. Virement entre comptes

**Qui :** Finance, Responsable. **Où :** *Comptes et caisse › Virement / versement*, ou l'onglet *Virements internes* pour l'historique.

À utiliser pour **verser des espèces en banque**, un retrait d'espèces, ou un virement entre deux banques.

![Nouveau virement](../../finance/images/t03-transfer.png)

1. **De** (compte source) et **Vers** (compte destinataire). L'écran indique la nature : *Versement espèces → banque*, *Retrait* ou *Virement*.
2. Montant, date, référence (ex. le numéro du bordereau de versement), libellé facultatif.
3. **Enregistrer le virement** (`VI-2026-001`).

Une **caisse ne peut pas devenir négative** : le virement est refusé s'il y conduit. Annuler un virement écrit les mouvements d'extourne.

![Historique des virements internes](../../finance/images/t04-internal-transfers.png)

---

<a id="t4"></a>
## T4. Compter la caisse

**Qui :** Finance, Responsable. **Où :** cliquez une **caisse** (type *Caisse*), onglet **Arrêtés de caisse**.

![Arrêté de caisse : billetage, théorique contre compté, écart et sa justification](../../finance/images/t08-cash-count.png)

1. L'écran affiche le **solde théorique** (solde comptable du jour).
2. Saisissez le **comptage par coupure** (50, 20, 10, 5, 2, 1 DT, 0,5, 0,2, 0,1, 0,05), ou tapez directement le **total compté**.
3. Si compté ≠ théorique, une **justification est obligatoire**.
4. Cliquez **Arrêter la caisse**.

L'écart est **inscrit au journal comme « écart de caisse »** et l'arrêté est numéroté `AC-…` (ici : théorique 2 000,000, compté 1 998,000, écart −2,000, « monnaie rendue en trop »). Comptez régulièrement : la clôture mensuelle signale les caisses **sans arrêté dans le mois** ([A6](05-accounting-tax-closing.md#a6)).

![Détails du compte : code, type, banque, date d'ouverture ; seul un Responsable ou un Administrateur peut modifier un compte](../../finance/images/t09-account-info.png)

---

<a id="t5"></a>
## T5. Rapprochement bancaire

Objectif : vérifier que ce que dit la banque correspond à ce que SOFEM a enregistré. **Où :** cliquez un **compte bancaire**, onglet **Rapprochement bancaire**.

![Importer un relevé ; lignes du relevé sans mouvement à gauche, mouvements pas encore vus par la banque à droite](../../finance/images/t07-bank-reconciliation.png)

1. **Importez le relevé** : choisissez le fichier CSV, ou collez les lignes. Deux dispositions sont acceptées : `date;libellé;montant` (− débit, + crédit) ou `date;libellé;débit;crédit`. Dates françaises (`14/12/2026`) ou ISO, et virgules décimales sont acceptées. Réimporter le même relevé est sans danger : les doublons sont ignorés.
2. Cliquez **Importer et rapprocher**. SOFEM **rapproche automatiquement** chaque ligne du relevé avec un mouvement du même compte, même sens, même montant, à **±7 jours**. Les mouvements rapprochés passent à *Rapproché*.
3. Regardez les deux listes qui restent :
   - **Lignes du relevé sans mouvement** : la banque l'a, SOFEM non. Si c'est une opération sans document (frais bancaires, agios, intérêts), créez le mouvement depuis la ligne ([T6](#t6)) ; si c'est un paiement oublié, saisissez-le sur son écran habituel.
   - **Mouvements pas encore vus sur le relevé** : SOFEM l'a, la banque non (chèque pas encore débité, versement en transit). Attendez, ou rapprochez manuellement si les montants diffèrent (arrondi, retenue).
4. Pour rapprocher à la main, sélectionnez la ligne du relevé et le mouvement, puis validez. Vous pouvez aussi **Marquer rapproché** un mouvement isolé depuis le journal.

Le compteur « non rapprochés » de chaque compte retombe à zéro quand tout est rapproché.

---

<a id="t6"></a>
## T6. Frais bancaires et autres mouvements manuels

Pour les mouvements d'argent **sans document client ou fournisseur** : frais bancaires, agios, intérêts, apport du gérant, caisse retrouvée.

**Où :** le journal du compte, bouton **Nouveau mouvement** ; ou, depuis une ligne du relevé en rapprochement, l'action « créer le mouvement ».

1. Choisissez le compte, la date, le sens (**Entrée**/**Sortie**), le montant et une **catégorie** (ex. *Frais bancaires*, *Apport*).
2. Libellé et éventuellement tiers et référence.

Seuls les mouvements **manuels** peuvent être annulés ici (avec un motif, 🔒 Responsable). Un paiement s'annule sur son propre écran (encaissement, règlement, charge…), jamais depuis le journal.

---

<a id="t7"></a>
## T7. Imprimer un chèque ou une traite

**Où :** *Banque & caisse › Chèques et traites*. **Qui :** Finance, Responsable.

![Chèques et traites à imprimer, gabarit du formulaire et calibrage](../../finance/images/t06-effects-print.png)

**La liste en haut** montre les chèques et traites émis aux fournisseurs et non encore débités. Cliquez **Préparer** sur l'un d'eux : son bénéficiaire, son numéro, son échéance et son montant remplissent le formulaire en dessous.

1. Choisissez **Chèque** ou **Lettre de change (traite)** et le **gabarit** de votre banque.
2. Vérifiez **Montant**, **À l'ordre de**, **Lieu** et **Date**.
3. **Aperçu PDF** pour prévisualiser ; **Imprimer** pour imprimer. Imprimez à **100 %** (« sans réduire ni ajuster à la page »). L'impression est consignée dans l'historique, sauf s'il s'agit d'un simple aperçu.

**Calibrage (première fois pour chaque imprimante).** Les imprimantes n'entraînent jamais un formulaire exactement au même endroit. Imprimez la **Feuille de calibrage** sur papier ordinaire (une grille millimétrée avec les cadres des champs), posez-la sur un vrai chèque et notez le décalage. 🔒 Un Administrateur ajuste le gabarit (la position de chaque champ en millimètres depuis le coin supérieur gauche, et le décalage global) dans les paramètres de modèles. Le formulaire peut être imprimé sur une page à sa taille, ou en haut à gauche d'une feuille A4.

---

<a id="t8"></a>
## T8. Prévoir les entrées et sorties d'argent

Les prévisions d'**échéancier** se trouvent dans l'ancienne interface d'administration (`/admin` › *Comptes & Caisse › Échéancier*, API `GET /api/tresorerie/echeancier?jours=`) ; la nouvelle interface montre l'échéancier fournisseurs et les engagements en attente dans l'onglet Trésorerie. Il liste, semaine par semaine :

- **Entrées attendues** : factures clients restant à payer et chèques/traites clients non encore encaissés (y compris les lignes d'échéanciers).
- **Sorties attendues** : factures fournisseurs par échéance, nos chèques/traites non encore débités, charges approuvées non payées, salaires non payés.
- Un **solde prévisionnel** à partir du total d'aujourd'hui.

Utilisez-le avant les gros paiements et en fin de mois pour voir si la trésorerie couvre ce qui est dû.

---

## Verrouiller une période

🔒 **Administrateur.** En bas de *Comptes et caisse*, le panneau **Période clôturée** (« Clôturer jusqu'au », puis **Clôturer** et **Confirmer la clôture** ; **Rouvrir** retire le verrou). Fixer une date refuse toute facture, avoir, livraison, paiement, facture fournisseur, virement, arrêté de caisse ou mouvement daté **à cette date ou avant**. La clôture mensuelle pose ce verrou pour vous ([A6](05-accounting-tax-closing.md#a6)) ; pour corriger quelque chose dans un mois verrouillé, un Administrateur doit rouvrir le dernier mois clôturé.

---

## Référence rapide : trésorerie

| Action | Finance | Responsable | Admin |
|---|:--:|:--:|:--:|
| Lire journaux, soldes, prévisions | ✔ | ✔ | ✔ |
| Virement interne, arrêté de caisse, import de relevé, rapprochement | ✔ | ✔ | ✔ |
| Créer / modifier un compte, mouvement manuel, l'annuler | | ✔ | ✔ |
| Imprimer chèques et traites | ✔ | ✔ | ✔ |
| Modifier les gabarits chèques/traites | | | ✔ |
| Verrouiller une période | | | ✔ |

[← Guide Finance](README.md) · Précédent : [Fournisseurs](02-supplier-payables.md) · Suivant : [Charges et paie](04-expenses-payroll.md)
