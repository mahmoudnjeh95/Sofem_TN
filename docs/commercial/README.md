# Documents commerciaux SOFEM

Modèles de contrats et grille tarifaire pour vendre SOFEM, en **abonnement hébergé** ou en **licence installée chez le client avec maintenance**, par un prestataire **personne physique**, en droit tunisien.

> **À faire relire par un avocat et un expert-comptable tunisiens avant la première signature.** Les passages entre crochets [ ] sont à compléter ou à choisir.

| N° | Document | Pour |
|---|---|---|
| 01 | [Conditions générales d'abonnement](01-conditions-generales-abonnement.md) | Abonnement hébergé |
| 02 | [Contrat de licence et de maintenance](02-contrat-licence-maintenance.md) | Installation chez le client |
| 03 | [Annexe : protection des données personnelles](03-annexe-protection-donnees.md) | Les deux (loi organique 2004-63, INPDP) |
| 04 | [Annexe : niveaux de service et support](04-annexe-niveaux-de-service.md) | Les deux (disponibilité et sauvegardes : abonnement seulement) |
| 05 | [Bon de commande](05-bon-de-commande.md) | Les deux : formule, édition, prix, signatures |
| 06 | [Grille tarifaire](06-grille-tarifaire.md) | À remettre aux prospects |
| — | [Note interne : tarification et conformité](INTERNE-tarification-et-conformite.md) | **Interne uniquement** : justification des prix, sources, écarts à combler, statut fiscal, INPDP |

**Pour un abonnement**, remettre : 06 (avant), puis 05 + 01 + 03 + 04 à signer.
**Pour une licence**, remettre : 06 (avant), puis 05 + 02 (avec ses conditions particulières) + 03 + 04 à signer.

## Versions PDF et Word

```
node scripts/build_guide_pdfs.cjs commercial
```

produit `export/*.pdf` et `export/*.docx` (Word, pour compléter les crochets ou envoyer à l'avocat). Le dossier `export/` n'est pas versionné. La note interne n'est jamais exportée.
