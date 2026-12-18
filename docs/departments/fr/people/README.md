# Département Personnel : guide utilisateur

[← Tous les départements](../README.md)

**Menu : Personnel** : une seule entrée, **Employés**, avec deux onglets : **Employés** (l'identité de paie de chaque personne) et **Opérateurs** (travailleurs d'atelier). La paie elle-même (avances, fiches mensuelles) se trouve dans **Finance › Charges & paie** et est décrite dans le [guide Finance](../finance/04-expenses-payroll.md).

**Qui :** la **Finance** et le **Responsable** gèrent les employés et la paie. Le **Responsable** et le **Chef d'atelier** gèrent les opérateurs. Le **Responsable** donne un compte de connexion à un opérateur. Les administrateurs peuvent tout faire.

> Les captures proviennent d'une base de démonstration ; l'interface est en français par défaut.

## Employé ou opérateur ?

| | **Employé** | **Opérateur** |
|---|---|---|
| Objet | La paie : salaire, CIN, CNSS, coordonnées bancaires | Le travail : affecté à des opérations sur des machines, voit l'écran d'atelier |
| Qui en a un | Toute personne rémunérée | Les personnes qui travaillent en production |
| Lien | Un employé **peut être lié** à un opérateur | Un opérateur peut avoir un compte de connexion |
| Utilisé par | Paie, avances, comptabilité | Ordres de fabrication, planification, maintenance, qualité, présence |

Les deux fiches sont volontairement séparées : les salaires restent à la Finance, jamais côté atelier. **Les opérateurs ne voient jamais les prix ni les clients.**

---

## 1. Employés

**Où :** *Personnel › Employés › Employés.*

![Employés : matricule, nom, poste, salaire de base, mode de paiement, avances en cours](../../people/images/01-employees.png)

### Ajouter un employé

1. **Nouvel employé**.
2. **Matricule** (généré si vide), **Nom**, **Prénom**, **Poste**.
3. **CIN** (carte d'identité nationale) et **N° CNSS**.
4. **Date d'embauche** : une personne embauchée en cours de mois est payée **au prorata** pour ce mois.
5. **Salaire de base** (TND).
6. **Mode de paiement** (virement, espèces, chèque), **Banque** (liste déroulante des banques gérées) et **RIB** : saisir le RIB choisit la banque d'après ses deux premiers chiffres, et un avertissement s'affiche s'ils ne correspondent pas.
7. **Régime horaire** (défaut société, 48 h, 40 h ou temps partiel).
8. **Situation familiale** : chef de famille, parents à charge et une ligne par enfant ; ils modifient le calcul de l'impôt sur le revenu (IRPP).
9. **Opérateur lié** : liez l'employé à un opérateur d'atelier, s'il en est un.
10. **Actif**. **Enregistrer**.

La fiche complète (pièce d'identité, contrat, catégorie, centre de coût, sortie) est décrite dans le guide Finance, [P2](../finance/04-expenses-payroll.md#p2). 🔒 Créer ou modifier un employé est réservé au Responsable ou à l'Admin.

![Nouvel employé](../../people/images/02-new-employee.png)

### Importer depuis les opérateurs

**Importer depuis les opérateurs** crée un employé pour chaque **opérateur actif qui n'en a pas encore**. Le salaire reste à renseigner (« renseignez leur salaire de base »). Faites-le une fois au départ, puis vérifiez chaque salaire.

> Chaque employé actif a besoin d'un **salaire de base** avant la première paie ; sinon la clôture du mois avertit des fiches manquantes ([guide Finance](../finance/05-accounting-tax-closing.md#a6)).

La liste montre aussi les **avances en cours** de chaque employé.

---

## 2. Opérateurs

**Où :** *Personnel › Employés › Opérateurs* (aussi accessible depuis *Production*).

![Opérateurs : nom, spécialité, rôle, téléphone, taux, statut](../../people/images/03-operators.png)

### Ajouter un opérateur

1. **Nouvel opérateur** : **Nom**, **Prénom**, **Spécialité** (soudeur, plieur, peintre…), **Rôle**, téléphone, e-mail.
2. **Type de taux** : *Horaire* ou *À la pièce*, et le **taux**. Le taux alimente le **coût de main-d'œuvre** des ordres de fabrication.
3. **Statut** : **Actif**, **Inactif**, **Congé** ou **Retraité**. Seuls les opérateurs actifs peuvent être affectés.
4. **Enregistrer**.

Cliquez un opérateur pour le modifier : le panneau montre aussi les **opérations qui lui sont affectées** et son **compte de connexion**.

![Un opérateur : fiche, opérations affectées, compte utilisateur](../../people/images/04-operator-detail.png)

### Donner un identifiant de connexion à un opérateur

🔒 **Responsable uniquement.** Dans le panneau de l'opérateur, créez le **compte utilisateur** (rôle *Opérateur*). Si vous ne choisissez pas de PIN, le serveur en génère un (seul un Administrateur peut le choisir). L'**identifiant** par défaut est l'initiale suivie du nom, en lettres latines. Le compte est **lié** à l'opérateur, de sorte que la personne ne voit que **ses propres opérations** sur l'écran d'atelier ([guide Atelier](../operator/README.md)). **Désactiver** supprime l'accès.

---

## 3. Présence (équipes)

Quand une personne se connecte, SOFEM enregistre le **début de son équipe** (première connexion du jour, une seule fois). Pendant le travail, l'écran envoie un **signal de présence** régulier, pour que SOFEM sache que la personne est toujours là. **Terminer mon shift** sur l'écran d'atelier clôt l'équipe.

Le **Chef d'atelier** et le **Responsable** consultent la **présence d'un jour donné** et les **indicateurs de discipline** (ponctualité, taux de présence, durée moyenne) sur les 30 derniers jours. Chacun consulte son propre historique.

---

## 4. La paie en bref

Le cycle du mois est dans le guide Finance : **préparer le mois** (une fiche brouillon par employé actif) → **modifier** heures supplémentaires, primes, indemnités, absences → **valider** (Responsable) → **payer**. Les avances sur salaire sont payées immédiatement et déduites automatiquement des prochaines fiches. L'IRPP et la CSS sont calculés automatiquement à partir du barème annuel ; la CNSS salarié et patronale, comme tous les taux, sont des paramètres financiers datés (**Paramètres financiers**). La fiche employé (contrat, enfants, régime horaire 40 h / 48 h, banque et RIB) est décrite en [P2](../finance/04-expenses-payroll.md#p2).

[Ouvrir le guide de la paie (Finance)](../finance/04-expenses-payroll.md)

---

## Référence rapide

| Action | Finance | Responsable | Chef d'atelier |
|---|:--:|:--:|:--:|
| Fiches employés, paie | ✔ | ✔ | |
| Importer des employés depuis les opérateurs | ✔ | ✔ | |
| Créer / modifier un opérateur | | ✔ | ✔ |
| Donner un identifiant à un opérateur | | ✔ | |
| Consulter la présence | | ✔ | ✔ |

[← Tous les départements](../README.md)
