# 5. Comptabilité, immobilisations, fiscalité et clôture mensuelle

[← Guide Finance](README.md) · Précédent : [Charges et paie](04-expenses-payroll.md) · Suivant : [Rôles, contrôles, dépannage](06-roles-controls-troubleshooting.md)

Menu : **Finance › Comptabilité & fiscalité**, quatre onglets : **Comptabilité générale**, **Immobilisations**, **Déclaration mensuelle**, **Clôture mensuelle**. Les factures électroniques ont leur propre entrée de menu : **Finance › E-Facture**.

Rôles : la Finance et le Responsable utilisent tout ceci. 🔒 Clôturer un mois est réservé au Responsable ; forcer une clôture et la rouvrir relèvent de l'Administrateur. L'identité fiscale de la société, le certificat et la connexion TTN sont des paramètres réservés aux administrateurs.

---

<a id="a1"></a>
## A1. Lire la comptabilité

La comptabilité est **générée à partir de vos documents**. Vous ne saisissez jamais une facture deux fois : quand une facture, un règlement ou une fiche de paie est enregistré, ses écritures apparaissent dans le bon journal, toujours en phase avec le document.

![Comptabilité générale : journaux](../../finance/images/a01-journals.png)

| Journal | Contenu |
|---|---|
| **VT** Ventes | Factures émises : débit clients (411) TTC, crédit ventes (701) HT, TVA (4366), FODEC (4368), timbre (4371). Les avoirs dans l'autre sens (709). |
| **AC** Achats | Factures fournisseurs : débit achats (601) HT, TVA déductible (4364), timbre (637), crédit fournisseurs (401). Charges approuvées sur le compte de leur catégorie. Immobilisations sur leur propre compte. |
| **BQ** Banque / **CA** Caisse | Chaque mouvement de banque ou de caisse du journal de trésorerie. |
| **PA** Paie | Chaque fiche validée : brut (640), CNSS (453), IRPP + CSS (4353), net à payer (425) ; CNSS patronale (647), TFP et FOPROLOS (661). |
| **RS** Retenues | Retenue subie sur les factures clients (4351…) et retenue faite sur les règlements fournisseurs (4353). |
| **OD** Opérations diverses | Abandons de créance (654), reclassement d'immobilisations, et écritures saisies à la main. |
| **AN** À-nouveaux | Soldes d'ouverture (factures d'ouverture clients, soldes d'ouverture des comptes). |

Clients et fournisseurs sont comptabilisés sur leur propre compte comptable s'ils en ont un, sinon sur le compte collectif avec leur code comme compte auxiliaire.

Quatre vues :

- **Journaux** : écritures par journal, filtrables (VT, AC, BQ…). Les compteurs indiquent combien d'écritures chacun contient.
- **Grand livre** : chaque ligne des comptes commençant par un numéro que vous saisissez, avec le solde d'ouverture et un solde cumulé.

  ![Grand livre](../../finance/images/a02-ledger.png)

- **Balance** : la balance des comptes, générale ou par compte auxiliaire.

  ![Balance](../../finance/images/a03-balance.png)

- **Plan comptable** : la liste des comptes ; la Finance peut ajouter ou désactiver des comptes.

  ![Plan comptable](../../finance/images/a05-plan.png)

**Exporter les écritures (CSV)** produit un fichier pour le logiciel du comptable : une ligne par ligne d'écriture, un numéro d'écriture séquentiel par journal. La balance a son propre CSV.

---

<a id="a2"></a>
## A2. Écriture comptable manuelle (OD)

Pour ce qui n'est pas un document : une provision, un reclassement, une correction.

**Où :** *Comptabilité générale › Écritures manuelles (OD) › Nouvelle écriture*.

![Écritures manuelles](../../finance/images/a04-od.png)

1. Date, libellé, référence de pièce facultative, journal (OD).
2. Lignes : **compte** (doit exister et être actif dans le plan), compte auxiliaire facultatif, libellé, **débit** ou **crédit**.
3. Le total des débits doit égaler le total des crédits. Enregistrez (`OD-2026-0001`).

Exemple de la capture : un coût d'entretien imputé à tort au compte d'attente 471 est reclassé en 615 : *débit 615 / crédit 471, 600,000*.

Une écriture n'est **jamais modifiée**. Pour l'annuler, utilisez **Annuler** avec un motif.

---

<a id="a3"></a>
## A3. Immobilisations et amortissements

Une immobilisation (machine, véhicule, travaux, informatique…) est enregistrée **à son coût hors TVA déductible** (la TVA non déductible fait partie du coût) et amortie **en linéaire, au prorata des jours**, à partir du jour de mise en service, jusqu'à amortissement complet ou sortie.

![Registre des immobilisations](../../finance/images/a06-fixed-assets.png)

**Ajouter une immobilisation.** *Immobilisations › Nouvelle immobilisation* :

![Nouvelle immobilisation](../../finance/images/a06b-new-asset.png)

1. **Désignation**, **Catégorie** (le compte et le taux sont proposés selon la catégorie, vous pouvez modifier le « Taux / an »).
2. **Date d'acquisition** et **Mise en service** (l'amortissement démarre ce jour-là).
3. **Valeur d'acquisition HT**, **TVA**, TVA déductible ou non, **valeur résiduelle** facultative (ce que le bien est censé valoir en fin de vie, non amorti) et référence de la facture fournisseur.
4. Éventuellement, liez-la à une fiche **machine**. **Enregistrer** (`IMM-2026-0001`).

Une immobilisation achetée via une facture fournisseur déjà saisie est **reclassée** en comptabilité au lieu d'être comptée deux fois, et sa TVA va dans la ligne *TVA déductible - immobilisations* de la déclaration mensuelle.

**Amortissement.** *amortissement cumulé au jour J = base × taux × jours de service jusqu'à J ÷ jours de l'année*, année par année, plafonné à la base amortissable. Le registre montre l'amortissement cumulé et la **valeur nette comptable** ; l'onglet **Tableau annuel** donne l'état annuel (ouverture, acquisitions, sorties, dotation, clôture) par compte pour l'année. L'écriture mensuelle de dotation (débit 681 / crédit 28xx) est générée automatiquement.

**Sortie.** Ouvrez l'immobilisation et utilisez sa section de sortie : choisissez *Cession* (vente, avec le prix de cession), *Rebut* (mise au rebut) ou *Annulation* (saisie par erreur). L'immobilisation quitte ses comptes avec le gain ou la perte.

---

<a id="a4"></a>
## A4. Déclaration fiscale mensuelle

Tout ce que la société déclare et paie **avant le 28 du mois suivant**, sur un seul écran, calculé à partir des documents du mois.

![Déclaration mensuelle : TVA collectée et déductible, TVA à payer, impôts et retenues à payer](../../finance/images/a08-vat.png)

Choisissez l'**Année** et le **Mois**. La page montre :

**TVA**

- **Collectée**, par taux (19 / 13 / 7 %), plus les ventes exonérées, suspendues et à l'export, à partir des factures **émises** (brouillons et annulées exclus) **moins les avoirs**.
- **Déductible** : factures fournisseurs (la TVA de la facture, timbre exclu) moins avoirs fournisseurs, charges déductibles et immobilisations achetées dans le mois. Les marchandises reçues **sans facture** ne sont **pas** déductibles (« pas de facture, pas de déduction ») : une ligne vous les signale (« factures non parvenues »).
- **Moins** le **crédit de TVA** du mois précédent (issu de sa déclaration déposée) et la TVA retenue par les clients publics (certificats **reçus** dans le mois).
- **= TVA à payer**, ou un crédit reporté.

**Autres impôts de la même déclaration**

| Ligne | Base |
|---|---|
| **FODEC** | 1 % collecté sur les produits fabriqués vendus |
| **Droit de timbre** | un par facture émise |
| **Retenue sur fournisseurs** | par nature (biens et services, honoraires, loyers, non-résidents) |
| **Retenue sur salaires** | IRPP + CSS |
| **TFP** et **FOPROLOS** | % des salaires du mois |
| **TCL** | 0,2 % du chiffre d'affaires local TTC |

![Détail de la TVA collectée, facture par facture, avec l'avoir en ligne négative](../../finance/images/a08b-vat-detail.png)

**Boutons**

- **Exporter (CSV)** : les chiffres et le détail.
- **Fichier TEJ (XML)** : les certificats de retenue du mois sous forme du fichier XML importé sur la plateforme **TEJ**. Un contrôle indique d'abord si le fichier peut être construit (nombre de certificats, total retenu, **problèmes** à corriger, comme un matricule fiscal manquant).
- **Marquer déposée** (🔒 Responsable) : une fois la déclaration déposée, cela **fige les chiffres** du mois et reporte son crédit de TVA au mois suivant. Les chiffres en direct restent visibles avec l'écart si des documents ont changé après coup. Pour déposer une déclaration rectificative, un Administrateur utilise **Annuler le dépôt** sur le **dernier** mois déposé.

Un **calendrier fiscal** donne les échéances autour d'aujourd'hui.

> Les taux viennent des paramètres. À confirmer avec le comptable à chaque loi de finances.

---

<a id="a5"></a>
## A5. Factures électroniques pour El Fatoora

Les factures de vente émises **et leurs avoirs** peuvent être exportés en fichiers XML **TEIF 1.8.8**, à signer et déposer sur la plateforme **El Fatoora** (Tunisie TradeNet, TTN). SOFEM garde la trace de ce qui a été soumis, de sorte que ce qui reste est toujours visible.

**Où :** *Finance › E-Facture*.

![E-facture : à soumettre, bloquées, soumises](../../finance/images/a11b-e-invoice-ready.png)

Les trois compteurs : **À soumettre**, **Bloquées (à corriger)**, **Soumises**. Filtrez par *Factures et avoirs / Factures / Avoirs* et par date.

**Documents bloqués.** Un document est bloqué quand une donnée exigée par la TTN est absente ou invalide. La page indique la raison sur le document et dans un bandeau en haut. Cas typiques : **le matricule fiscal de la société est invalide** (un Administrateur le corrige dans *Paramètres* : 13 caractères comme `1234567A/A/M/000`), ou **le matricule fiscal d'un client** est manquant.

![Un état bloqué : le matricule fiscal de la société est invalide, donc tous les documents sont bloqués](../../finance/images/a11-e-invoice-blocked.png)

**Soumettre manuellement (le plus courant)**

1. Cochez les documents (ou **Tout sélectionner**), cliquez **Télécharger les XML (ZIP)** : un fichier XML par document.
2. Signez-les (avec votre DigiGo / clé USB) et déposez-les sur El Fatoora, sauf si un certificat de signature est installé dans SOFEM, auquel cas les fichiers sont déjà signés (XAdES-B).
3. Revenez, sélectionnez les documents, saisissez éventuellement la **référence** TTN, et cliquez **Marquer soumises**. Ils passent dans **Soumises**. **Marquer non soumises** annule.

**Envoi direct à la TTN (facultatif).** Quand un Administrateur a installé le **certificat de signature** (.p12/.pfx) et configuré la **connexion TTN** (environnement, adresse, identifiant, mot de passe), un document peut être envoyé directement depuis SOFEM : il est signé et envoyé, puis la réponse de la TTN est demandée. Un document **validé** par la TTN reçoit sa référence et est marqué soumis ; un document **rejeté** affiche les raisons de la TTN et peut être corrigé puis renvoyé ; les documents encore en traitement peuvent être actualisés. La clé privée du certificat et le mot de passe TTN ne sont jamais affichés.

---

<a id="a6"></a>
## A6. Clôturer le mois

En fin de mois, la clôture **contrôle**, **fige les chiffres** et **verrouille la période**, de sorte que rien de daté dans le mois ne peut plus être créé, modifié ou annulé.

**Où :** *Comptabilité & fiscalité › Clôture mensuelle*. La liste **Mois** propose les mois **terminés** (le mois en cours ne peut pas encore être clôturé).

![Clôture mensuelle : historique, points bloquants, avertissements](../../finance/images/a09-closing.png)

**1. Regardez les contrôles** (« Contrôles avant clôture »)

| Type | Contrôles |
|---|---|
| **Bloquants** (rouge) : la clôture est refusée | Factures encore en **brouillon** ; charges **en attente d'approbation** ou en brouillon ; fiches de paie **non validées** ; employés actifs **sans fiche de paie** ce mois-ci |
| **Avertissements** (orange) : vous pouvez clôturer, mais regardez | Bons de livraison livrés **non facturés** ; mouvements bancaires **non rapprochés** ; caisses **sans arrêté** dans le mois ; factures fournisseurs en retard |

Corrigez-les là où ils se trouvent (émettre ou annuler le brouillon, approuver la charge, valider et payer les fiches, compter la caisse…). Sur la capture, novembre est bloqué par *4 employés actifs sans fiche de paie ce mois-ci* et averti par *2 caisses sans arrêté ce mois*.

**2. Vérifiez les chiffres** (« Chiffres actuels (recalculés) »)

![Les chiffres du mois : résultat, TVA, trésorerie en fin de mois, encours](../../finance/images/a09c-closing-figures.png)

- **Résultat de gestion** = ventes HT − avoirs − achats HT (factures fournisseurs + réceptions non encore facturées − avoirs fournisseurs) − charges HT − paie (brut + CNSS patronale) − dotations aux amortissements. *La variation de stock n'est pas incluse* : c'est un chiffre de gestion à comparer avec le résultat comptable, pas le résultat comptable lui-même. La marge sur les marchandises vendues depuis le stock est montrée à part.
- La TVA du mois, le **solde de trésorerie de chaque compte en fin de mois**, et les **soldes clients et fournisseurs** au moment de la clôture.

**3. Clôturez.** Cliquez **Clôturer le mois**. 🔒 Un Responsable peut clôturer s'il n'y a aucun point bloquant ; seul un **Administrateur** peut forcer malgré des points bloquants (la clôture forcée est tracée). Les chiffres sont **conservés** (la page affiche alors « Chiffres figés à la clôture ») et le verrou de période passe au **dernier jour du mois**.

**4. Rouvrez** (🔒 Administrateur) : uniquement le **dernier mois clôturé**, avec un **motif** ; le verrou revient au mois clos précédent. Le tableau d'historique montre qui a clôturé et rouvert quel mois, et pourquoi.

Export CSV des chiffres (ceux conservés pour un mois clos).

---

## Ordre de travail de fin de mois (suggéré)

1. Émettre ou annuler chaque facture en brouillon ; livrer et facturer ce qui a été livré.
2. Enregistrer les factures fournisseurs du mois ([S2](02-supplier-payables.md#s2)).
3. Approuver, puis payer, les charges ; générer les récurrentes ([E4](04-expenses-payroll.md#e4)).
4. Faire la paie : préparer, modifier, valider, payer ([P4](04-expenses-payroll.md#p4)–[P6](04-expenses-payroll.md#p6)).
5. Compter les caisses ([T4](03-treasury-banking.md#t4)) ; importer et rapprocher les relevés bancaires ([T5](03-treasury-banking.md#t5)).
6. Revoir la comptabilité, passer les écritures manuelles ([A2](#a2)), vérifier l'amortissement des immobilisations.
7. Ouvrir la **déclaration mensuelle** ([A4](#a4)), la vérifier, exporter le fichier TEJ, la déposer et cliquer **Marquer déposée**.
8. Soumettre les factures électroniques ([A5](#a5)).
9. **Clôturer le mois** ([A6](#a6)).

[← Guide Finance](README.md) · Précédent : [Charges et paie](04-expenses-payroll.md) · Suivant : [Rôles, contrôles, dépannage](06-roles-controls-troubleshooting.md)
