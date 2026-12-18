# 4. Charges et paie

[← Guide Finance](README.md) · Précédent : [Trésorerie](03-treasury-banking.md) · Suivant : [Comptabilité, fiscalité et clôture](05-accounting-tax-closing.md)

Menu : **Finance › Charges & paie**, deux onglets : **Charges** (dépenses) et **Paie**. Les employés se gèrent depuis **Personnel › Employés** (ou **Gérer les employés** dans l'onglet Paie).

Rôles :

| | Saisir | Approuver / refuser / annuler | Payer | Paie |
|---|:--:|:--:|:--:|:--:|
| Finance | ✔ | | ✔ | préparer, modifier, payer |
| Responsable / Admin | ✔ | ✔ | ✔ | + valider, annuler une fiche |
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

La paie est un cycle simplifié, mois par mois :

```
Employé ─► (avance, payée immédiatement) ─┐
                                           ▼
   Préparer le mois ─► Modifier les brouillons ─► Valider ─► Payer ─► trésorerie + comptabilité
```

<a id="p1"></a>
## P1. Ajouter un employé

**Où :** *Personnel › Employés › Nouvel employé* (ou *Paie › Gérer les employés*).

![Employés](../../finance/images/p03-employees.png)

Champs : matricule, nom, poste, **CIN**, **numéro CNSS**, **date d'embauche**, **salaire de base**, mode de paiement (virement, espèces, chèque), **RIB**, **chef de famille** et **nombre d'enfants** (ces deux-là modifient le calcul de l'impôt sur le revenu), et si l'employé est actif.

**Opérateurs d'atelier :** **Importer depuis les opérateurs** crée un employé pour chaque opérateur actif qui n'en a pas encore, avec le salaire de base à renseigner. Un employé peut être lié à un opérateur.

Avant la première paie, chaque employé actif a besoin d'un salaire de base. Un employé embauché en cours de mois est payé **au prorata** ; aucun employé embauché après le mois n'est préparé.

<a id="p2"></a>
## P2. Avance sur salaire

**Où :** *Paie › Avances › Nouvelle avance*.

![Avances](../../finance/images/p02-advances.png)

Choisissez l'employé, le **montant**, la date, le mode (espèces depuis une caisse ou une banque) et des notes. L'avance (`AVS-…`) est **payée immédiatement** et sort de la trésorerie à cette date. Elle est **déduite automatiquement des prochaines fiches, la plus ancienne d'abord** ; une avance partiellement déduite garde son reste pour le mois suivant. Dans une fiche en brouillon, le montant déduit ne peut pas dépasser les avances en cours.

Une avance pas encore déduite peut être annulée (avec un motif). Une fois déduite, annulez d'abord la fiche de salaire.

<a id="p3"></a>
## P3. Faire la paie du mois

**Où :** *Paie › Salaires du mois*.

![Paie : totaux du mois et fiches en brouillon](../../finance/images/p01-payroll.png)

**1. Préparer.** Choisissez le **Mois** et cliquez **Préparer le mois**. Une **fiche en brouillon** est créée pour chaque employé actif qui n'en a pas ce mois-ci ; les avances en cours sont déduites. Les tuiles montrent le brut du mois, la CNSS, l'IRPP, les avances déduites, le net à payer, la **CNSS patronale** et le **coût total employeur**.

**2. Modifier les brouillons.** Dans le tableau des brouillons, vous pouvez saisir, par employé : **heures supplémentaires**, **primes**, **indemnités**, **absences**, autres retenues, et ajuster l'avance déduite ou le salaire de base. Cliquez **Enregistrer les modifications**.

Calcul d'une fiche :

```
brut          = base + heures sup + primes + indemnités − absences
CNSS salarié  = brut × 9,18 %            (Paramètres › Paie)
net           = brut − CNSS − IRPP − autres retenues − avances
CNSS patronale = brut × 16,57 %          (coût pour la société, non versé à l'employé)
```

**L'IRPP et la CSS sont calculés automatiquement** à partir du barème annuel, après un abattement de 10 % de frais professionnels et les déductions familiales (chef de famille, enfants). Pour le remplacer sur une fiche, saisissez l'IRPP à la main : la fiche est alors marquée manuelle. Les charges patronales (CNSS, accident du travail, TFP, FOPROLOS) sont des paramètres de la société en % du brut.

**3. Valider.** 🔒 **Responsable / Admin** : **Valider les brouillons**. Les fiches validées **ne sont plus modifiables** et leurs avances sont enregistrées comme déduites.

**4. Payer.** **Payer les fiches validées** : choisissez le mode propre à chaque employé ou un mode unique pour tous, et le compte. Le paiement va en trésorerie et la fiche devient **Payée**. Les fiches de paie sont disponibles en **PDF**.

![La vue du Responsable ajoute « Valider les brouillons »](../../finance/images/p05-payroll-manager.png)

**Annuler.** 🔒 Un Responsable peut **annuler une fiche** (« Annuler la fiche ») : une fiche payée est **extournée en trésorerie** et ses avances redeviennent à déduire.

> **Clôture du mois.** La clôture est bloquée tant qu'il y a des fiches non validées, ou des employés actifs sans fiche pour le mois ([A6](05-accounting-tax-closing.md#a6)). Les retenues sur salaires (IRPP + CSS), la TFP et le FOPROLOS alimentent la déclaration fiscale mensuelle ([A4](05-accounting-tax-closing.md#a4)).

<a id="p4"></a>
## P4. Déclaration CNSS trimestrielle

**Où :** *Paie › Déclaration CNSS*. 🔒 Finance, Responsable, Administrateur.

Choisissez le **Trimestre** et l'**Année**. Le tableau reprend, par salarié, son **N° CNSS**, le **brut de chacun des trois mois**, le **brut du trimestre** et les **cotisations** (part salariale, part patronale, accident du travail), avec la ligne de total. La date limite est affichée : **à déposer et payer au plus tard le 15 du mois qui suit le trimestre** (15 avril, 15 juillet, 15 octobre, 15 janvier).

Seules les fiches **validées** ou **payées** sont déclarées. Des **alertes** signalent ce qu'il faut régler avant de déposer :

- un salarié sans **N° CNSS** (à compléter dans sa fiche employé) ;
- des fiches du trimestre encore **en brouillon** (validez-les, [P3](#p3)) ;
- le **numéro d'affiliation employeur** manquant : renseignez-le une fois dans *Paramétrage › Paramètres › Paie*.

**Exporter en Excel** produit un récapitulatif à reporter sur votre déclaration CNSS (en ligne ou papier) ; **Imprimer la déclaration** produit un PDF avec l'en-tête de la société (raison sociale, matricule fiscal, n° employeur) à archiver. La TFP et le FOPROLOS ne sont pas dans cette déclaration : ils se paient aux impôts avec la déclaration mensuelle ([A4](05-accounting-tax-closing.md#a4)).

[← Guide Finance](README.md) · Précédent : [Trésorerie](03-treasury-banking.md) · Suivant : [Comptabilité, fiscalité et clôture](05-accounting-tax-closing.md)
