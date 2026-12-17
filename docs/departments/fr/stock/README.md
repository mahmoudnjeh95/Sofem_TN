# Département Stock : guide utilisateur

[← Tous les départements](../README.md)

**Menu : Stock** : *État du stock* (deux onglets : **Inventaire** et **Disponibilité**), *Articles* (trois onglets : **Produits**, **Variantes**, **Matériaux**), *Entrepôts*.

**Qui :** le **Chef magasin** gère le stock, avec le **Responsable**. Le Chef d'atelier et le Superviseur consultent les niveaux de stock et la disponibilité. Les réceptions des achats mettent le stock à jour automatiquement ([guide Achats](../purchasing/README.md)).

> Les captures proviennent d'une base de démonstration ; l'interface est en français par défaut.

## Deux sortes d'articles

| | **Matériaux** (matières / articles) | **Produits** |
|---|---|---|
| Quoi | Ce que vous **achetez et détenez** : tôle, tube, peinture, boulonnerie | Ce que vous **fabriquez et vendez** : un châssis, un support |
| A | Quantité en stock, minimum, règles de réapprovisionnement, coût, fournisseur, lots | Prix de vente, TVA, nomenclature (de quoi il est fait) |
| Code | `RAT-…` | `SOFEM-…` |

La **nomenclature** d'un produit indique quelles matières, et en quelle quantité, une unité consomme. Un produit peut aussi être lié à un article de stock, afin d'être **vendu directement depuis le stock**.

---

## 1. Niveaux de stock : tableau de bord de l'inventaire

**Où :** *Stock › État du stock › Inventaire.*

![Inventaire : indicateurs, graphique des entrées et sorties, articles sous le minimum, articles les plus mouvementés](../../stock/images/01-inventory.png)

- **Indicateurs :** nombre d'articles, articles **en alerte** (sous leur minimum), valeur du stock, mouvements, total des entrées, total des sorties, solde.
- Choisissez la **période** : *Semaine*, *Mois*, *Année*.
- **Entrées et sorties** : le graphique de ce qui est entré et sorti.
- **Articles sous le seuil** : ce qu'il faut réapprovisionner. Le même nombre s'affiche en badge dans le menu.
- **Articles les plus mouvementés**, et les derniers mouvements avec quantités avant / après et le motif.

---

## 2. Disponibilité

**Où :** *État du stock › Disponibilité.* Un outil de planification : peut-on le promettre ?

![Disponibilité par matière : en stock, réservé, net disponible, attendu, projeté, minimum](../../stock/images/02-availability.png)

| Colonne | Signification |
|---|---|
| **En stock** | Quantité disponible maintenant |
| **Réservé** | Nécessaire aux ordres de fabrication ouverts |
| **Net disponible** | En stock − réservé |
| **Attendu** | En commande chez les fournisseurs (bons de commande ouverts) |
| **Projeté** | Net disponible + attendu |
| **Situation** | *Disponible* ou à risque |

Cochez **Seulement les articles à risque** pour ne voir que ceux sous contrainte.

**Vérifier une quantité.** Dans le cadre en haut, choisissez une matière et la **quantité souhaitée**, puis **Vérifier** : SOFEM indique si vous pouvez la promettre **maintenant** (disponible) et **après les livraisons attendues**.

---

## 3. Matériaux

**Où :** *Articles › Matériaux.*

![Matériaux : stock, minimum, niveau, coût moyen, fournisseur](../../stock/images/07-materials.png)

Le badge **Niveau** montre le stock par rapport au minimum.

### Ajouter une matière

1. **Nouvel article** : **Code** (vide = généré), **Désignation**, **Unité** (kg, m, L, pcs…), **Fournisseur** habituel.
2. **Stock initial** et **Stock minimum** ; **Prix unitaire**.
3. **Point de commande** et **Quantité à commander** : ils pilotent les suggestions du MRP ([Achats](../purchasing/README.md)).
4. Options : **Gestion par lots** (suivi du numéro de lot / coulée et de la péremption, nécessaire au FEFO et à la traçabilité), **Numéros de série**, **valorisation** (par défaut coût moyen pondéré, CMUP).
5. **Enregistrer**.

![Nouvel article](../../stock/images/08-new-material.png)

### Ouvrir une matière

Cliquez une ligne : le panneau montre la fiche et le formulaire **Mouvement de stock**.

![Panneau d'une matière : modifier la fiche, enregistrer un mouvement de stock](../../stock/images/09-material-detail.png)

### Enregistrer un mouvement de stock

Pour une correction d'inventaire, une mise au rebut, une réception manuelle :

1. Choisissez le **type** : **Entrée**, **Sortie** ou **Inventaire** (ajustement à une quantité comptée).
2. **Quantité**, **Motif** (obligatoire pour la traçabilité), référence, coût unitaire pour une entrée.
3. **Enregistrer**. Le mouvement est consigné avec les quantités avant et après, qui et quand.

Les réceptions fournisseurs et la consommation par les ordres de fabrication créent leurs propres mouvements automatiquement.

### Prix

Changer le prix d'une matière est **consigné** (ancien, nouveau, qui, motif) : l'**historique des prix** est conservé (ISO 9001). Les matières ne sont **jamais supprimées physiquement** ; un Responsable en désactive une.

---

## 4. Produits

**Où :** *Articles › Produits.* La création et la modification des produits relèvent du **Responsable** ; le Chef magasin peut les lire.

![Catalogue des produits](../../stock/images/03-products.png)

### Ajouter un produit

1. **Nouveau produit** : **Désignation**, **Famille**, **Unité**, **Prix de vente HT**, description.
2. **TVA** (vide = taux de la société) et **Soumis à la FODEC** (1 % sur les produits fabriqués ; pas pour les services ni les articles revendus).
3. **Prestation (service)** : cochez pour une installation, un transport… Elle n'est **jamais fabriquée** et ne porte pas de FODEC.
4. **Article de stock lié** : l'article de stock sur lequel ce produit puise, pour le vendre **depuis le stock** (livraison depuis le stock, par lot).
5. **Enregistrer**. Le code est `SOFEM-00n` (ou saisi par vous, si la société utilise des codes manuels).

![Nouveau produit](../../stock/images/04-new-product.png)

### La nomenclature

Ouvrez un produit : le panneau liste sa **Nomenclature (matières par unité produite)**. **Ajouter une matière**, réglez la **quantité par unité**, puis **Enregistrer la nomenclature**. Les ordres de fabrication la copient à leur création.

![Un produit avec sa nomenclature](../../stock/images/05-product-detail-bom.png)

### Changements de prix

Chaque changement du prix de vente est consigné avec l'utilisateur et le motif (historique des prix). Les documents déjà émis gardent leur prix figé.

### Produits à compléter

Quand un commercial a saisi un **nouvel article** dans un devis ou une commande, SOFEM a créé un produit automatiquement. Le **Responsable** voit un badge « produits à compléter » et termine la fiche (famille, TVA, nomenclature).

---

## 5. Variantes

**Où :** *Articles › Variantes.*

![Page des variantes](../../stock/images/06-variants.png)

Pour les **produits configurables** (le client choisit des options : taille, épaisseur, finition). Un produit a des **caractéristiques**, chacune avec des **valeurs** ; chaque valeur peut ajouter un **supplément de prix** et des **matières supplémentaires**. Quand un ordre de fabrication est créé pour un tel produit, les options choisies sont résolues en une **clé de variante**, un prix et une nomenclature supplémentaire. La page est vide tant qu'aucun produit n'est rendu configurable (comme ici).

---

## 6. Entrepôts et emplacements

**Où :** *Stock › Entrepôts.*

![Entrepôts : emplacements et quantité totale](../../stock/images/10-warehouses.png)

### Ajouter un entrepôt

1. **Nouvel entrepôt** : **Code**, **Nom**, **Adresse**, et cochez **Entrepôt par défaut** si pertinent.
2. **Enregistrer**.

![Nouvel entrepôt](../../stock/images/11-new-warehouse.png)

### Emplacements

Cliquez un entrepôt : le panneau liste ses **emplacements** et le **stock par emplacement et par lot**. **Ajouter l'emplacement** (code, zone). Le stock d'un entrepôt est suivi en **quantités par matière, par emplacement et par lot**.

![Panneau d'un entrepôt : emplacements et stock](../../stock/images/12-warehouse-bins.png)

### Déplacer du stock

Un **transfert** déplace une quantité d'un emplacement (ou lot) vers un autre. Il est **neutre sur le total** : le stock est seulement déplacé, rien n'est créé ni perdu. Le Chef magasin, le Chef d'atelier et le Responsable peuvent le faire.

### Tracer un lot

Dans le cadre **Tracer un lot** en bas de la page, tapez un **numéro de lot** : SOFEM montre **où ce lot se trouve actuellement** et son **historique de déplacements** (traçabilité par lot, de la réception à la livraison).

### FEFO

À la livraison depuis le stock, SOFEM prélève dans le lot dont la **péremption est la plus proche (FEFO)**, sauf si vous choisissez vous-même les lots ([guide Ventes](../sales/README.md)).

---

## Référence rapide

| Action | Chef magasin | Responsable | Chef d'atelier | Superviseur |
|---|:--:|:--:|:--:|:--:|
| Voir stock, disponibilité, mouvements | ✔ | ✔ | ✔ | ✔ |
| Créer / modifier des matières, enregistrer des mouvements | ✔ | ✔ | | |
| Créer / modifier des produits, variantes | | ✔ | | |
| Entrepôts et emplacements (modifier) | ✔ | ✔ | lecture | |
| Transférer du stock entre emplacements | ✔ | ✔ | ✔ | |
| Désactiver une matière | | ✔ | | |

## Messages fréquents et conseils

| Situation | Explication |
|---|---|
| Le stock devient négatif | Le paramètre par défaut l'autorise (la production n'est jamais bloquée). Corrigez avec un mouvement *Inventaire* après comptage. |
| Un article est en alerte | Le stock est sous son minimum : faites une demande d'achat, ou laissez le MRP le faire. |
| Un produit ne peut pas être vendu depuis le stock | Il n'a pas d'article de stock lié : ouvrez le produit et liez-en un. |
| Un lot n'est pas proposé à la livraison | La matière n'est pas suivie par lot, ou le lot est vide. |

[← Tous les départements](../README.md)
