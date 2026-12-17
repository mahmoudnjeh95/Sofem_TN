# 2. Fournisseurs : factures, règlements et dettes

[← Guide Finance](README.md) · Précédent : [Clients](01-customer-receivables.md) · Suivant : [Trésorerie](03-treasury-banking.md)

Rôles : la **Finance** et le **Responsable** enregistrent et paient les factures fournisseurs. Le **Chef magasin** gère les achats (demandes, appels d'offres, commandes, réceptions, fiches fournisseurs) et peut consulter les factures. Annuler un règlement ou un avoir fournisseur est 🔒 Responsable.

> **Deux interfaces.** La nouvelle interface (React, `/app`) couvre le flux courant : réceptions → factures fournisseurs → règlements. Quelques cas fournisseurs (contester une réception, factures directes, chèques émis, avoirs fournisseurs, certificats de retenue, ancienneté) sont encore dans l'ancienne interface d'administration (`/admin`, thème sombre) ou dans l'API. Chaque cas ci-dessous dit où il se trouve.

## La chaîne achat-paiement

```
Demande d'achat (DA) ─► approuvée ─► Bon de commande (BC) + Réception (BR) créés
                                          │
        BR confirmé (quantité, prix, lot) ─► stock mis à jour, prix figé
                                          │            └─ contesté ? (litige) ─► non facturable
                                          ▼
                    FACTURE FOURNISSEUR (FA) à partir d'un ou plusieurs BR
                                          ▼
          RÈGLEMENT (PF) : virement / espèces / chèque / traite (+ retenue RS) ─► trésorerie
                                          ▼
                       Avoir fournisseur (AVF) si des marchandises repartent ou une remise est accordée
```

Les prix sont saisis **à la réception**, pas sur la commande, et figés à la confirmation de la réception. La facture fournisseur reprend ces prix figés : ce que vous devez est ce que vous avez reçu.

![Factures fournisseurs (nouvelle interface)](../../finance/images/s02-supplier-invoices.png)

---

<a id="s1"></a>
## S1. Contester une réception (litige)

**Où :** ancien `/admin` › *Bons de réception*, ou `POST /api/achats/br/{id}/litige`. **Qui :** Responsable, Chef magasin, Finance.

Quand la livraison est mauvaise (mauvaise nuance, tôles abîmées, poids manquant), **contestez la réception** en indiquant un motif. La réception reste en stock mais **ne peut pas être facturée** tant que le litige n'est pas levé.

![Liste des réceptions : BR-2026-002 porte une étiquette « litige » et un bouton « Lever litige »](../../finance/images/legacy-s17-br-list.png)

1. Dans la ligne de la réception, cliquez **⚠ Contester** et indiquez le motif.
2. L'écran de facturation affiche alors « 1 réception en litige, non facturable ».
3. Une fois le différend réglé avec le fournisseur, cliquez **✓ Lever litige**, puis facturez.

---

<a id="s2"></a>
## S2. Enregistrer une facture fournisseur à partir des réceptions

**Où :** *Achats › Factures d'achat › Nouvelle facture d'achat*. **Qui :** Finance, Responsable.

![Formulaire de nouvelle facture fournisseur](../../finance/images/s03-new-supplier-invoice.png)

1. Choisissez le **Fournisseur** (seuls apparaissent ceux qui ont des réceptions confirmées, non contestées et pas encore facturées).
2. Cochez les réceptions à facturer (une facture peut couvrir plusieurs réceptions du même fournisseur ; une réception n'est facturée qu'une fois).
3. Saisissez le **numéro de facture du fournisseur** et la **date**. L'**échéance** est la date plus le délai de paiement du fournisseur (30 jours par défaut).
4. Saisissez le **total TTC imprimé sur la facture papier** (et, s'ils diffèrent, le HT et la TVA imprimés). L'écran montre l'écart avec ce que SOFEM a calculé, de sorte que l'arrondi d'un fournisseur est visible.
5. TVA : le taux par défaut du fournisseur, sinon celui de la société ; modifiable par ligne. Le droit de timbre est ajouté.
6. **Créer la facture d'achat**.

![Détail d'une facture fournisseur : prix figés, TVA, règlements](../../finance/images/s04-supplier-invoice-detail.png)

Les marchandises reçues **sans facture** ne donnent pas droit à déduction de TVA dans la déclaration mensuelle : elles sont listées à part comme « factures non parvenues » jusqu'à l'enregistrement de la facture.

---

<a id="s3"></a>
## S3. Enregistrer une facture fournisseur directe

Pour un service, un outil ou un petit achat **sans bon de commande** (transport, outil, réparation).

**Où :** ancien `/admin` › *Factures d'achat › + Facture Achat › Directe*, ou `POST /api/achats/fa`.

Choisissez le fournisseur, la **catégorie** (outillage, services, fournitures, maintenance, autre) et les lignes (désignation, quantité, prix unitaire). Elle apparaît dans la liste comme « Directe · SERVICES ».

![Factures d'achat, vue ancienne interface : factures sur réceptions et directes, avec boutons « Régler le reste »](../../finance/images/legacy-s16-fa-list.png)

---

<a id="s4"></a>
## S4. Payer un fournisseur

**Où :** *Finance › Règlements fournisseurs › Nouveau règlement*. **Qui :** Finance, Responsable.

![Liste des règlements fournisseurs](../../finance/images/s05-supplier-payments.png)

1. Cliquez **Nouveau règlement** et choisissez le **Fournisseur**. Ses factures ouvertes apparaissent.
2. Dans **Moyens de paiement**, ajoutez une ligne par moyen : **Virement**, **Espèces**, **Chèque**, **Traite**. Chèques et traites exigent un **numéro**, une **banque** et une **échéance**.
3. Si le fournisseur est soumis à **retenue à la source** (case cochée sur sa fiche), une case **Retenue à la source** apparaît, pré-cochée, avec le taux et le montant (par exemple 1 % de 1 487,500 = 14,875). **La retenue est déduite de ce que vous payez au fournisseur** ; vous la reversez à l'administration fiscale avec votre déclaration mensuelle.
4. Le montant est réparti sur les factures les plus anciennes d'abord (« vide = plus ancienne échéance d'abord »). Modifiez **Affecté** pour choisir les factures.
5. **Enregistrer le règlement**.

![Nouveau règlement fournisseur : fournisseur choisi, retenue proposée](../../finance/images/s06b-supplier-payment-selected.png)

*Exemple :* pour payer FA-2026-001 (TTC 2 285,800) par chèque : la retenue de 1 % (22,858) est conservée, le chèque est établi pour **2 262,942**, et les deux soldent la facture (`PF-2026-003`).

Bon à savoir :

- Les **espèces** au-delà du plafond de la société (5 000 TND par défaut) demandent une confirmation.
- Un règlement non entièrement affecté laisse une **avance** chez le fournisseur, utilisable plus tard sur une facture.
- Un **chèque ou une traite solde la facture dès l'émission**, mais **l'argent ne sort de la banque que lorsque la banque le débite** (voir S5).
- Taux de retenue : 1 % pour les achats de biens et services à partir de 1 000 TND ; 10 % honoraires, commissions et loyers ; 15 % non-résidents. La fiche fournisseur peut porter sa propre nature et son propre taux.
- 🔒 Un Responsable peut annuler un règlement (avec un motif) ; l'annulation est une écriture d'extourne.

![Détail d'un règlement](../../finance/images/s07-supplier-payment-detail.png)

L'onglet *Règlements* de l'ancienne interface liste chaque règlement avec ses moyens et les factures soldées :

![Onglet règlements (ancienne interface) : PF-2026-003 = retenue 22,858 + chèque 2 262,942](../../finance/images/legacy-s11-sp-reglements.png)

---

<a id="s5"></a>
## S5. Un chèque ou une traite émis est débité ou rejeté

**Où :** ancien `/admin` › *Règlements fournisseurs › Effets émis*, ou `PUT /api/achats/paiements/lignes/{id}/effet`.

![Chèques émis en attente de débit](../../finance/images/legacy-s12-sp-effets.png)

- Quand la banque l'a débité, cliquez **Débité**. L'argent sort alors du compte au journal de trésorerie à cette date.
- Si la banque le renvoie ou si le chèque est annulé, cliquez **Rejeté** (avec un motif) : le montant est retiré de la facture et le fournisseur est de nouveau créancier.

D'ici là, le chèque figure dans les prévisions de trésorerie comme une sortie à son échéance ([T8](03-treasury-banking.md#t8)).

Pour imprimer le chèque ou la traite sur le formulaire de la banque, voir [T7](03-treasury-banking.md#t7).

---

<a id="s6"></a>
## S6. Avoir fournisseur

**Où :** ancien `/admin` › *Règlements fournisseurs › Avoirs fournisseurs* (bouton **↩ Avoir fournisseur**), ou `POST /api/achats/avoirs`.

À utiliser quand des marchandises repartent chez le fournisseur ou qu'il accorde une remise.

1. Choisissez le fournisseur et (facultatif) la facture concernée, ainsi que la référence de l'avoir chez le fournisseur.
2. Pour chaque ligne : matière, quantité, prix unitaire HT, taux de TVA et sort des marchandises : **RETOURNER** (renvoyées, sorties du stock, depuis un lot donné) ou **AUCUN** (simple réduction de prix).
3. Enregistrez (`AVF-2026-001`). L'avoir solde d'abord sa facture ; le reste devient un **crédit chez le fournisseur** applicable à une autre facture.

![Avoirs fournisseurs](../../finance/images/legacy-s13-sp-avoirs.png)

🔒 Un Responsable peut l'annuler : les marchandises renvoyées reviennent en stock et les affectations sont retirées. Les avoirs fournisseurs réduisent la TVA déductible dans la déclaration mensuelle.

---

<a id="s7"></a>
## S7. Que devons-nous, et quand

Trois vues de l'ancienne page *Règlements fournisseurs* répondent :

**Échéancier** : les factures à payer par échéance sur 90 jours (en retard d'abord) et vos chèques/traites émis non encore débités, regroupés par semaine.

![Échéancier de paiement](../../finance/images/legacy-s10-sp-echeancier.png)

**Balance fournisseurs** : ce que SOFEM doit à chaque fournisseur, par ancienneté après l'échéance (non échu, 1–30, 31–60, 60+ jours). **Relevé** donne un relevé fournisseur avec solde cumulé : factures (nous devons plus), règlements, avoirs, effets rejetés.

![Balance fournisseurs et ancienneté](../../finance/images/legacy-s15-sp-balance.png)

**Retenues à la source** : les retenues faites par SOFEM, par mois, avec le total à déclarer et un **certificat** (PDF) à remettre à chaque fournisseur.

![Retenues faites sur les règlements fournisseurs](../../finance/images/legacy-s14-sp-retenues.png)

---

## Référence rapide : côté fournisseur

| Action | Chef magasin | Finance | Responsable | Interface |
|---|:--:|:--:|:--:|---|
| Demander, commander, réceptionner | ✔ | | ✔ | nouvelle |
| Contester / lever un litige | ✔ | ✔ | ✔ | ancienne |
| Enregistrer une facture fournisseur | | ✔ | ✔ | nouvelle |
| Facture directe | | ✔ | ✔ | ancienne |
| Payer un fournisseur | | ✔ | ✔ | nouvelle |
| Chèque émis débité / rejeté | | ✔ | ✔ | ancienne |
| Avoir fournisseur | | ✔ | ✔ | ancienne |
| Annuler un règlement / un avoir | | | ✔ | ancienne |

[← Guide Finance](README.md) · Précédent : [Clients](01-customer-receivables.md) · Suivant : [Trésorerie](03-treasury-banking.md)
