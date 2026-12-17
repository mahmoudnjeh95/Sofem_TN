# Département Production : guide utilisateur

[← Tous les départements](../README.md)

**Menu : Production** : *Ordres de fabrication* (OF), *Planification*, *Machines & maintenance* (deux onglets). Les opérateurs et la qualité ont leurs propres guides : [Atelier](../operator/README.md), [Qualité](../quality/README.md), [Personnel](../people/README.md). La vue en direct de l'atelier est *Pilotage › Monitoring* ([guide Accueil](../home/README.md)).

**Qui :** le **Chef d'atelier** et le **Responsable** pilotent la production. Le **Superviseur** suit les ordres de fabrication, la planification et la maintenance (lecture) et peut démarrer des opérations. La Qualité peut lire les ordres de fabrication. Les opérateurs ne voient que leurs propres opérations ([Atelier](../operator/README.md)).

> Les captures proviennent d'une base de démonstration ; l'interface est en français par défaut (sélecteur FR / EN sur la page d'accueil).

## Le flux de production

```
Ligne de commande ─► ORDRE DE FABRICATION (OF) ─► opérations sur machines par des opérateurs
                          │                              │
                          │                              ├─ matières prélevées en stock au démarrage
                          │                              └─ contrôle qualité / non-conformités
                          ▼
     toutes les opérations terminées ─► OF « Terminé » ─► bon de livraison créé (brouillon)
                                                             │
                     prix et coûts FIGÉS dans un instantané ─► facture
```

---

## 1. Ordres de fabrication

**Où :** *Production › Ordres de fabrication.*

![Ordres de fabrication : indicateurs (tous, en cours, en retard, urgents) et liste](../../production/images/01-workorders-list.png)

Les tuiles montrent le nombre d'ordres, ceux **en cours**, **en retard** et **urgents**. Un ordre est **en retard** quand son échéance est dépassée et qu'il n'est ni terminé ni annulé. Cliquez une ligne pour l'ouvrir. Recherchez et filtrez par statut, priorité et client.

### Statuts

| Statut | Signification |
|---|---|
| **Brouillon** (DRAFT) | Vient d'être créé |
| **Approuvé** (APPROVED) | Prêt à être produit |
| **En cours** (IN_PROGRESS) | Production démarrée (première opération démarrée) |
| **Terminé** (COMPLETED) | Toutes les opérations terminées |
| **Annulé** (CANCELLED) | Annulé avec un motif (jamais supprimé physiquement) |

### Créer un ordre de fabrication

La plupart des OF viennent d'une commande client (*Lancer la production*, voir [Ventes](../sales/README.md)). Pour en créer un vous-même :

1. Cliquez **Nouvel ordre de fabrication**.
2. **Produit** et **Quantité**.
3. **Client** (facultatif mais recommandé ; il relie l'OF à une commande pour la traçabilité. Si vous ne choisissez pas de commande, SOFEM en crée une automatiquement, de sorte que chaque OF soit traçable), **Priorité** (*Basse, Normale, Haute, Urgente*), **Chef de projet** (un chef d'atelier), **Atelier**, **Échéance**, **N° de plan**, **Notes**.
4. **Opérations** : **Ajouter une opération**, choisissez l'opération (dans le catalogue défini dans *Administration › Types d'opérations*), la **machine** et le ou les **opérateurs**. L'ordre des lignes est l'ordre d'exécution.
5. **Matières** : la nomenclature du produit est copiée ; vous pouvez **Ajouter une matière** ou changer une quantité pour cet ordre.
6. **Créer l'ordre**.

![Nouvel ordre de fabrication](../../production/images/02-workorder-new.png)

Pour un **produit configurable** (variantes), les valeurs d'options choisies sont enregistrées sur l'ordre avec leur supplément de prix et leurs matières supplémentaires.

### La page de l'ordre de fabrication

![Un OF terminé : en-tête, opérations avec machine, opérateurs et temps, matières](../../production/images/03-workorder-detail.png)

- **En-tête** : produit, quantité, client, commande, **bon de livraison**, priorité, échéance, atelier, chef de projet.
- **Opérations** : chacune avec sa machine, ses opérateurs, son statut, ses heures de début et de fin et sa durée réelle. Une opération peut être modifiée (crayon).
- **Matières** : les matières requises, avec le stock actuel.
- **Coûts** : matières, main-d'œuvre, sous-traitance, prix de revient et prix unitaire utilisé pour la facture.
- **Documents** : joindre plans, dessins, certificats (téléversement).

![Partie basse : matières, coûts, documents](../../production/images/04-workorder-detail-scrolled.png)

Un ordre sans opération affiche le formulaire pour en ajouter :

![Un ordre sans opération : ajouter la première](../../production/images/04b-workorder-no-operations.png)

### Travailler avec les opérations

1. **Ajouter une opération :** choisissez l'opération, la machine, cochez un ou plusieurs opérateurs, cliquez **Ajouter**.
2. **Séquence :** une opération ne peut démarrer que lorsque la **précédente a démarré** (l'écran de l'opérateur affiche « Attend : … »).
3. **Démarrer / terminer :** les opérateurs le font depuis leur écran ; le chef d'atelier et le superviseur peuvent le faire ici (« Terminer » sur l'opération demande la **durée finale** en minutes). La première opération démarrée passe l'OF *En cours*.
4. **Pause :** une opération en cours peut être mise en pause puis reprise ; le temps de pause est conservé à part.
5. Une machine **en maintenance** ou hors service **ne peut pas démarrer d'opération** ; l'écran la refuse.

### Matières et stock

- Avec les paramètres par défaut, le **stock est déduit au démarrage de la production**, et la production n'est **jamais bloquée par un manque de stock** (le stock peut devenir négatif).
- Ajoutez ou modifiez une matière sur un ordre en cours : une quantité augmentée sort du stock, une quantité retirée y retourne. Cliquez **Enregistrer les matières**.
- Il manque des matières ? Consultez *Stock › Disponibilité* et faites une demande d'achat ([Achats](../purchasing/README.md)).

### Terminer un ordre de fabrication

Cliquez **Terminer**. SOFEM refuse tant que des opérations sont ouvertes (« Terminez d'abord les opérations ouvertes : … », avec leurs noms). En cas de succès :

- L'ordre devient **Terminé**.
- Son **prix et ses coûts sont figés** dans un instantané de facturation : les changements de prix ultérieurs ne le modifient jamais.
- Le **bon de livraison** (BL) est créé ou mis à jour s'il ne l'était pas déjà.
- Si la société l'exige (paramètre *Exiger un contrôle qualité conforme avant de terminer un OF*), un **contrôle conforme** doit exister avant ; un autre paramètre peut créer le contrôle automatiquement.

### Dupliquer, annuler

- **Dupliquer** : copie l'ordre (même produit, mêmes opérations et matières) en nouveau brouillon.
- **Annuler l'ordre** : **un motif est obligatoire**. L'annulation **se propage** (ISO 9001) : le bon de livraison (s'il n'est pas encore livré), les **créneaux de planification**, les **demandes d'achat** et les **bons de commande brouillon ou envoyés** liés à l'ordre sont annulés ; **le stock déjà prélevé par l'ordre est automatiquement remis** ; les bons de commande déjà reçus ne donnent qu'un avertissement ; et si une opération avait démarré, SOFEM suggère d'ouvrir une non-conformité. Un OF n'est jamais supprimé physiquement (« supprimer » est une annulation). Un ordre terminé ou annulé ne peut plus être modifié.
- Si un ordre terminé a un **prix nul dans son instantané**, un Responsable ou la Finance peut fixer le prix de facturation (voir [Finance](../finance/01-customer-receivables.md#c1)).

### Paramètres qui pilotent la production

Un Administrateur les règle dans *Paramètres* ([guide Administration](../administration/README.md)) :

| Paramètre | Défaut | Effet |
|---|---|---|
| Créer le BL automatiquement avec l'OF | oui | Un bon de livraison brouillon existe dès le départ |
| Déduire le stock au démarrage de la production | oui | Les matières sortent du stock au démarrage de l'OF |
| Autoriser le stock négatif | oui | La production n'est jamais bloquée par le stock |
| Exiger un contrôle qualité conforme avant de terminer | non | Bloque *Terminer* tant qu'un contrôle n'est pas conforme |
| Créer automatiquement le contrôle qualité à la fin de l'OF | non | Ouvre un contrôle quand l'OF se termine |
| Alerte avant l'échéance | 3 jours | Avertissement précoce sur la page d'accueil |
| Passer un OF en urgent après X jours de retard | 0 (jamais) | Escalade automatique |
| Horaires, jours ouvrés, équipes, capacité journalière | 08:00–17:00, lun–ven, 1 équipe, 8 h | Planification |

---

## 2. Planification

**Où :** *Production › Planification.* Le chef d'atelier et le Responsable écrivent ; le superviseur lit.

![Planification chronologique par machine](../../production/images/05-planning-timeline.png)

La planification place des **créneaux** sur des **machines** et des opérateurs. Deux vues : **Chronologie** (frise par machine, 7, 14 ou 30 jours, avec les flèches pour se déplacer) et **Liste**.

![Liste de planification : créneau, machine, opérateur, début, fin, avancement](../../production/images/06-planning-list.png)

### Ajouter un créneau

1. **Nouveau créneau**.
2. **Type** : *Production* ou *Maintenance* ; **Priorité**.
3. **Ordre de fabrication** (pour la production) ou un **Titre**.
4. **Machine**, **Opérateur**.
5. **Début** et **Fin**. **Enregistrer**.

![Nouveau créneau de planification](../../production/images/07-new-slot.png)

**Contrôles de SOFEM :** une machine **en maintenance** ne peut pas recevoir de production ; deux créneaux de production ou de maintenance ne peuvent pas **se chevaucher sur la même machine** ; un opérateur ne peut pas être dans **deux créneaux à la fois**. Un créneau terminé ou annulé ne peut pas être modifié. Les créneaux apparaissent aussi dans le **Calendrier** partagé ([guide Accueil](../home/README.md)).

---

## 3. Machines

**Où :** *Production › Machines & maintenance › Machines.*

![Machines avec leur atelier, marque/modèle et statut](../../production/images/08-machines.png)

### Ajouter une machine

1. **Nouvelle machine** : **Nom**, **Type** (soudage, pliage, découpe, peinture…), **Atelier** (nom de l'atelier, texte libre), **Marque**, **Modèle**, **N° de série**, **Date d'acquisition**, **Statut**, notes. Le **code** `MCH-000n` est généré s'il est laissé vide.
2. **Enregistrer**.

![Nouvelle machine](../../production/images/09-new-machine.png)

**Statuts :** *Opérationnelle*, *En maintenance*, *En panne*, *Arrêtée*. Le statut change automatiquement avec les ordres de maintenance (ci-dessous).

> Les machines ne sont **jamais supprimées physiquement** (traçabilité). Un Responsable ou un Administrateur la **désactive** avec un motif (refusé tant qu'elle a des ordres de maintenance planifiés ou en cours). Seuls le Responsable et le Chef d'atelier modifient les machines.

Une machine peut être liée à une immobilisation ([Finance](../finance/05-accounting-tax-closing.md#a3)) et à des charges (une réparation est imputée à la machine, voir [Finance](../finance/04-expenses-payroll.md#e1)).

---

## 4. Maintenance

**Où :** *Machines & maintenance › Maintenance.*

![Ordres de maintenance avec indicateurs](../../production/images/10-maintenance.png)

Les tuiles montrent le total, les ordres **en cours**, **planifiés** et les **urgences ouvertes**.

### Créer un ordre de maintenance

1. **Nouvel ordre de maintenance**.
2. **Titre**, **Machine**, **Type** : *Préventive*, *Corrective* ou *Urgence*.
3. **Priorité**, **Technicien** (un opérateur), **Date planifiée**, **Durée estimée** (minutes), **Coût estimé**, description.
4. **Enregistrer** (`OM-2026-000n`).

![Nouvel ordre de maintenance](../../production/images/11-new-maintenance.png)

### Vie d'un ordre de maintenance

| Statut | Effet sur la machine |
|---|---|
| **Planifié** | aucun pour l'instant |
| **En cours** | la machine passe **En maintenance** (et ne peut plus être planifiée en production) |
| **Terminé** | la machine redevient **Opérationnelle** ; le coût réel peut être saisi |
| **Annulé** | annulé avec un **motif obligatoire** ; la machine redevient **Opérationnelle** |

Les ordres de maintenance apparaissent aussi dans la planification et le calendrier, et le superviseur les y voit.

---

## 5. Opérateurs

**Où :** *Personnel › Employés / Opérateurs* (onglet **Opérateurs** ; son adresse garde `/production/operators`).

![Opérateurs](../../production/images/12-operators.png)

Un **opérateur** est un travailleur d'atelier auquel on affecte des opérations. Voir le [guide Personnel](../people/README.md) pour créer les opérateurs, leur identifiant de connexion et leur lien avec une fiche employé.

![Nouvel opérateur](../../production/images/13-new-operator.png)

---

## 6. Suivre la production en direct

- **Pilotage › Monitoring** : machines, ordres en cours et alertes d'un coup d'œil.

  ![Monitoring](../../production/images/14-monitor.png)

- **Ma journée › Calendrier** : ordres, documents d'achat, contrôles, maintenance et planification sur un seul calendrier.

  ![Calendrier](../../production/images/15-calendar.png)

Voir le [guide Accueil](../home/README.md).

---

## Référence rapide

| Action | Responsable | Chef d'atelier | Superviseur |
|---|:--:|:--:|:--:|
| Créer / modifier / annuler un OF | ✔ | ✔ | ✔ |
| Démarrer ou terminer une opération | ✔ | ✔ | ✔ (les siennes ou supervisées) |
| Planifier un créneau | ✔ | ✔ | lecture seule |
| Créer / modifier une machine | ✔ | ✔ | |
| Désactiver une machine | ✔ | | |
| Créer un ordre de maintenance | ✔ | ✔ | lecture seule |
| Créer un opérateur, lui donner un identifiant | ✔ (identifiant : Responsable seul) | ✔ (opérateur seulement) | |
| Joindre des documents à un OF | ✔ | ✔ | |

## Messages fréquents

| Message | Cause | Que faire |
|---|---|---|
| « Terminez d'abord les opérations ouvertes : … » | Vous avez cliqué *Terminer* avec des opérations ouvertes | Terminer ou annuler les opérations listées |
| « Machine MCH-0001 en maintenance : elle ne peut pas recevoir de production » | Planification ou démarrage sur une machine en maintenance | Choisir une autre machine, ou terminer la maintenance |
| « Le motif est obligatoire » | Annulation sans motif | Saisir le motif |
| Une opération ne démarre pas | La précédente n'a pas démarré | Démarrer d'abord la précédente |
| OF affiché « En retard » | Échéance dépassée | Replanifier, ou augmenter la priorité |

[← Tous les départements](../README.md)
