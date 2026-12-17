# Département Achats : guide utilisateur

[← Tous les départements](../README.md)

**Menu : Achats** : *MRP / Besoins* et *Demandes d'achat* (besoins), *Demandes de prix*, *Bons de commande*, *Bons de réception*, *Factures d'achat* (voir le [guide Finance](../finance/02-supplier-payables.md)), *Fournisseurs*.

**Qui :** le **Chef magasin** et le **Responsable** gèrent les achats. Le **Chef d'atelier** et le **Superviseur** peuvent demander des matières (demande d'achat) et voir les documents d'achat dans le calendrier. La **Finance** enregistre et paie les factures fournisseurs. Un Superviseur ou un Responsable approuve les demandes.

> Les captures proviennent d'une base de démonstration ; l'interface est en français par défaut.

## La chaîne des achats

```
Besoin ─► DEMANDE D'ACHAT (DA) ─► approuvée ─► BON DE COMMANDE (BC) + RÉCEPTION (BR) créés
(MRP, atelier)                                      │
                                      BC envoyé au fournisseur
                                                    │
                  les marchandises arrivent ─► BR confirmé : quantité, PRIX, lot ─► stock mis à jour
                                                    │
                                      facture fournisseur (Finance) ─► paiement (Finance)
```

**Les prix sont saisis à la réception, pas sur la commande.** La commande dit quoi et combien ; la réception enregistre ce qui est réellement arrivé et à quel prix. Ce prix est **figé** à la confirmation de la réception et c'est celui que la Finance facture.

---

## 1. MRP : que faut-il acheter ?

**Où :** *Achats › MRP / Besoins.*

![MRP : matières à réapprovisionner](../../purchasing/images/01-mrp.png)

Le MRP compare, pour chaque matière, ce que vous avez avec ce que demandent les ordres de fabrication ouverts et les règles de réapprovisionnement :

```
disponible = en stock + en commande (bons de commande ouverts) − réservé pour les OF ouverts
si disponible < point de commande  ─►  suggérer d'acheter la quantité manquante,
                                       arrondie au multiple supérieur de la quantité de commande
```

1. Cliquez **Recalculer**. Par défaut seules les matières qui nécessitent un achat sont listées ; cochez **Afficher aussi les articles suffisants** pour les voir toutes.
2. Sur une suggestion, créez sa demande d'achat, ou créez-les toutes d'un coup (« Créer toutes les DA »).

Le point de commande et la quantité de commande se règlent par matière ([guide Stock](../stock/README.md)). Une liste vide (« Aucun article à réapprovisionner ») signifie que chaque matière est au-dessus de son point de commande.

---

## 2. Demandes d'achat (DA)

**Où :** *Achats › MRP / Besoins › Demandes d'achat.*

![Demandes d'achat : urgence, demandeur, bon de commande lié, statut](../../purchasing/images/02-requests.png)

### Demander des matières

1. **Nouvelle demande d'achat**.
2. **Article** (une matière du catalogue), **Désignation**, **Quantité**, **Unité**, **Urgence** (*Normale*, *Urgente*), **Objet**, notes. Reliez-la à un **ordre de fabrication** si elle est destinée à l'un d'eux.
3. **Enregistrer** (`DA-2026-00n`). Choisissez **Brouillon** si elle ne doit pas encore être approuvée.

![Nouvelle demande d'achat](../../purchasing/images/03-new-request.png)

Le Chef d'atelier, le Superviseur, le Chef magasin et le Responsable peuvent créer des demandes. Une demande **ne contient aucun prix**.

### Statuts

| Statut | Signification |
|---|---|
| **Brouillon** | Saisie mais pas envoyée à l'approbation |
| **En attente** | En attente d'approbation |
| **Approuvée** | Approuvée : un bon de commande et une réception existent |
| **Commandée** | Son bon de commande a été passé |
| **Reçue** | Les marchandises ont été reçues |
| **Rejetée** / **Annulée** | Refusée / annulée (un motif est obligatoire pour annuler) |

### Approuver

Le **Responsable** ou le **Superviseur** approuve avec **Approuver** (ou **Approuver avec ce fournisseur** pour choisir le fournisseur), une par une ou plusieurs à la fois (approbation groupée). Deux paramètres de la société peuvent s'appliquer : *approbation automatique en dessous de X TND* (0 = désactivé), et un seuil d'approbation au-dessus duquel seul un Administrateur peut approuver.

**Approuver une demande crée automatiquement deux documents :** un **bon de commande (BC)** en brouillon (quantités seulement, sans prix) et une **réception (BR)** *En attente* (les marchandises sont attendues). Le fournisseur est celui habituel de la matière, ou celui que vous choisissez à l'approbation.

> Annuler une demande qui a un bon de commande ou une réception les annule aussi (sauf si les marchandises ont déjà été reçues).

---

## 3. Demandes de prix

À utiliser pour mettre plusieurs fournisseurs en concurrence avant de commander.

**Où :** *Achats › Demandes de prix.*

![Liste des demandes de prix](../../purchasing/images/04-rfq-list.png)

1. **Nouvelle demande de prix**. Donnez un **Objet**, une **date limite de réponse**, choisissez les **fournisseurs à consulter** (cochez-les) et ajoutez les **lignes** (matière, quantité, unité).
2. Enregistrez. Pour chaque fournisseur, imprimez la **demande en PDF** (matières et quantités, **sans prix**) et envoyez-la.
3. Quand les réponses arrivent, ouvrez la demande et **saisissez l'offre de chaque fournisseur** (prix unitaire, délai). Un fournisseur peut ne chiffrer qu'une partie des lignes. **L'offre la moins chère par ligne est mise en évidence**, à côté du **dernier prix payé**.
4. Choisissez le fournisseur retenu pour chaque ligne et cliquez **Passer les commandes** : SOFEM crée **un bon de commande brouillon par fournisseur retenu**, avec les prix convenus.

![Nouvelle demande de prix](../../purchasing/images/05-rfq-new.png)

Statuts : **Ouverte**, **Commandée**, **Annulée**.

---

## 4. Bons de commande (BC)

**Où :** *Achats › Bons de commande.*

![Bons de commande](../../purchasing/images/06-orders-list.png)

Un bon de commande vient d'une **demande approuvée**, d'une **demande de prix**, ou de **Nouveau bon de commande** :

1. Choisissez le **Fournisseur**, la **Livraison prévue** et les lignes (matière, désignation, quantité, unité).
2. **Aperçu PDF** pour prévisualiser ; **Enregistrer le bon de commande**.

![Nouveau bon de commande](../../purchasing/images/08-order-new.png)

### La page du bon de commande

![Un bon de commande et sa barre de flux : demande, commande, réception, facture fournisseur, paiement](../../purchasing/images/07-order-detail.png)

- **Télécharger le PDF**, ou **Envoyer au fournisseur** (par e-mail).
- Statut : **Brouillon** → **Envoyé** (envoyé au fournisseur) → **Reçu partiellement** → **Reçu**, ou **Annulé**. Vous ne changez un statut à la main qu'entre *Brouillon*, *Envoyé* et *Annulé* ; la réception règle le reste.
- Un bon de commande reçu ne peut plus être modifié. **Annuler** exige un **motif** ; cela annule ses réceptions en attente et libère la demande. Un bon de commande déjà reçu ne peut pas être annulé.

Envoyer un bon de commande passe la demande à *Commandée*.

---

## 5. Réceptions de marchandises (BR)

**Où :** *Achats › Bons de réception.*

![Réceptions : commande, fournisseur, date, montant HT, statut](../../purchasing/images/09-receipts.png)

Une réception attend (**En attente**) dès l'approbation de la demande. Quand les marchandises arrivent :

1. Ouvrez la réception.
2. Pour chaque ligne saisissez la **quantité reçue**, le **prix unitaire** (le prix convenu sur la commande est proposé) et, si la matière est suivie, le **numéro de lot ou de coulée** et la **date de péremption**.
3. Cliquez **Confirmer la réception**.

![Une réception à confirmer](../../purchasing/images/10-receipt-detail.png)

À la confirmation, de façon atomique (tout ou rien) :

- Le **stock augmente** de la quantité reçue, sur le lot saisi.
- Le **coût moyen (CMUP)** de la matière est mis à jour avec le prix.
- Le **prix est figé** sur la ligne de réception.
- La réception devient **Complet**, ou **Partiel** s'il est arrivé moins que commandé : **le reste reste attendu sur une nouvelle réception**.
- Le bon de commande devient *Reçu* ou *Reçu partiellement* ; la demande devient *Reçue*.

**Si la livraison est mauvaise** (mauvaise nuance, abîmée, poids manquant) : contestez la réception (**litige**) pour qu'elle ne puisse pas être facturée avant règlement ([guide Finance](../finance/02-supplier-payables.md#s1)). Pour corriger une erreur, **annulez la réception** avec un motif (le mouvement de stock est extourné).

Ensuite la Finance enregistre la facture fournisseur à partir des réceptions confirmées ([guide Finance](../finance/02-supplier-payables.md#s2)).

---

## 6. Fournisseurs

**Où :** *Achats › Fournisseurs.*

![Fournisseurs](../../purchasing/images/11-suppliers.png)

### Ajouter un fournisseur

1. **Nouveau fournisseur** : **Nom**, contact, téléphone, e-mail, adresse, ville, pays, **Matricule fiscal**.
2. **Statut** (*Actif* / *Inactif*), **Mode de règlement**, **Délai de paiement** (jours ; vide = 30), **TVA par défaut** (vide = taux de la société).
3. **Retenue à la source sur nos paiements** : cochez-la si SOFEM doit retenir l'impôt en payant ce fournisseur, puis choisissez la **nature** (biens et services, honoraires, loyers, non-résident) et éventuellement son propre taux.
4. **Enregistrer** : le code `FOURN-00n` est généré.

![Nouveau fournisseur](../../purchasing/images/12-new-supplier.png)

Des fichiers (contrats, attestations) peuvent être joints à un fournisseur. Le **relevé** et la **situation** du fournisseur (ce que nous devons) sont dans le guide Finance.

---

## Référence rapide

| Action | Chef magasin | Responsable | Chef d'atelier | Superviseur | Finance |
|---|:--:|:--:|:--:|:--:|:--:|
| Créer une demande d'achat | ✔ | ✔ | ✔ | ✔ | |
| Modifier une demande | ✔ | ✔ | ✔ | | |
| **Approuver** des demandes | | ✔ | | ✔ | |
| Demandes de prix, bons de commande, réceptions, fournisseurs | ✔ | ✔ | | | lecture |
| Annuler un document (motif) | ✔ | ✔ | | | |
| Voir les documents d'achat | ✔ | ✔ | ✔ | ✔ | ✔ |
| Enregistrer / payer les factures fournisseurs | | ✔ | | | ✔ |

## Messages fréquents

| Message | Cause | Que faire |
|---|---|---|
| « Montant dépasse le seuil d'approbation — validation DIRECTION requise » | La demande dépasse le seuil d'approbation | Demander à un Administrateur d'approuver |
| « DA approuvée — BC/BR déjà existants » | Le bon de commande existait déjà | Rien : ouvrir la commande |
| Une réception n'est pas proposée à la facturation | Elle est contestée, non confirmée ou déjà facturée | Lever le litige, la confirmer, ou regarder la facture |

[← Tous les départements](../README.md)
