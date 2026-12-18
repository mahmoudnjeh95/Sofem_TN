# Contrat de licence d'utilisation et de maintenance du logiciel SOFEM (installation chez le client)

*Version [1.0] du [JJ/MM/AAAA]*

> **Modèle à faire relire par un avocat tunisien avant la première signature.** Les passages entre crochets [ ] sont à compléter ou à choisir.

## Entre les soussignés

**[Prénom NOM]**, personne physique, titulaire de la CIN n° [................], identifiant fiscal n° [................], exerçant sous le nom commercial « [SOFEM] », domicilié(e) au [adresse complète],
ci-après « **le Concédant** »,

et

**[Raison sociale]**, [forme juridique] au capital de [........] TND, immatriculée au Registre national des entreprises sous le n° [................], matricule fiscal [................], dont le siège est au [adresse], représentée par [Nom, qualité], dûment habilité(e),
ci-après « **le Client** ».

## Article 1. Objet

Le présent contrat a pour objet :

- **Partie A** : la concession au Client d'une **licence d'utilisation** du logiciel de gestion intégrée **SOFEM** (le « Logiciel »), installé sur les serveurs du Client ;
- **Partie B** : la **maintenance** du Logiciel par le Concédant.

L'édition, le nombre d'utilisateurs, le site d'installation et les prix figurent aux **Conditions particulières** (article 20) ou au Bon de commande.

---

# Partie A. Licence

## Article 2. Étendue de la licence

2.1. Le Concédant concède au Client, à compter du paiement intégral du prix de la licence, une licence d'utilisation **non exclusive, non cessible et non transférable**, pour une **durée [illimitée / de ...... ans]**, limitée :

- à l'édition et aux modules indiqués aux Conditions particulières ;
- au nombre d'utilisateurs nommés indiqué [les comptes « Opérateur » d'atelier n'étant pas comptés] ;
- à une installation de production sur un serveur [et une installation de test] sur le site indiqué ;
- aux besoins internes du Client et des sociétés qu'il contrôle, si elles sont nommées aux Conditions particulières.

2.2. Le Client peut faire une copie de sauvegarde du Logiciel. Toute autre reproduction est interdite.

2.3. Il est interdit au Client, sauf accord écrit du Concédant : de modifier, adapter, traduire, décompiler ou désassembler le Logiciel (sous réserve des exceptions prévues par la loi n° 94-36 du 24 février 1994), de le mettre à disposition de tiers (location, prêt, hébergement pour autrui, revente), de supprimer les mentions de propriété, ou de l'utiliser au-delà des limites ci-dessus.

2.4. Le Logiciel peut être livré sous une forme lisible par un informaticien. Cette forme de livraison ne confère aucun droit sur le code au-delà du présent article. [Option : un dépôt du code source auprès d'un tiers séquestre peut être organisé aux frais du Client.]

## Article 3. Propriété

Le Logiciel, sa documentation, ses mises à jour et tous droits de propriété intellectuelle y afférents restent la propriété exclusive du Concédant. Le Client n'acquiert qu'un droit d'utilisation.

## Article 4. Prérequis, livraison et installation

4.1. Le Client met à disposition, à ses frais, un serveur conforme aux prérequis communiqués par le Concédant (à titre indicatif : serveur Linux ou Windows récent, [4] cœurs, [8] Go de mémoire, [100] Go de disque, base de données PostgreSQL [14] ou supérieure, accès HTTPS pour les postes, accès à distance sécurisé pour la maintenance).

4.2. Le Concédant installe et paramètre le Logiciel dans le cadre de la prestation de mise en service prévue aux Conditions particulières : installation, création de la société et des comptes administrateurs, paramétrage de base, import des données fournies par le Client au format convenu.

## Article 5. Recette

5.1. À l'issue de l'installation, le Client dispose de **[quinze (15)] jours** pour vérifier le bon fonctionnement du Logiciel conformément à sa documentation et signaler par écrit toute anomalie bloquante.

5.2. Le Concédant corrige les anomalies bloquantes signalées dans ce délai. La recette est prononcée par la signature d'un procès-verbal, ou réputée acquise à défaut de réserve écrite dans ce délai, ou dès la première utilisation en production.

## Article 6. Garantie

6.1. Pendant **[trois (3)] mois** à compter de la recette, le Concédant corrige gratuitement les anomalies reproductibles du Logiciel par rapport à sa documentation.

6.2. La garantie ne couvre pas les anomalies dues à une modification du Logiciel ou de son environnement par le Client ou un tiers, à un matériel ou logiciel tiers défaillant, à une mauvaise utilisation, ou à des paramètres ou données erronés.

---

# Partie B. Maintenance

## Article 7. Prestations de maintenance

Pendant la durée de la maintenance, le Concédant fournit :

- **la maintenance corrective** : diagnostic et correction des anomalies reproductibles, selon les délais de l'Annexe « Niveaux de service et support » (parties « support » ; les engagements de disponibilité de l'hébergement ne s'appliquent pas à une installation chez le Client) ;
- **les mises à jour** : les nouvelles versions du Logiciel publiées pour l'édition souscrite, y compris les adaptations aux évolutions légales et fiscales tunisiennes que le Concédant juge nécessaires (loi de finances, taux, formats de déclaration), avec leur installation [à distance] ;
- **l'assistance** aux utilisateurs par les canaux et aux horaires prévus dans l'Annexe.

## Article 8. Exclusions

Sont exclus de la maintenance et facturés sur devis : les développements spécifiques, les interventions sur le matériel, le système, le réseau ou les sauvegardes du Client, la reprise de données, la formation de nouveaux utilisateurs, les déplacements sur site [au-delà de ...... par an], et les interventions rendues nécessaires par une modification non autorisée du Logiciel ou un usage non conforme.

## Article 9. Obligations du Client

Le Client s'engage à :

- maintenir l'environnement conforme aux prérequis et donner au Concédant un **accès à distance sécurisé** au serveur pour les interventions ;
- **réaliser et vérifier régulièrement les sauvegardes** de la base de données et les conserver hors du serveur. Le Concédant n'est pas responsable des pertes de données sur une installation chez le Client ;
- installer les mises à jour fournies dans un délai raisonnable. Seules la version en cours et la version précédente sont maintenues ;
- désigner un interlocuteur référent formé au Logiciel ;
- vérifier les documents produits (factures, déclarations, fiches de paie) avant de les émettre ou de les déposer. Le Client reste seul responsable de ses obligations comptables, fiscales et sociales.

## Article 10. Durée de la maintenance

10.1. La maintenance prend effet à la date de recette, pour **douze (12) mois**. [La première année est obligatoire.] Elle se renouvelle ensuite **tacitement** par périodes de douze (12) mois, sauf résiliation par écrit au moins **[deux (2)] mois** avant l'échéance.

10.2. Un Client qui a interrompu la maintenance et souhaite la reprendre paie les redevances des années non couvertes, dans la limite de [deux (2)] années, pour obtenir les mises à jour publiées entre-temps.

10.3. La fin de la maintenance n'affecte pas la licence : le Client peut continuer à utiliser la dernière version installée, sans mises à jour ni support.

---

# Partie C. Dispositions communes

## Article 11. Prix et paiement

11.1. Les prix figurent aux Conditions particulières, en dinars tunisiens **hors taxes** ; la TVA et le droit de timbre en vigueur s'ajoutent.

11.2. Sauf accord différent : **licence** payable [50 %] à la signature et [50 %] à la recette ; **mise en service et formation** payables à la réalisation ; **maintenance** payable annuellement et d'avance. Le montant annuel de la maintenance est égal à **[18 %]** du prix catalogue de la licence en vigueur.

11.3. Factures payables à [trente (30)] jours, par virement. Les retenues à la source légales sont appliquées par le Client, qui remet le certificat correspondant.

11.4. En cas de retard, après mise en demeure restée sans effet pendant [quinze (15)] jours : intérêts de retard au taux [légal / de ...... %] et suspension possible de la maintenance jusqu'au paiement. Le transfert du droit d'utilisation n'intervient qu'après paiement intégral du prix de la licence.

11.5. La redevance de maintenance peut être révisée à chaque échéance annuelle, avec un préavis de [trois (3)] mois et dans la limite de [5 %] par an.

## Article 12. Données

Le Logiciel est installé sur les serveurs du Client : le Client conserve la maîtrise de ses données. Le Concédant n'y accède que pour les besoins de la maintenance et de l'assistance, à la demande du Client. Il agit alors comme **sous-traitant** au sens de la loi organique n° 2004-63 du 27 juillet 2004, et l'Annexe « Protection des données personnelles » s'applique à ces accès. Le Concédant ne copie pas les données hors des systèmes du Client sans son accord écrit.

## Article 13. Confidentialité

Chaque Partie garde confidentielles les informations de l'autre dont elle a connaissance à l'occasion du contrat. Le Client traite comme confidentiels le Logiciel et sa documentation. Ces obligations durent pendant le contrat et [cinq (5)] ans après sa fin (sans limite de durée pour le Logiciel).

## Article 14. Garantie d'éviction

Le Concédant garantit que le Logiciel ne porte pas atteinte aux droits de tiers et défend le Client contre toute action à ce titre, sous réserve d'en être informé sans délai et de diriger la défense. Si l'utilisation est interdite, le Concédant, à son choix, obtient le droit de poursuivre l'utilisation, modifie le Logiciel ou rembourse le prix de la licence diminué d'un amortissement linéaire sur [cinq (5)] ans.

## Article 15. Responsabilité

15.1. Le Concédant est tenu d'une **obligation de moyens**. Il n'est responsable que des dommages directs causés par un manquement prouvé.

15.2. Il n'est pas responsable des dommages indirects (perte de chiffre d'affaires, de bénéfice, de données, de clientèle, pénalités ou redressements liés aux déclarations du Client), ni des dommages résultant de l'environnement du Client, d'une absence de sauvegarde, d'une mauvaise utilisation ou de données erronées.

15.3. **Plafond.** Tous préjudices confondus, la responsabilité du Concédant est limitée : pour la licence, au prix de la licence payé ; pour la maintenance, aux redevances payées pour les douze (12) mois précédant le fait générateur.

15.4. Ces limitations ne s'appliquent pas en cas de dol ou de faute lourde, ni aux dommages corporels.

## Article 16. Force majeure

Aucune Partie n'est responsable d'un manquement causé par un cas de force majeure au sens du Code des obligations et des contrats. Si l'empêchement dure plus de [trente (30)] jours, chaque Partie peut résilier la maintenance par écrit, sans indemnité.

## Article 17. Résiliation

17.1. En cas de manquement grave non réparé dans les [trente (30)] jours suivant une mise en demeure, l'autre Partie peut résilier le contrat, ou seulement la maintenance, de plein droit.

17.2. En cas de violation par le Client des articles 2 ou 13, le Concédant peut résilier la licence. Le Client cesse alors toute utilisation et détruit les copies du Logiciel, après avoir exporté ses données.

## Article 18. Preuve

Les courriels, tickets d'assistance et documents signés électroniquement font preuve entre les Parties, conformément à la loi n° 2000-83 du 9 août 2000.

## Article 19. Droit applicable et litiges

Le contrat est soumis au **droit tunisien**. Les Parties recherchent une solution amiable pendant [trente (30)] jours. À défaut, le litige est porté devant les **tribunaux compétents de [ville]**.

## Article 20. Conditions particulières

| | |
|---|---|
| Édition | [Essentiel / Industrie / Industrie+] |
| Utilisateurs nommés | [....] (comptes Opérateur d'atelier : [illimités]) |
| Société(s) autorisée(s) | [Raison sociale, MF] |
| Site d'installation | [adresse] |
| Prix de la licence (HT) | [............] TND |
| Mise en service (HT) | [............] TND, comprenant [installation, paramétrage, import des données, .... jours de formation] |
| Maintenance annuelle (HT) | [............] TND ([18 %] du prix de la licence) |
| Date prévue d'installation | [JJ/MM/AAAA] |
| Interlocuteur référent du Client | [Nom, fonction, téléphone, courriel] |

Annexes : (1) Niveaux de service et support ; (2) Protection des données personnelles.

Fait à [ville], le [date], en deux exemplaires originaux.

| Le Concédant | Le Client |
|---|---|
| [Prénom NOM] | [Nom, qualité], pour [Raison sociale] |
| Signature : | Signature et cachet : |
