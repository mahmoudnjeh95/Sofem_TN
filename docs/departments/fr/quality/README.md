# Département Qualité : guide utilisateur

[← Tous les départements](../README.md)

**Menu : Production › Qualité** (page à deux onglets : **Contrôles** et **Non-conformités**), plus **Pilotage › Analyses › Qualité** et **Rapports**.

**Qui :** le **Chef qualité** travaille ici, avec le **Responsable** et le **Superviseur**. Le Chef d'atelier voit les contrôles planifiés dans le calendrier. **Toute personne de l'atelier peut signaler un défaut** (une non-conformité) ; seuls les rôles qualité les gèrent ensuite. Le Chef qualité peut aussi lire les ordres de fabrication et les bons de livraison, pour les inspecter.

> Les captures proviennent d'une base de démonstration ; l'interface est en français par défaut.

## Comment fonctionne la qualité dans SOFEM

```
Ordre de fabrication ─► CONTRÔLE QUALITÉ (CQ) : quantités contrôlée / conforme / rebutée
                              │
                              ├─ conforme ─► l'ordre peut être terminé et livré
                              └─ défaut constaté ─► NON-CONFORMITÉ (NC) : analyse, action corrective, suivi, clôture
```

Chaque contrôle et chaque NC est **numéroté** (`CQ-2026-0001`, `NC-2026-0001`), **daté** et tracé dans le journal d'audit. Une non-conformité garde une **chronologie** de tout ce qui lui est arrivé.

---

## 1. Contrôles qualité

**Où :** *Production › Qualité › Contrôles.*

![Contrôles : taux de conformité, NC ouvertes et critiques](../../quality/images/01-controls.png)

Les tuiles montrent le **nombre de contrôles**, le **taux de conformité**, les **NC ouvertes** et les **NC critiques**.

### Enregistrer un contrôle

1. Cliquez **Nouveau contrôle**.
2. Choisissez l'**Ordre de fabrication** contrôlé, le **Type de contrôle** (*En cours de production* pour les contrôles en cours de fabrication, *Final (réception)* pour les produits finis, par défaut, ou *Réception matières* pour les matières entrantes ; le type ne peut plus être changé une fois enregistré), le **Contrôleur** (un opérateur) et la **Date du contrôle**.
3. Saisissez la **quantité contrôlée**, la **quantité conforme** et la **quantité rebutée**.
4. Choisissez le **Statut** : *En attente* (planifié), *En cours*, *Conforme* ou *Non conforme*.
5. Notes, puis **Enregistrer**.

![Nouveau contrôle](../../quality/images/02-new-control.png)

Vous pouvez modifier un contrôle plus tard (par exemple pour saisir le résultat d'un contrôle planifié). Les contrôles planifiés apparaissent dans le **calendrier** pour que l'atelier sache ce qui arrive.

**Lien avec la production.** Un Administrateur peut exiger un **contrôle conforme avant de terminer un ordre de fabrication**, et faire ouvrir automatiquement un contrôle à la fin d'un ordre ([guide Production](../production/README.md)).

---

## 2. Non-conformités (NC)

**Où :** *Production › Qualité › Non-conformités.* L'onglet affiche le nombre de NC encore ouvertes.

![Non-conformités : défaut, gravité, statut, ordre de fabrication, contrôle lié, délai](../../quality/images/03-nc-list.png)

### Signaler une non-conformité

Tout le monde peut en signaler une ; les rôles qualité la traitent ensuite.

1. Cliquez **Nouvelle non-conformité**.
2. **Défaut constaté** (ce qui ne va pas, ex. « Soudure poreuse »).
3. **Gravité** : **Mineure**, **Majeure** ou **Critique**. Une NC critique est comptée dans la tuile rouge et classée en premier.
4. Reliez-la à l'**Ordre de fabrication** et, le cas échéant, au **Contrôle** qui l'a détectée. Nommez le **Responsable** (qui la traitera).
5. **Description** et **Action corrective** proposée.
6. **Enregistrer** (`NC-2026-0001`, statut *Ouverte*).

![Nouvelle non-conformité](../../quality/images/04-new-nc.png)

SOFEM **avertit des doublons** : signaler à nouveau le même défaut sur le même ordre demande une confirmation.

### Traiter une non-conformité

Cliquez la NC dans la liste.

![Une NC : la modifier, la prendre en charge, la clôturer, lire l'historique](../../quality/images/05-nc-detail.png)

| Étape | Bouton / champ | Résultat |
|---|---|---|
| 1. Analyser | Compléter la description, la gravité, le responsable, l'**action corrective** | Enregistré sur la NC |
| 2. Prendre en charge | **Prendre en charge** | Le statut devient **En cours** |
| 3. Corriger | Mener l'action corrective | Tenir l'historique à jour |
| 4. Clôturer | **Clôturer** | Le statut devient **Clôturée** |

L'**Historique** en bas est la chronologie de la NC (créée, prise en charge, modifiée, clôturée), avec qui et quand.

Une NC **non clôturée** (Ouverte ou En cours) est comptée dans le badge du menu et sur la page d'accueil (« Non-conformités ouvertes »). La colonne **Délai** montre depuis combien de temps elle est ouverte.

> Si la production avait démarré lorsqu'un ordre de fabrication a été annulé, SOFEM suggère d'ouvrir une NC.

---

## 3. Chiffres qualité

- **Pilotage › Analyses › Qualité** : tendances de conformité et de non-conformités.
- **Pilotage › Rapports** : production mensuelle et autres rapports ([guide Accueil](../home/README.md)).

![Rapports](../../quality/images/07-reports.png)

Le menu du Chef qualité est volontairement court : ordres de fabrication (lecture), Qualité, bons de livraison (lecture), Rapports et Analyses.

---

## Référence rapide

| Action | Chef qualité | Responsable | Superviseur | Autres |
|---|:--:|:--:|:--:|---|
| Saisir / modifier un contrôle | ✔ | ✔ | ✔ | |
| Signaler une NC | ✔ | ✔ | ✔ | **Tout le monde** (chef d'atelier, opérateurs, magasin…) |
| Prendre en charge / clôturer une NC | ✔ | ✔ | ✔ | |
| Voir les contrôles planifiés | ✔ | ✔ | ✔ | Chef d'atelier |
| Analyses qualité, rapports | ✔ | ✔ | | Finance (rapports) |

## Messages fréquents

| Message | Cause | Que faire |
|---|---|---|
| Une confirmation à propos d'un doublon de NC | Une NC similaire est déjà ouverte sur cet ordre | Ouvrir l'existante, ou confirmer s'il s'agit d'un autre défaut |
| « Terminer » refusé sur un ordre de fabrication | La société exige d'abord un contrôle conforme | Saisir un contrôle *Conforme* pour l'ordre |

[← Tous les départements](../README.md)
