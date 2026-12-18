# Note interne : tarification et conformité (à ne pas remettre aux clients)

*Rédigée le 18/12/2026. À relire avec un **expert-comptable** et un **avocat** tunisiens avant la première vente. Ce n'est pas un avis juridique ou fiscal.*

## 1. Comment les prix ont été fixés

### Le marché (prix publics relevés en décembre 2026, HT)

| Éditeur | Modèle | Prix | Source |
|---|---|---|---|
| IBRA Cloud | Abonnement | 59 / 119 / 229 TND par mois | [ibra.tn](https://ibra.tn/) |
| SADIM | Abonnement | 39 / 89 / 179 TND par mois | [sadim.tn](https://sadim.tn/) |
| eFactureTN | Abonnement | 49 / 95 TND par mois | [efacturetn.com](https://efacturetn.com/fr/blog/erp-traditionnel-vs-erp-cloud-tunisie-pme) |
| ERP cloud pour PME (fourchette) | Abonnement | 60 à 400 TND par mois | [swifto.io](https://www.swifto.io/en/blog/prix-erp-tunisie.html) |
| Lexa ERP (industrie) | Licence | Mini 4 600, Pro 12 000, Max 40 000 TND + maintenance optionnelle | [lexa.tn/prix](https://lexa.tn/prix) |
| Sage | Licence via revendeurs | Pas de prix public en TND | [sage.com](https://www.sage.com/fr-ma/logiciels-gestion-commerciale/) |

### Le positionnement

Les offres à 40–230 TND par mois sont surtout de la **gestion commerciale et de la facturation**. SOFEM couvre en plus la **GPAO** (OF, gammes, planification, atelier, MRP), la **qualité**, la **maintenance**, la **paie avec la CNSS**, la **comptabilité** et la **facturation électronique TTN**, avec une interface en **arabe**. Il se place donc au-dessus des outils de facturation et au niveau des ERP industriels (Lexa Pro/Max), avec l'avantage d'un abonnement hébergé.

- **Essentiel 290 TND/mois** : un peu au-dessus du haut de gamme « facturation » (IBRA 229), justifié par le stock, les achats et la fiscalité complète. C'est le point d'entrée pour vendre ensuite l'édition Industrie.
- **Industrie 590 TND/mois** : le cœur de cible (PME industrielle de 10 à 50 salariés). Sur 3 ans : 590 × 36 + 2 500 = **23 740 TND**, comparable à une licence Lexa Pro avec 3 ans de maintenance.
- **Industrie+ 990 TND/mois** : pour les clients qui exigent la TTN, les approbations et un support prioritaire.
- **Licence** : 18 000 TND (Industrie) + 18 % par an. L'abonnement équivaut à la licence au bout d'environ 4 ans (590 × 12 = 7 080/an contre 18 000 + 3 240/an). Volontairement : **l'abonnement doit rester le choix le plus simple**, la licence est réservée aux clients qui l'exigent.

### Marges de négociation

- Remise « client pionnier » possible pour les [3 à 5] premiers clients : **–20 % la première année** en échange d'un témoignage, d'une référence et de retours réguliers. Ne pas baisser le prix catalogue : faire une remise datée sur le bon de commande.
- Ne pas brader la **mise en service** : c'est elle qui paie le temps passé au démarrage (paramétrage, import, formation), le poste le plus lourd pour une personne seule.
- Ne jamais promettre un développement spécifique « inclus » : le chiffrer en jours (700 TND/jour).

## 2. Écarts entre l'offre et le logiciel à régler avant de vendre

1. **Les éditions ne sont pas encore bloquées dans le logiciel.** Aujourd'hui, tous les modules sont visibles pour tous. Il faut soit ajouter un réglage d'édition (modules activés, nombre maximal d'utilisateurs), soit, au début, ne vendre que l'édition Industrie et contrôler les autres limites par contrat.
2. **Une instance (base) par client.** Le logiciel est conçu pour une société par base de données : chaque client abonné a son propre service et sa propre base, ce qui fait un coût d'hébergement par client à intégrer dans le prix (voir 4).
3. **Hébergement de production.** Le service actuel (`render.yaml`) est sur le **plan gratuit**, qui se met en veille et ne permet pas de tenir l'engagement de 99,5 %. Passer sur des plans payants (application et base) pour chaque client, avec des sauvegardes vérifiées, **avant** de signer un SLA. Mettre en place une sonde de disponibilité externe pour mesurer le taux promis.
4. **Coût par client à vérifier** : application + base PostgreSQL + sauvegardes + courriel, en général de l'ordre de 20 à 60 USD par mois et par client selon les plans. Il reste une marge confortable à 290 TND, mais il faut le chiffrer exactement.
5. **TTN** : l'envoi direct par web service est implémenté (signature XAdES, envoi, suivi) mais doit être **validé avec la TTN** (environnement de test, homologation éventuelle) avant d'être vendu comme fonction de l'édition Industrie+. En attendant, présenter l'export TEIF à déposer sur El Fatoora.
6. **Installation chez le client** : le code est livré lisible (Python, JavaScript). La protection repose sur le contrat (licence, confidentialité). Réserver cette formule aux clients qui l'exigent, et envisager un contrôle de licence (clé liée au matricule fiscal et au nombre d'utilisateurs).

## 3. Vendre en tant que personne physique : points à vérifier

### Statut et impôts (à valider avec un expert-comptable)

- **Identifiant fiscal et patente** : il faut un identifiant fiscal (matricule fiscal) pour facturer. Vérifier l'activité à déclarer (édition et vente de logiciels, services informatiques) et la catégorie de revenu (BIC ou BNC), qui changent le régime et les retenues à la source subies.
- **Régime de l'auto-entrepreneur** (loi de 2020, élargissement annoncé) : chiffre d'affaires plafonné à **75 000 TND par an**, impôt de **0,5 %** du chiffre d'affaires, cotisation sociale sur une base forfaitaire (exonération la première année). Il **exclut les professions non commerciales** : les services informatiques peuvent ne pas y être éligibles, et **une seule vente de licence ou quelques abonnements Industrie+ peuvent dépasser le plafond** (8 clients Industrie ≈ 57 000 TND/an d'abonnements, plus les mises en service). Sources : [Business News, juin 2026](https://businessnews.com.tn/2026/06/24/auto-entrepreneur-plus-de-10-000-inscrits-le-regime-bientot-elargi-aux-freelances/1407446/), [Managers](https://managers.tn/2020/07/18/tout-savoir-sur-le-cadre-fiscal-de-lauto-entrepreneur/), [AllAfrica, oct. 2025](https://fr.allafrica.com/stories/202510310082.html).
- **Régime réel** sinon : comptabilité, déclarations mensuelles (TVA, retenues), déclaration annuelle. Comparer avec la création d'une **SUARL** dès que le chiffre d'affaires le justifie (responsabilité limitée, image auprès des industriels, qui préfèrent souvent contracter avec une société).
- **TVA** : vérifier l'assujettissement et le taux applicable aux logiciels et services informatiques (les grilles et bons de commande indiquent [19 %] à confirmer), ainsi que les éventuels régimes particuliers des logiciels.
- **Retenues à la source** : les clients (sociétés) retiendront probablement une retenue sur les honoraires ou les montants facturés. Demander systématiquement le **certificat de retenue**, pour l'imputer sur l'impôt.
- **CNSS** : s'affilier au régime des travailleurs non salariés si ce n'est pas l'auto-entrepreneur.
- **Exportation** : en cas de clients à l'étranger, voir les règles de change et le régime fiscal des exportations de services.

### Données personnelles (à valider avec un avocat)

- Les clients (responsables du traitement) doivent faire leurs **déclarations à l'INPDP**, notamment pour la paie.
- **L'hébergement actuel est hors de Tunisie** (Render, base PostgreSQL chez un fournisseur cloud). Le transfert de données personnelles à l'étranger est soumis à **autorisation de l'INPDP** par la loi organique 2004-63. Deux options : (a) faire obtenir l'autorisation par chaque client, avec l'aide du dossier technique du Prestataire ; (b) proposer un **hébergement en Tunisie** (hébergeur local, ou serveur chez le client) pour les clients qui le demandent, sur devis. L'annexe « Protection des données » prévoit les deux.
- Ne pas accéder aux données des clients sans besoin d'assistance, et garder une trace de ces accès.

### Contrats

- Les modèles du dossier `docs/commercial/` suivent le droit tunisien (Code des obligations et des contrats, loi 2004-63, loi 2000-83 sur les échanges électroniques, loi 94-36 sur la propriété littéraire et artistique), mais **n'ont pas été relus par un juriste**. Points à faire valider : plafond de responsabilité, clause de suspension pour impayé, tacite reconduction, tribunal compétent, clauses relatives aux transferts de données, mention du statut du Prestataire sur les factures.
- Souscrire une **assurance responsabilité civile professionnelle** adaptée à l'édition de logiciels, si possible avant le premier client en production.

## 4. Avant la première signature : liste de contrôle

- [ ] Statut fiscal choisi et identifiant fiscal obtenu (expert-comptable).
- [ ] Taux de TVA et retenues confirmés ; modèle de facture du Prestataire conforme.
- [ ] Contrats et annexes relus par un avocat ; crochets [ ] remplis.
- [ ] Hébergement payant par client, sauvegardes testées, sonde de disponibilité.
- [ ] Position INPDP (hébergement à l'étranger ou en Tunisie) arrêtée et expliquée au client.
- [ ] Éditions : réglage de modules / limite d'utilisateurs, ou vente de la seule édition Industrie au début.
- [ ] TTN validée en environnement de test, ou présentée comme export à déposer.
- [ ] Assurance RC professionnelle.
- [ ] Guide utilisateur en PDF à jour (`node scripts/build_guide_pdfs.cjs`).
