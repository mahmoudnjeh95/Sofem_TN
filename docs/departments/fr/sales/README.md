# Département Ventes : guide utilisateur

[← Tous les départements](../README.md)

**Menu : Ventes** : *Devis*, *Commandes client*, *Bons de livraison*, *Factures & avoirs* (voir le [guide Finance](../finance/01-customer-receivables.md)), *Clients*, *Tarification*.

**Qui :** le Responsable et la Finance travaillent dans les Ventes. Le Chef magasin, le Chef d'atelier et le Superviseur peuvent préparer des bons de livraison. Les administrateurs peuvent tout faire.

> Les captures proviennent d'une base de démonstration (clients et montants fictifs). L'interface est en français par défaut ; le sélecteur **FR / EN** de la page d'accueil change la langue.

## La chaîne des ventes

```
Client ─► DEVIS ─► accepté ─► COMMANDE ─► lancer la production (un OF par ligne)
                                  │               │
                                  │               ▼
                                  │         OF terminé ─► BON DE LIVRAISON ─► livré
                                  ▼                                              │
                          (facture d'acompte)                                    ▼
                                                              FACTURE ─► paiement (guide Finance)
```

Une **prestation de service** (installation, transport) saute la production : les lignes de service de la commande sont facturées directement.

Chaque document garde son lien avec les autres, et la page affiche une **barre de flux** (Devis › Commande › Livraison › Facture › Paiement) pour voir où en est un dossier.

![Page d'une commande avec sa barre de flux](../../sales/images/07-order-detail.png)

---

## 1. Clients

**Où :** *Ventes › Clients.*

![Liste des clients](../../sales/images/10-customers.png)

### Ajouter un client

1. Cliquez **Nouveau client**.
2. Renseignez le **Nom**, le contact, l'adresse, la ville, le pays, le téléphone et l'e-mail.
3. **Matricule fiscal** : format `1234567A/A/M/000` (7 chiffres, une lettre, puis code TVA / catégorie / établissement). Un matricule invalide est refusé.
4. **Mode de règlement** et **Délai de paiement** (jours) : servent à calculer l'échéance des factures. Vide = valeur par défaut de la société.
5. **Plafond de crédit** (TND) : vide = pas de plafond. Quand il est dépassé, les livraisons de stock sont refusées sauf si un Responsable les force.
6. **Fiscalité**, **Régime TVA** : *Assujetti* (TVA facturée), *Non assujetti* (particulier), *Exonéré*, *Suspension* (exige le numéro de l'attestation et une date de fin), *Export* (ni TVA, ni FODEC, ni timbre). Un **taux de TVA propre au client** facultatif remplace celui de la société.
7. Cochez **Le client retient l'impôt à la source** pour les clients qui retiennent l'impôt (organismes publics). Voir le [guide Finance](../finance/01-customer-receivables.md#c10).
8. **Enregistrer**. Le code `CLT-00n` est généré.

![Nouveau client](../../sales/images/11-new-customer.png)

Cliquez un client pour le modifier. Des fichiers (contrats, attestations) peuvent y être joints. Un **relevé** liste ses factures et paiements.

![Modifier un client](../../sales/images/12-customer-detail.png)

> Seul un Responsable peut supprimer un client. Préférez désactiver un client qui a un historique.

---

## 2. Devis

**Où :** *Ventes › Devis.*

![Liste des devis : statut de chacun](../../sales/images/01-quotes-list.png)

### Créer un devis

1. Cliquez **Nouveau devis**.
2. Choisissez le **Client** (la fiche affiche ses conditions de paiement), ou saisissez le nom d'un **prospect** quand le client n'existe pas encore. La date est celle du jour ; **Valable jusqu'au** se remplit automatiquement (30 jours) et peut être changé.
3. **Lignes** : dans la colonne **Article**, tapez un nom ou un code de produit. La désignation, l'unité et le prix viennent du catalogue ; modifiez-les si besoin. Si l'article n'est pas au catalogue, tapez son nom et choisissez **Créer « … »** : un nouveau produit est créé (marqué « à compléter », un Responsable finira sa fiche plus tard dans *Stock › Produits*).
4. Saisissez la quantité. Les totaux se mettent à jour en bas : **Total HT**, **FODEC** (1 % sur les produits fabriqués), **TVA**, **Timbre fiscal**, **Total TTC**. Le régime du client (exonéré, export…) est appliqué.
5. **Aperçu PDF** montre le devis exactement tel qu'il sera imprimé. **Enregistrer le brouillon** le sauvegarde.

![Nouveau devis](../../sales/images/02-quote-new.png)

![Le choix du client affiche ses conditions de paiement](../../sales/images/03-quote-customer-picker.png)

### Statuts d'un devis

| Statut | Signification | Suite possible |
|---|---|---|
| **Brouillon** | En cours de rédaction. Seul état modifiable et supprimable | Envoyé, Accepté, Refusé |
| **Envoyé** | Envoyé au client (son numéro est connu) | Accepté, Refusé, Expiré, retour à Brouillon |
| **Accepté** | Le client est d'accord | Convertir en commande, Envoyé, Refusé |
| **Refusé** / **Expiré** | Affaire perdue ou périmée, conservée comme trace | Retour à Brouillon |
| **Converti en commande** | Une commande en a été créée | aucune |

Une fois envoyé, un devis est **figé** : le client connaît son numéro. Pour le changer, remettez-le en *Brouillon* tant qu'il n'est pas accepté.

### Convertir en commande

Sur un devis **accepté**, cliquez **Convertir en commande**. Les lignes sont copiées ; le devis devient *Converti en commande* et pointe vers la commande. Utilisez **Ouvrir la commande** pour y aller. Si le devis a été enregistré sans client, choisissez-le d'abord sur la page du devis (**Enregistrer le client**) ; c'est possible quel que soit le statut.

![Détail d'un devis avec ses documents de suite](../../sales/images/04-quote-detail.png)

Boutons sur le devis : **Télécharger le PDF**, **Facture proforma** (le devis imprimé comme facture proforma ; rien n'est enregistré).

---

## 3. Commandes client

**Où :** *Ventes › Commandes client.*

![Liste des commandes](../../sales/images/05-orders-list.png)

Une commande se crée en **convertissant un devis**, ou directement avec **Nouvelle commande** (aussi **Commande directe (sans devis)** sur la page des devis).

![Nouvelle commande](../../sales/images/06-order-new.png)

Saisissez le client, la date, la **Livraison prévue** et les lignes, puis **Confirmer la commande**. Une commande directe doit avoir un prix sur chaque ligne.

### La page de la commande

![Page de la commande : barre de flux, trois étiquettes de statut, lignes, acomptes, ordres de fabrication](../../sales/images/07-order-detail.png)

Trois étiquettes montrent l'avancement : **Production** (non produit, en production, partiellement livré, livré), **Facturation** (non facturé, partiellement, facturé) et **Paiement** (non payé, partiellement, payé).

| Bouton | Ce qu'il fait |
|---|---|
| **Lancer la production** | Crée **un ordre de fabrication par ligne de commande**, chacun relié à la commande. Seulement si la commande n'a pas encore d'OF. Refusé si une ligne a un prix nul (« l'OF serait facturé 0 ») : corrigez d'abord le prix. L'échéance des OF est la date de livraison prévue de la commande, sinon +30 jours. |
| **Créer un BL** | Crée un bon de livraison (voir section 4). |
| **Facturer la commande** | Une facture (un timbre) pour les OF terminés et les lignes de service non encore facturées. Voir le [guide Finance](../finance/01-customer-receivables.md#c1). |
| **Facture d'acompte** | Facture d'acompte : un pourcentage de la commande ou un montant HT, déduit de la facture finale. |
| **Télécharger le PDF** / **Facture proforma** | Imprimer la commande. |

### Statuts d'une commande

**Confirmée** → **En production** → **Livrée** → **Facturée**, ou **Annulée**. Les commandes facturées et annulées sont définitives ; « Facturée » vient d'une facture, jamais d'un clic.

**Annuler une commande :** un **motif est obligatoire**. Les OF **non encore démarrés** sont annulés avec elle.

---

## 4. Bons de livraison (BL)

**Où :** *Ventes › Bons de livraison.* Rôles : Responsable, Finance, Superviseur, Chef d'atelier, Chef magasin les préparent ; la Qualité peut les lire.

![Bons de livraison : type, client, commande, produit, quantité, statut](../../sales/images/08-delivery-list.png)

Il y en a deux sortes :

- **BL issu d'un OF** (type *Production*) : un BL **brouillon** est créé **automatiquement** avec l'OF (paramètre *Créer le BL automatiquement*). Il est adressé au client de l'OF.
- **BL de stock** (type *Stock*) : vente de marchandises que vous détenez en stock (vente directe, ou lignes d'une commande prélevées à la main).

### Créer un bon de livraison de stock

1. **Nouveau bon de livraison**. Choisissez le **Client** et, facultativement, la **Commande** (vide = vente directe).
2. Vérifiez le **Destinataire**, l'**Adresse de livraison** et la **Date de livraison**.
3. Ajoutez les lignes : article (le produit doit être lié à un article de stock), quantité. Les prix viennent des conditions tarifaires du client et sont recalculés par le serveur.
4. **Aperçu PDF** pour prévisualiser, **Enregistrer le brouillon** pour sauvegarder.

![Nouveau bon de livraison](../../sales/images/09-delivery-new.png)

### Livrer

Ouvrez le BL brouillon et livrez-le :

- **BL de production :** saisissez le destinataire, l'adresse et la date (une **quantité livrée** partielle est possible : elle est cumulative) et cliquez **Marquer comme livré**.
- **BL de stock :** **Valider la livraison**. Saisissez la quantité livrée par ligne ; le stock sort **par lot, date de péremption la plus proche d'abord (FEFO)**, ou selon les lots que vous choisissez. Les mouvements de stock sont écrits.

**Contrôle du plafond de crédit.** À la livraison d'un BL de stock, SOFEM compare l'encours du client plus cette livraison à son plafond de crédit. S'il est dépassé la livraison est **refusée (409)** ; un Responsable ou un Administrateur peut la forcer, et la livraison forcée est consignée dans le journal d'activité.

**Annuler un BL** (**Annuler le BL**) : un motif est obligatoire. Un BL de stock livré s'annule avec *Annuler la livraison de stock*, qui remet les marchandises en stock.

Les BL livrés non encore facturés sont listés lors de la création d'une facture (guide Finance) et comptés dans l'encours du client.

---

## 5. Tarification

**Où :** *Ventes › Tarification.* Rôles : Responsable, Finance.

![Conditions tarifaires et calculateur de prix](../../sales/images/13-pricing.png)

Une **condition tarifaire** ajuste automatiquement le prix de vente pour un client, un produit ou une quantité.

1. **Nouvelle condition**, puis choisissez son **type**, le **client** (ou tous), la **cible** (un produit ou une matière), la **quantité minimale**, la **valeur** et la **période de validité** (*Valable du / jusqu'au*).
2. Enregistrez. Les conditions peuvent être supprimées.

![Nouvelle condition tarifaire](../../sales/images/14-new-pricing-condition.png)

**Calculer le prix** est un calculateur : choisissez un client, un article et une quantité pour voir le prix que le système appliquera, avec la condition correspondante.

---

## Référence rapide

| Action | Responsable | Finance | Autres |
|---|:--:|:--:|---|
| Devis, commandes, clients, tarification | ✔ | ✔ | |
| Lancer la production depuis une commande | ✔ | ✔ | |
| Supprimer un client / un fichier client | ✔ | | |
| Préparer des bons de livraison | ✔ | ✔ | Superviseur, Chef d'atelier, Chef magasin |
| Annuler un bon de livraison | ✔ | ✔ | |
| Forcer une livraison au-delà du plafond de crédit | ✔ (et Admin) | | |

## Messages fréquents

| Message | Cause | Que faire |
|---|---|---|
| « Ce devis n'a pas de client : choisissez un client avant de le convertir » | Le devis a été saisi pour un prospect | Modifier le devis et choisir un vrai client |
| « Prix manquant sur : … l'OF serait facturé 0 » | Une ligne n'a pas de prix | Corriger le prix sur la commande |
| « Des ordres de fabrication existent déjà pour cette commande » | La production a déjà été lancée | Ouvrir les ordres de fabrication |
| « Matricule fiscal du client invalide » | Mauvais format de matricule | Utiliser `1234567A/A/M/000` |
| Livraison refusée, plafond de crédit dépassé | Encours + livraison > plafond | Encaisser un paiement, ou demander à un Responsable de forcer |

[← Tous les départements](../README.md)
