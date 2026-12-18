# Département Finance : guide utilisateur

[← Tous les départements](../README.md)

Comment la Finance utilise SOFEM, cas par cas, avec captures d'écran et instructions pas à pas.

> **À propos des captures.** Elles proviennent d'une base de démonstration (clients, fournisseurs et montants fictifs), connecté avec le rôle qui fait normalement le travail (Finance, ou Responsable lorsque l'action lui est réservée). L'interface est en français par défaut ; le sélecteur **FR / EN** de la page d'accueil change la langue.

## Où se trouve la Finance dans le menu

| Groupe du menu | Écran (onglet) | À quoi il sert | Guide |
|---|---|---|---|
| **Ventes** | Factures & avoirs (Factures, Avoirs) | Émettre les factures de vente et les avoirs | [01](01-customer-receivables.md) |
| **Finance › Comptes clients** | Créances, Encaissements, Échéanciers, Retenues à la source, Abandons, Remboursements | Tout ce que les clients doivent et paient | [01](01-customer-receivables.md) |
| **Achats** | Factures d'achat | Enregistrer les factures fournisseurs | [02](02-supplier-payables.md) |
| **Finance › Règlements fournisseurs** | liste + « Nouveau règlement » | Payer les fournisseurs | [02](02-supplier-payables.md) |
| **Finance › Banque & caisse** | Comptes et caisse, Trésorerie, Chèques et traites | Caisses, comptes bancaires, rapprochement, impression des chèques | [03](03-treasury-banking.md) |
| **Finance › Charges & paie** | Charges, Paie (Salaires du mois, Avances, Livre & états, Virements, Attestations) | Dépenses courantes, salaires, fiches de paie, livre de paie, ordres de virement, attestations | [04](04-expenses-payroll.md) |
| **Personnel › Employés** | Employés | La fiche employé (identité, contrat, régime, banque, famille) | [04](04-expenses-payroll.md#p2) |
| **Finance › Comptabilité & fiscalité** | Comptabilité générale, Immobilisations, Déclaration mensuelle, Clôture mensuelle | Grand livre, immobilisations, déclaration fiscale mensuelle, clôture du mois | [05](05-accounting-tax-closing.md) |
| **Finance › Comptabilité & fiscalité** | Paramètres financiers | Tous les taux, barèmes, échéances et comptes de paie datés ; la liste des banques | [07](07-financial-parameters.md) |
| **Finance › E-Facture** | une page | Factures électroniques pour la plateforme El Fatoora (TTN) | [05](05-accounting-tax-closing.md) |
| **Ma journée › Approbations** | une page | Documents en attente d'une approbation supérieure | [06](06-roles-controls-troubleshooting.md) |

Qui peut faire quoi, les contrôles qui protègent la comptabilité et un tableau de dépannage sont dans le [guide 06](06-roles-controls-troubleshooting.md).

## Tous les cas, en un coup d'œil

| # | Cas | Guide |
|---|---|---|
| **Clients** | | |
| C1 | Émettre une facture de vente (depuis une commande, des BL, un acompte, un solde d'ouverture) | [01](01-customer-receivables.md#c1) |
| C2 | Le client paie par virement ou en espèces | [01](01-customer-receivables.md#c2) |
| C3 | Le client paie par chèque | [01](01-customer-receivables.md#c3) |
| C4 | Le client paie par traite (lettre de change) | [01](01-customer-receivables.md#c4) |
| C5 | Un règlement, plusieurs moyens (espèces + chèque…) | [01](01-customer-receivables.md#c5) |
| C6 | Avance (argent reçu avant la facture) | [01](01-customer-receivables.md#c6) |
| C7 | Échéancier de paiement | [01](01-customer-receivables.md#c7) |
| C8 | Avoir | [01](01-customer-receivables.md#c8) |
| C9 | Rembourser un client | [01](01-customer-receivables.md#c9) |
| C10 | Retenue à la source du client | [01](01-customer-receivables.md#c10) |
| C11 | Abandonner un petit solde impayé (abandon de créance) | [01](01-customer-receivables.md#c11) |
| C12 | Relancer les mauvais payeurs et surveiller le plafond de crédit | [01](01-customer-receivables.md#c12) |
| C13 | Soldes d'ouverture (reprise de ce que les clients devaient avant SOFEM) | [01](01-customer-receivables.md#c13) |
| **Fournisseurs** | | |
| S1 | Contester une réception de marchandises (litige) | [02](02-supplier-payables.md#s1) |
| S2 | Enregistrer une facture fournisseur à partir des réceptions | [02](02-supplier-payables.md#s2) |
| S3 | Enregistrer une facture fournisseur directe (service, outil) | [02](02-supplier-payables.md#s3) |
| S4 | Payer un fournisseur (virement, espèces, chèque, traite, retenue) | [02](02-supplier-payables.md#s4) |
| S5 | Chèque ou traite émis : débité ou rejeté | [02](02-supplier-payables.md#s5) |
| S6 | Avoir fournisseur | [02](02-supplier-payables.md#s6) |
| S7 | Que devons-nous, et quand | [02](02-supplier-payables.md#s7) |
| **Trésorerie** | | |
| T1 | Ouvrir un compte bancaire ou une caisse | [03](03-treasury-banking.md#t1) |
| T2 | Lire le journal d'un compte | [03](03-treasury-banking.md#t2) |
| T3 | Virement entre comptes / versement d'espèces en banque | [03](03-treasury-banking.md#t3) |
| T4 | Compter la caisse (arrêté de caisse) | [03](03-treasury-banking.md#t4) |
| T5 | Rapprochement bancaire | [03](03-treasury-banking.md#t5) |
| T6 | Frais bancaires et autres mouvements manuels | [03](03-treasury-banking.md#t6) |
| T7 | Imprimer un chèque ou une traite sur le formulaire de la banque | [03](03-treasury-banking.md#t7) |
| T8 | Prévoir les entrées et sorties d'argent | [03](03-treasury-banking.md#t8) |
| **Charges et paie** | | |
| E1 | Saisir une charge | [04](04-expenses-payroll.md#e1) |
| E2 | Approuver ou refuser une charge | [04](04-expenses-payroll.md#e2) |
| E3 | Payer une charge | [04](04-expenses-payroll.md#e3) |
| E4 | Charges récurrentes (loyer…) | [04](04-expenses-payroll.md#e4) |
| P1 | Avant la première paie : la liste de configuration (40 h / 48 h, CNSS employeur, signataires…) | [04](04-expenses-payroll.md#p1) |
| P2 | La fiche employé (contrat, enfants, régime, banque et RIB) | [04](04-expenses-payroll.md#p2) |
| P3 | Avance sur salaire | [04](04-expenses-payroll.md#p3) |
| P4 | Préparer le mois et modifier les brouillons (heures sup. en heures, primes exceptionnelles) | [04](04-expenses-payroll.md#p4) |
| P5 | Valider les fiches 🔒 | [04](04-expenses-payroll.md#p5) |
| P6 | Payer les fiches (impôt à la date de paiement, recalcul) | [04](04-expenses-payroll.md#p6) |
| P7 | Annuler une fiche 🔒 | [04](04-expenses-payroll.md#p7) |
| P8 | Imprimer les fiches de paie (français, français + arabe, PDF / ZIP groupé) | [04](04-expenses-payroll.md#p8) |
| P9 | Livre de paie (PDF / Excel / CSV) et état mensuel | [04](04-expenses-payroll.md#p9) |
| P10 | Ordre de virement à la banque | [04](04-expenses-payroll.md#p10) |
| P11 | Attestations (travail, salaire, certificat de travail) | [04](04-expenses-payroll.md#p11) |
| P12 | État de rattrapage de l'assurance perte d'emploi | [04](04-expenses-payroll.md#p12) |
| P13 | Les salaires de décembre 2026 | [04](04-expenses-payroll.md#p13) |
| P14 | Verrous : mois déclarés et périodes clôturées | [04](04-expenses-payroll.md#p14) |
| P15 | Déclaration CNSS trimestrielle (Excel, PDF, échéance) | [04](04-expenses-payroll.md#p15) |
| **Comptabilité, fiscalité, clôture** | | |
| A1 | Lire la comptabilité (journaux, grand livre, balance) | [05](05-accounting-tax-closing.md#a1) |
| A2 | Écriture comptable manuelle (OD) | [05](05-accounting-tax-closing.md#a2) |
| A3 | Immobilisations et amortissements | [05](05-accounting-tax-closing.md#a3) |
| A4 | Déclaration fiscale mensuelle (TVA, FODEC, timbre, retenues…) | [05](05-accounting-tax-closing.md#a4) |
| A5 | Factures électroniques pour El Fatoora | [05](05-accounting-tax-closing.md#a5) |
| A6 | Clôturer le mois (et le rouvrir) | [05](05-accounting-tax-closing.md#a6) |
| **Paramètres financiers** | | |
| F1 | Lire les valeurs en vigueur à une date | [07](07-financial-parameters.md#f1) |
| F2 | Le badge « À CONFIRMER » | [07](07-financial-parameters.md#f2) |
| F3 | Voir l'historique d'une valeur | [07](07-financial-parameters.md#f3) |
| F4 | Saisir une nouvelle valeur datée | [07](07-financial-parameters.md#f4) |
| F5 | Verrous | [07](07-financial-parameters.md#f5) |
| F6 | Réglages déplacés ici | [07](07-financial-parameters.md#f6) |
| F7 | Banques | [07](07-financial-parameters.md#f7) |
| F8 | La liste de configuration de la paie | [07](07-financial-parameters.md#f8) |

## Le trajet de l'argent

```
Devis ─► Commande ─► OF ─► Bon de livraison ─► FACTURE DE VENTE ─► Règlement client ─┐
                                                   │   avoir / remboursement /       │
                                                   │   retenue / abandon             │
Demande d'achat ─► Bon de commande ─► Réception ─► FACTURE FOURNISSEUR ─► Paiement ──┤
Charges ─► approbation ─► paiement ──────────────────────────────────────────────────┤
Paie : avance / fiche de paie ─► paiement ───────────────────────────────────────────┤
                                                                                     ▼
                                     JOURNAL DE TRÉSORERIE (caisses, banques) ─► rapprochement
                                                                                     │
                      Les écritures comptables sont générées à partir de tous ces documents
                                                                                     ▼
                                    Déclaration mensuelle ─► Clôture du mois (verrouille le mois)
```

Trois principes traversent tout le module :

1. **Rien ne se modifie après coup, on corrige.** Une facture émise n'est jamais altérée : on émet un avoir. Un paiement s'annule avec un motif, et l'annulation est une écriture d'extourne, pas une suppression.
2. **Tout est en TND avec trois décimales** (millimes), numéroté `PRÉFIXE-ANNÉE-NUMÉRO` (`FAC-2026-001`, `ENC-2026-004`…).
3. **Les mois clos sont verrouillés.** Une fois un mois clôturé, aucun document daté de ce mois ne peut être créé, modifié ou annulé (voir [A6](05-accounting-tax-closing.md#a6)).

### Numéros de documents

| Préfixe | Document | Préfixe | Document |
|---|---|---|---|
| `PROV-` | Facture en brouillon (provisoire) | `PF-` | Règlement fournisseur |
| `FAC-` | Facture de vente émise | `RS-` | Retenue faite sur un règlement fournisseur |
| `AV-` | Avoir client | `AVF-` | Avoir fournisseur |
| `ENC-` | Encaissement client | `DEP-` | Charge (dépense) |
| `ECH-` | Échéancier | `AVS-` | Avance sur salaire |
| `RB-` | Remboursement client | `SAL-` | Fiche de salaire |
| `AB-` | Abandon de créance | `VI-` | Virement interne |
| `OUV-` | Solde d'ouverture | `AC-` | Arrêté de caisse |
| `FA-` | Facture fournisseur | `OD-` | Écriture comptable manuelle |
| `IMM-` | Immobilisation | `OV-` | Ordre de virement des salaires |
| `ATT-` | Attestation (travail, salaire, certificat de travail) | | |

### Taux et paramètres fiscaux par défaut

Les taux, taxes et seuils sont des **paramètres financiers datés** dans **Comptabilité & fiscalité › Paramètres financiers**, modifiés par la Finance ou un Administrateur avec une date d'effet et une source ([07](07-financial-parameters.md)). À confirmer avec le comptable à chaque loi de finances. Valeurs livrées avec l'application :

| Paramètre | Valeur par défaut | Onglet |
|---|---|---|
| Taux de TVA | 19 % (aussi 13 % et 7 % par produit/ligne) | Fiscalité ventes / achats |
| FODEC | 1 % sur les produits fabriqués (pas sur les services, pas à l'export) | Fiscalité ventes / achats |
| Droit de timbre | 1,000 TND par facture (pas à l'export) | Fiscalité ventes / achats |
| Retenue à la source du client | 1 % lorsque la facture (TTC hors timbre) atteint 1 000 TND | Fiscalité ventes / achats |
| Retenue que nous faisons aux fournisseurs | 1 % sur les achats ≥ 1 000 TND ; 10 % honoraires et commissions ; 10 % loyers ; 15 % non-résidents | Fiscalité ventes / achats |
| Paiement fournisseur en espèces | confirmation demandée à partir de 5 000 TND | Fiscalité ventes / achats |
| Seuil d'approbation des charges | 500 TND TTC | Fiscalité ventes / achats |
| Paie : CNSS, barème IRPP, CSS, TFP, FOPROLOS, SMIG (40 h et 48 h), heures sup. | valeurs datées : lisez-les à l'écran, à la date voulue | Paie & CNSS, IRPP & CSS, Taxes employeur, SMIG-SMAG, Heures sup & majorations |
