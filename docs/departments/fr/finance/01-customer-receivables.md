# 1. Clients : facturation, encaissements et créances

[← Guide Finance](README.md) · Suivant : [Fournisseurs](02-supplier-payables.md)

Rôles : la **Finance** et le **Responsable** font tout ce qui suit, certaines actions étant réservées au Responsable (marquées 🔒). Les administrateurs peuvent tout faire.

## Comment une facture est soldée

Une facture est « payée » quand quatre éléments totalisent son montant (TTC) :

```
payé = argent reçu (virement, espèces, chèque encaissé, traite encaissée)
     + avoirs imputés
     + retenue à la source gardée par le client
     + montants abandonnés
```

L'écran de la facture détaille le total et **met à part les chèques et traites en attente** : ils ne réduisent le solde qu'une fois encaissés.

![Détail d'une facture : totaux, récapitulatif TVA, ce qui attend l'encaissement, historique](../../finance/images/c03-invoice-detail.png)

*Ici FAC-2026-003 a un chèque encaissé (1 269,667 payé) et deux effets en attente (un chèque non échu et une traite) : « dont en attente d'encaissement » montre les 2 539,333 TND promis mais pas encore reçus.*

La liste des factures (**Ventes › Factures & avoirs**) donne la même vue pour toutes les factures, avec les totaux en haut :

![Liste des factures avec totaux](../../finance/images/c01-invoices-list.png)

---

<a id="c1"></a>
## C1. Émettre une facture de vente

**Qui :** Finance, Responsable. **Où :** *Ventes › Factures & avoirs*, ou depuis la commande.

Il y a quatre façons de créer une facture. Choisissez celle qui correspond à la livraison réelle.

| Vous voulez facturer… | Faites ceci |
|---|---|
| **Une commande entière** (OF terminés et lignes de service) | *Ventes › Commandes client*, ouvrez la commande, cliquez **Facturer la commande**. Une seule facture (un seul timbre) pour tout ce qui est terminé et non encore facturé. |
| **Des bons de livraison** livrés | *Factures & avoirs › Nouvelle facture*, source **Depuis des bons de livraison**, choisissez le client, cochez les BL livrés, vérifiez l'aperçu, **Créer la facture**. |
| **Un ordre de fabrication terminé** | *Nouvelle facture*, source **Depuis un ordre de fabrication**, choisissez l'OF terminé. Si son prix est à zéro, l'écran demande d'abord de corriger le prix unitaire (« Fixer le prix sur l'ordre »). |
| **Un acompte** | Sur la page de la commande, section **Acomptes › Facture d'acompte** : un pourcentage de la commande ou un montant HT, une date de facture et une échéance. Cela crée un brouillon. La facture finale affichera ensuite « Acomptes à déduire ». |

![Nouvelle facture : choisir un client et les BL livrés à facturer](../../finance/images/c02-invoice-new.png)

Puis **émettez** la facture :

1. Ouvrez le brouillon (numéroté `PROV-…`).
2. Cliquez **Émettre la facture**, confirmez la date, cliquez **Oui, émettre la facture**.
3. Elle reçoit son numéro définitif (`FAC-2026-008`) et ne peut plus être modifiée.

**Ce que le système fait pour vous**

- Calcule la TVA par ligne (taux propre au produit, sinon taux de la société), la FODEC (1 % sur les produits fabriqués uniquement) et le droit de timbre (1,000 TND).
- Applique le régime du client : *exonéré*, *suspension de TVA* (le numéro et la validité de l'attestation doivent couvrir la date de facture), *export* (pas de TVA, ni FODEC, ni timbre) et *non assujetti* (TVA mais jamais de retenue).
- Échéance = date de facture + délai de paiement du client (ou celui de la société).
- Si le client retient l'impôt à la source, la retenue attendue est enregistrée automatiquement (voir [C10](#c10)).

**Attention**

- **La numérotation est chronologique.** Une facture ne peut pas être émise avec une date antérieure à la dernière facture émise. Sinon le message indique « la numérotation doit rester chronologique : choisissez une date au … ou après ». Émettez les factures dans l'ordre des dates, ou avec la date du jour.
- **Une facture émise n'est jamais supprimée ni modifiée.** Un brouillon peut être annulé (« Annuler le brouillon »). Une facture émise se corrige par un avoir ([C8](#c8)).
- Un mois déjà clôturé refuse les nouvelles factures qui y sont datées.

---

<a id="c2"></a>
## C2. Le client paie par virement ou en espèces

**Qui :** Finance, Responsable. **Où :** *Finance › Comptes clients › Encaissements*.

![Liste des encaissements](../../finance/images/c05-collections.png)

1. Cliquez **Nouvel encaissement**.
2. Choisissez le **Client**. Ses factures ouvertes apparaissent dans le tableau.
3. Réglez le **Mode de règlement** (Virement / Espèces), le **Montant**, la **Date** et une **Référence** (référence du virement).
4. Le montant est réparti automatiquement sur les factures les plus anciennes. Modifiez la colonne **Affecté** si le client a précisé les factures qu'il règle.
5. **Enregistrer**.

![Nouvel encaissement : choisir le client, voir les factures à solder](../../finance/images/c06b-collection-selected.png)

*Résultat :* les soldes des factures baissent, leur statut devient *Partiellement payée* ou *Payée*, et l'argent apparaît au journal de trésorerie à la date du paiement (un virement ou des espèces comptent immédiatement).

**Raccourci pour une facture :** sur la page de la facture, **Enregistrer un paiement** ouvre le même panneau déjà rattaché à cette facture.

![Panneau de paiement ouvert depuis une facture](../../finance/images/c04-record-payment-dialog.png)

> Le panneau vous avertit quand une partie de la facture est déjà couverte par un chèque ou une traite en attente d'encaissement (« ce montant ne peut pas être affecté une seconde fois »). Confirmez cet effet à son encaissement, ou annulez-le dans *Encaissements*, plutôt que d'enregistrer deux fois le même argent.

**Espèces.** Les espèces reçues vont dans la caisse. Quand vous les versez en banque, enregistrez un virement interne, voir [T3](03-treasury-banking.md#t3).

**Rapprochement.** Quand l'argent apparaît sur le relevé bancaire, cliquez le paiement dans *Encaissements* puis **Marquer rapproché** (ou laissez l'import du relevé le faire, voir [T5](03-treasury-banking.md#t5)).

![Détail d'un paiement : changer le statut, marquer rapproché, affecter une avance, annuler](../../finance/images/c06c-payment-detail.png)

---

<a id="c3"></a>
## C3. Le client paie par chèque

**Où :** *Comptes clients › Encaissements › Nouvel encaissement*, mode **Chèque**.

1. Renseignez le client, le montant, la **Référence** = numéro du chèque, la **Banque** = banque du client, et la **Date d'échéance** (la date inscrite sur le chèque, pour les chèques postdatés).
2. Saisissez l'affectation comme en C2 et enregistrez.

Un chèque est d'abord **En attente** : vous l'avez en main mais ce n'est pas encore de l'argent. La facture affiche le montant comme « en attente d'encaissement » et son solde ne baisse pas encore.

**Quand la banque le crédite**, cliquez le paiement dans *Encaissements*, choisissez le statut **Encaissé** et cliquez **Appliquer**. À partir de ce jour le solde de la facture baisse et l'argent compte en trésorerie.

**Si le chèque est impayé**, appliquez le statut **Refusé** (l'écran demande confirmation). La facture redevient due du montant et, s'il avait déjà été compté, une extourne est écrite au journal de trésorerie.

| Statut | Signification | Compte comme payé ? |
|---|---|---|
| En attente | Reçu, pas encore encaissé | Non |
| Reçu | Reçu (virements et espèces sont immédiatement ici) | Oui |
| Encaissé | Crédité par la banque | Oui |
| Refusé | Impayé / rejeté | Non |
| Annulé | Annulé avec un motif | Non |

Un contrôle de doublon vous empêche de saisir deux fois le même numéro de chèque pour le même client et la même banque (vous pouvez confirmer si c'est voulu).

---

<a id="c4"></a>
## C4. Le client paie par traite (lettre de change)

Comme pour un chèque, mode **Traite** : la référence est le numéro de la traite et l'échéance est sa date d'échéance.

Pour plusieurs traites convenues à l'avance, utilisez un **échéancier** ([C7](#c7)) plutôt que de les saisir une à une.

---

<a id="c5"></a>
## C5. Un règlement, plusieurs moyens

**Où :** *Encaissements* (règlement composite), ou *Créances* › client › **Encaisser**.

À utiliser quand un client solde une facture avec, par exemple, **espèces 300 + chèque 500** :

1. Ajoutez une ligne par moyen (espèces, chèque avec son numéro et son échéance, virement…).
2. Affectez le total aux factures.

Chaque ligne devient son propre paiement (`ENC-2026-010` espèces, `ENC-2026-011` chèque). L'argent déjà confirmé (espèces, virement) est appliqué en premier ; la part chèque compte une fois encaissée.

---

<a id="c6"></a>
## C6. Avance

De l'argent reçu **avant** la facture, ou plus que les factures dues.

1. Enregistrez le paiement comme en C2 mais **laissez l'affectation vide** (ou affectez moins que le montant).
2. Le reste est une **avance**. Elle apparaît sur la fiche du client (« Avance (non affecté) ») et dans la liste *Encaissements*, colonne *Avance*.

Pour l'utiliser plus tard : cliquez le paiement dans *Encaissements* et utilisez **Affecter l'avance à des factures** (lettrage d'une avance). Pour la rendre, voir [C9](#c9).

![Créances par client](../../finance/images/c07-receivables.png)

*L'écran Créances : total dû, part non échue et tranches d'ancienneté (1–30, 31–60, 61–90, plus de 90 jours) pour chaque client.*

---

<a id="c7"></a>
## C7. Échéancier de paiement

**Où :** *Comptes clients › Échéanciers*. Pour un client qui négocie un paiement en plusieurs échéances, par traites ou chèques.

![Liste des échéanciers](../../finance/images/c09-plans.png)

1. Cliquez **Nouvel échéancier**, choisissez le **Client** (son total dû s'affiche).
2. Renseignez le **Montant du plan**, un **Acompte** facultatif (premier paiement), la **Première échéance**, le nombre d'échéances et l'intervalle en mois (ou un montant fixe par échéance), l'instrument par défaut (Traite / Chèque / Virement / Espèces) et la banque.
3. Cliquez **Générer les échéances** : le calendrier apparaît. **Modifiez** n'importe quelle date, montant, numéro ou banque. Les lignes chèque et traite exigent leur numéro.
4. Le total des lignes doit égaler le montant du plan. **Enregistrer**.

![Nouvel échéancier : client, montant, nombre d'échéances, instrument](../../finance/images/c10b-plan-selected.png)

*Ce qui se passe :* chaque ligne est enregistrée comme ligne *Placée* et aussi inscrite comme paiement en attente (comme un chèque en C3), donc visible dans les prévisions de trésorerie. Les factures couvertes passent **En règlement**. Rien n'est encore compté comme payé.

![Un échéancier de trois traites mensuelles](../../finance/images/c11-plan-detail.png)

Quand une échéance est payée, ouvrez le plan et cliquez **Encaisser** sur cette ligne : l'argent est appliqué aux factures couvertes, les plus anciennes d'abord. Vous pouvez encore modifier une ligne non encaissée. **Annuler cet échéancier** annule le plan ; les paiements déjà encaissés restent valables.

---

<a id="c8"></a>
## C8. Avoir

**Qui :** Finance, Responsable (l'annulation est 🔒 Responsable). **Où :** la page de la facture.

Utilisez un avoir pour corriger une facture **émise** : marchandises retournées, remise, erreur de prix. Impossible sur un brouillon.

1. Ouvrez la facture, cliquez **Créer un avoir**.
2. Pour chaque ligne, saisissez la **quantité** et le **prix** à créditer, et le sort des marchandises :
   - **Remettre en stock** : les marchandises reviennent en stock sur les lots d'où elles sont sorties.
   - **Perte** : marchandises revenues mais mises au rebut (pas de mouvement de stock, coût conservé).
   - **Sans mouvement de stock** : pas de marchandises, juste une correction de prix ou une remise.
3. Renseignez le **Motif de l'avoir** et la date. **Enregistrer l'avoir**.

![Panneau d'avoir : quantités, prix et destination des marchandises par ligne](../../finance/images/c18-new-credit-note.png)

Règles :

- On ne peut pas créditer plus de marchandises que facturé, ni plus de HT que la ligne.
- **Le timbre n'est jamais crédité.**
- L'avoir solde d'abord sa propre facture. S'il reste quelque chose, cela devient un **crédit client** à appliquer sur une autre facture du même client (« Affecter ») ou à rembourser ([C9](#c9)).
- Un avoir n'est jamais modifié. 🔒 Un Responsable peut l'annuler : les marchandises remises en stock sont ressorties (refusé si elles ont déjà été vendues).
- Les avoirs réduisent la TVA collectée dans la déclaration mensuelle.
- Une facture ayant des avoirs valides ne peut pas être annulée.

La liste de tous les avoirs est l'onglet **Avoirs** de *Factures & avoirs* :

![Liste des avoirs](../../finance/images/c17-credit-notes.png)

---

<a id="c9"></a>
## C9. Rembourser un client

Rendre de l'argent à partir du **solde d'un avoir** ou d'une **avance**, jamais plus que ce qui reste.

1. *Comptes clients › Remboursements › Nouveau remboursement* (ou **Rembourser** dans le panneau du client sur *Créances*).
2. Choisissez le client, **Rembourser depuis** = *un avoir* ou *une avance*, puis le document source.
3. Montant, méthode (virement, chèque, espèces), date, référence et **compte de trésorerie** d'où l'argent sort. **Rembourser**.

![Nouveau remboursement](../../finance/images/c16b-refund-selected.png)

![Liste des remboursements](../../finance/images/c15-refunds.png)

Le remboursement apparaît comme une sortie au journal de trésorerie. 🔒 Un Responsable peut annuler un remboursement.

---

<a id="c10"></a>
## C10. Retenue à la source du client

Certains clients (typiquement des organismes publics) gardent une part de chaque facture et la versent à l'administration fiscale, puis vous remettent un **certificat**. SOFEM suit la retenue et le certificat.

**Paramétrage (une fois par client).** Dans *Ventes › Clients*, cochez **Le client retient l'impôt à la source**.

**Partie automatique.** À l'émission d'une facture pour un tel client dont le TTC (hors timbre) atteint le seuil (1 000 TND par défaut), la retenue attendue est enregistrée (1 % par défaut). Le client paie alors le **net**, et le PDF de la facture indique « Retenue à la source » et « Net à payer ». Cette part de la facture est considérée comme soldée immédiatement.

![Retenues par mois et état des certificats](../../finance/images/c12-withholdings.png)

**À réception du certificat**, ouvrez *Comptes clients › Retenues à la source*, trouvez la ligne (statut **Certificat attendu**) et saisissez le **numéro et la date du certificat** (le statut passe à *Reçu*). Vous pouvez corriger le montant si le client a retenu une autre somme.

**Retenue manuelle** (la règle automatique ne s'est pas appliquée) : **Nouvelle retenue à la source** (ou **Retenue** dans le panneau du client), choisissez la facture, le taux ou le montant, et éventuellement le certificat.

![Nouvelle retenue : choisir la facture](../../finance/images/c13b-withholding-selected.png)

> Sans numéro de certificat, la ligne reste « Certificat attendu » et réduit immédiatement ce que le client doit payer sur la facture. Relancez les certificats manquants : la part TVA de la retenue n'est déduite de votre déclaration mensuelle qu'à réception du certificat (voir [A4](05-accounting-tax-closing.md#a4)).

---

<a id="c11"></a>
## C11. Abandon de créance

🔒 **Responsable uniquement.** Pour un petit écart (arrondi, remise convenue, montant irrécouvrable) que vous décidez de ne plus poursuivre.

1. *Comptes clients › Créances*, cliquez la ligne du client puis **Abandon**. (Le bouton n'apparaît que pour les Responsables et Administrateurs.)
2. Choisissez la **facture**, le montant (vide = tout le solde restant) et le **Motif** (obligatoire).
3. **Abandonner la créance**.

![Panneau d'abandon de créance](../../finance/images/c20-abandon-dialog.png)

L'abandon est numéroté `AB-…`, apparaît dans *Comptes clients › Abandons* et dans l'historique de la facture, et est comptabilisé au compte des pertes. Un Responsable peut l'annuler.

![Liste des abandons](../../finance/images/c14-writeoffs.png)

---

<a id="c12"></a>
## C12. Relancer les mauvais payeurs et plafond de crédit

### Relance

1. *Créances* : les clients sont classés avec leur ancienneté. Le **niveau de relance suggéré** suit la tranche la plus ancienne : niveau 1 (1–30 jours de retard), 2 (31–60), 3 (61–90), 4 (plus de 90).
2. Cliquez la ligne du client puis **Enregistrer une relance**, choisissez le **niveau**, le **canal** (e-mail, téléphone, courrier…), ajoutez des notes et enregistrez.

![Enregistrer une relance](../../finance/images/c21-dunning-dialog.png)

Le panneau du client liste toutes les relances passées, pour que la personne suivante sache ce qui a été dit.

![Panneau du client : factures ouvertes, règlements reçus, actions rapides](../../finance/images/c08-customer-drawer.png)

### Plafond de crédit

- Dans *Ventes › Clients*, renseignez le **Plafond de crédit** du client (vide = pas de plafond) et son **Délai de paiement**.
- **Encours** = ce qui reste dû sur les factures émises, plus les brouillons, plus les BL de stock livrés non encore facturés.
- Le plafond est appliqué **côté serveur à la livraison d'un BL de stock** : si encours + cette livraison dépasse le plafond, la livraison est **refusée (409)**. Un Responsable ou un Administrateur peut la forcer ; la livraison forcée est consignée dans le journal d'activité.

---

<a id="c13"></a>
## C13. Soldes d'ouverture

À la mise en service, ce que chaque client devait déjà sous l'ancien système est saisi comme une **facture d'ouverture** (`OUV-AAAA-NNN`) : un poste ouvert unique que paiements et avoirs peuvent solder. Elle ne porte pas de TVA et est exclue de la déclaration de TVA.

- Elle se crée par l'API (`POST /api/factures/ouverture`, Responsable) ou par l'ancien écran d'administration (*Factures › + Solde d'ouverture*). La nouvelle interface la liste dans *Factures & avoirs* comme les autres factures (voir `OUV-2026-001` dans la liste ci-dessus) mais n'a pas encore de bouton de création.
- Saisissez-la **avant** les premiers vrais paiements, avec l'ancienne date de facture et l'échéance.
- Les soldes d'ouverture des caisses et des comptes bancaires se règlent à la création du compte ([T1](03-treasury-banking.md#t1)).

---

## Référence rapide : qui peut faire quoi (côté client)

| Action | Finance | Responsable | Admin |
|---|:--:|:--:|:--:|
| Créer / émettre factures et avoirs | ✔ | ✔ | ✔ |
| Enregistrer paiements, échéanciers, retenues, remboursements, relances | ✔ | ✔ | ✔ |
| Annuler un avoir, un remboursement, un abandon | | ✔ | ✔ |
| Abandonner un solde | | ✔ | ✔ |
| Forcer une livraison au-delà du plafond de crédit | | ✔ | ✔ |
| Soldes d'ouverture | | ✔ | ✔ |

Des plafonds de montant peuvent aussi s'appliquer : voir *Approbations* dans le [guide 6](06-roles-controls-troubleshooting.md).

[← Guide Finance](README.md) · Suivant : [Fournisseurs](02-supplier-payables.md)
