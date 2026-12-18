# Accueil, Ma journée et Pilotage : guide utilisateur

[← Tous les départements](../README.md)

Le haut du menu est commun à tous les rôles de bureau : **Tableau de bord**, **Ma journée** (*Mon espace*, *Approbations*, *Calendrier*) et **Pilotage** (*Monitoring*, *Analyses*, *Rapports*). Ce que chaque rôle y voit dépend de ses droits (la Finance voit les tuiles d'argent, un chef d'atelier voit la production).

> Les captures proviennent d'une base de démonstration, connecté en Responsable. L'interface est en français par défaut.

## S'orienter

- **Groupes du menu** à gauche : *Ventes*, *Production*, *Achats*, *Stock*, *Finance*, *Personnel*, *Administration*. Cliquez un groupe pour le replier ou l'ouvrir. Une ligne avec plusieurs **onglets** (par exemple *Comptes clients*) ouvre son premier onglet ; les onglets sont en haut de la page.
- **Badges** sur les lignes du menu : ils comptent ce qui vous attend (ordres en retard, non-conformités ouvertes, produits à compléter, articles sous le stock minimum, factures en retard, approbations).
- **Aller à une page ou une action… (Ctrl K)** : le champ de recherche en haut est une **palette de commandes**. Appuyez sur **Ctrl + K**, tapez un nom de page et validez avec Entrée.
- **Votre nom** (en haut à droite) ouvre votre menu : langue (français, anglais ou arabe ; le choix est mémorisé sur ce navigateur), changement de mot de passe, déconnexion. Après une période d'**inactivité** (paramètre de la société), vous êtes déconnecté automatiquement.

---

## 1. Tableau de bord

![Tableau de bord](../../home/images/01-dashboard.png)

**« À traiter » :** la liste de ce qu'il faut faire, chacun étant un lien : factures en retard, demandes en attente d'approbation, non-conformités ouvertes, factures en brouillon à émettre, produits à compléter, et similaires.

**Tuiles** (selon le rôle) : **CA net du mois (HT)** comparé au mois dernier (net d'avoirs), **encaissé ce mois**, **trésorerie** (tous comptes), **ordres actifs**, **urgents**, **alertes de stock**, **en retard**.

**Sections du bas :** **Ordres à surveiller** (ordres en retard ou urgents), **Stocks sous le minimum**, **Échéances fiscales et sociales** (la déclaration mensuelle due le 28, la sécurité sociale…), et le graphique des **ordres de fabrication créés par mois**.

Cliquez **Tout voir** sur une section pour ouvrir sa page. La page indique la date de dernière mise à jour ; elle s'actualise seule.

---

## 2. Ma journée

### Mon espace

![Mon espace](../../home/images/02-my-space.png)

- **Profil** : votre nom, votre rôle, l'opérateur lié à votre compte.
- **Notifications** : alertes concernant votre rôle (non-conformités ouvertes, maintenance de la semaine, ordres en retard…). **Marquer comme lu** par élément, ou **Tout marquer comme lu**.
- **Mes tâches** et **Alertes sur mes tâches** : ce qui vous est affecté.
- **Approbations en attente** : raccourci vers ce que vous devez approuver.

### Approbations

![Approbations](../../home/images/03-approvals.png)

Les documents **mis en attente** parce que leur montant dépasse le plafond d'approbation de quelqu'un patientent ici (onglets *En attente*, *Historique*, *Toutes*). Cliquez-en un pour voir qui l'a demandé et pourquoi, ouvrez le document, puis **Approuver** ou **Refuser**. Voir le [guide Finance](../finance/06-roles-controls-troubleshooting.md#approvals). Réservé au Responsable, au Superviseur et à la Finance.

### Calendrier

![Calendrier](../../home/images/04-calendar.png)

Un calendrier pour toute la société : **ordres de fabrication** (échéances), **demandes d'achat**, **bons de commande** (livraison prévue), **réceptions**, **contrôles qualité**, **maintenance** et **créneaux de planification**. Basculez entre **Mois** et **Agenda** (liste), avancez avec les flèches ou **Aujourd'hui**, et cochez ou décochez les catégories colorées pour filtrer. Cliquez un élément pour ouvrir son document.

---

## 3. Pilotage

### Monitoring : l'atelier en direct

![Monitoring](../../home/images/05-monitor.png)

Un tableau en direct de l'atelier : **machines** avec leur statut (opérationnelle, en maintenance, en panne), **ordres en cours** avec leur avancement, taux de réalisation, opérateurs en poste, et alertes (une machine en maintenance, ordres en retard). **Actualiser** le rafraîchit ; **Gérer les machines** ouvre la page des machines. Le Chef d'atelier et le Superviseur l'utilisent toute la journée.

### Analyses

![Analyses](../../home/images/06-analytics.png)

Onglets : **Vue d'ensemble**, **Production**, **Achats**, **Mouvements de stock**, **Fournisseurs**, **Qualité**, **Opérateurs**, **Trésorerie**, **OEE** (efficacité des machines), **Matériaux (CMUP)** (coût moyen des matières), **Alertes**. Ils donnent chiffre d'affaires, marge, commandes, achats, performance des fournisseurs, taux de conformité, flux de trésorerie et tendances sur une période choisie, avec comparaison à la période précédente. Accessibles au Responsable, au Chef qualité et à la Finance.

### Rapports

![Rapports](../../home/images/07-reports.png)

Des rapports prêts à l'emploi, choisis dans le catalogue à gauche :

| Rapport | Contenu |
|---|---|
| **Production mensuelle** | Ordres de fabrication créés et terminés sur les 12 derniers mois |
| **Performance des opérateurs** | Opérations, étapes terminées et durée moyenne par opérateur actif |
| **Alertes de stock** | Matières dont le stock est sous le minimum |

---

## Qui voit quoi

| Page | Responsable | Finance | Chef d'atelier | Chef magasin | Chef qualité | Superviseur |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| Tableau de bord, Mon espace | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Approbations | ✔ | ✔ | | | | ✔ |
| Calendrier | ✔ | | ✔ | | | ✔ |
| Monitoring | ✔ | | ✔ | | | ✔ |
| Analyses | ✔ | ✔ | | | ✔ | |
| Rapports | ✔ | ✔ | | | ✔ | |

[← Tous les départements](../README.md)
