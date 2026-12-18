# Annexe : protection des données personnelles

*Annexe aux Conditions générales d'abonnement et au Contrat de licence et de maintenance SOFEM. Version [1.0] du [JJ/MM/AAAA]*

> **Modèle à faire relire par un avocat tunisien.** Cadre : loi organique n° 2004-63 du 27 juillet 2004 portant sur la protection des données à caractère personnel, et ses textes d'application. L'autorité de contrôle est l'Instance nationale de protection des données personnelles (**INPDP**).

## 1. Rôles des Parties

1.1. Le **Client** est le **responsable du traitement** des données personnelles qu'il saisit ou importe dans le Logiciel : il décide des finalités et des moyens du traitement.

1.2. Le **Prestataire** agit en qualité de **sous-traitant** : il traite ces données uniquement pour le compte du Client, pour fournir le Service (hébergement, exploitation, sauvegarde, maintenance, assistance).

## 2. Description des traitements

| | |
|---|---|
| **Finalités** | Gestion commerciale (clients, fournisseurs, devis, commandes, factures), gestion des stocks et de la production, comptabilité et fiscalité, gestion du personnel et de la paie, sécurité et traçabilité des accès |
| **Personnes concernées** | Salariés et opérateurs du Client ; utilisateurs du Logiciel ; contacts chez les clients et fournisseurs du Client |
| **Catégories de données** | Identité et coordonnées ; données professionnelles (poste, matricule, date d'embauche) ; **données de paie** (CIN, n° CNSS, salaire, primes, retenues, RIB, situation familiale, nombre d'enfants) ; données de connexion et journal d'activité des utilisateurs ; coordonnées des contacts clients et fournisseurs |
| **Données sensibles** | Le Logiciel n'est pas conçu pour traiter des données de santé, d'opinion ou d'origine. Le Client s'engage à ne pas en saisir dans les zones de texte libre. |
| **Durée** | La durée du contrat, puis la période de réversibilité et de suppression prévue au contrat |

## 3. Obligations du Client (responsable du traitement)

Le Client s'engage à :

- accomplir auprès de l'**INPDP** les formalités préalables requises pour ses traitements (déclaration, et **autorisation** lorsque la loi l'exige, notamment pour les transferts de données vers l'étranger mentionnés à l'article 6 ci-dessous) ;
- informer les personnes concernées (notamment ses salariés) du traitement de leurs données et de leurs droits ;
- ne saisir que des données adéquates, pertinentes et non excessives, et les tenir à jour ;
- donner au Prestataire des instructions écrites conformes à la loi ;
- gérer les comptes et les rôles de ses utilisateurs pour que chacun n'accède qu'aux données nécessaires à sa fonction.

## 4. Obligations du Prestataire (sous-traitant)

Le Prestataire s'engage à :

- ne traiter les données que **sur instruction documentée du Client** et pour la seule exécution du contrat, et à informer le Client s'il estime qu'une instruction est contraire à la loi ;
- **ne pas utiliser les données pour son propre compte**, ne pas les vendre, ni les communiquer à des tiers, sauf aux sous-traitants ultérieurs de l'article 5 ou sur réquisition d'une autorité habilitée (le Client en étant informé, sauf interdiction légale) ;
- garantir la **confidentialité** : seules les personnes autorisées par le Prestataire, tenues au secret, accèdent aux données, et seulement lorsque c'est nécessaire (incident, assistance demandée par le Client, maintenance) ;
- mettre en œuvre les **mesures de sécurité** de l'article 7 ;
- **aider le Client** à répondre aux demandes d'exercice des droits des personnes (accès, rectification, opposition), notamment en lui permettant d'extraire ou de corriger les données depuis le Logiciel ;
- **notifier au Client toute violation de données** (accès non autorisé, perte, divulgation) dans les **[quarante-huit (48)] heures** après en avoir eu connaissance, en décrivant sa nature, les données et personnes concernées, ses conséquences probables et les mesures prises ;
- en fin de contrat, **restituer puis supprimer** les données selon les conditions de réversibilité du contrat, et confirmer la suppression par écrit sur demande ;
- tenir à disposition du Client les informations nécessaires pour démontrer le respect de la présente annexe.

## 5. Sous-traitants ultérieurs (hébergement)

5.1. Le Client autorise le Prestataire à recourir aux sous-traitants ultérieurs suivants pour l'hébergement du Service :

| Sous-traitant | Service | Localisation des données |
|---|---|---|
| [Render Services, Inc.] | Hébergement de l'application | [Région : ................] |
| [Neon / autre fournisseur PostgreSQL] | Hébergement de la base de données et des sauvegardes | [Région : ................] |
| [Fournisseur de courriel, si utilisé] | Envoi des courriels du Logiciel (notifications, réinitialisation de mot de passe) | [................] |

5.2. Le Prestataire impose à ces sous-traitants des obligations de sécurité et de confidentialité au moins équivalentes à celles de la présente annexe, et reste responsable envers le Client de leur exécution.

5.3. Le Prestataire informe le Client par écrit de tout changement de sous-traitant ultérieur au moins [trente (30)] jours à l'avance. Le Client peut s'y opposer pour un motif légitime lié à la protection des données ; à défaut d'accord, il peut résilier le contrat sans pénalité à la date du changement.

## 6. Transferts hors de Tunisie

6.1. **[Option « hébergement à l'étranger » :]** Les données sont hébergées dans les pays indiqués à l'article 5. La loi organique n° 2004-63 soumet le transfert de données personnelles vers l'étranger à des conditions, et notamment à l'**autorisation de l'INPDP**. Le Client, en tant que responsable du traitement, accomplit cette formalité ; le Prestataire lui fournit les informations nécessaires (nature des données, destinataires, pays, mesures de sécurité). [Le démarrage du Service en production est subordonné à l'obtention de cette autorisation / Le Client déclare en faire son affaire.]

6.2. **[Option « hébergement en Tunisie » :]** Les données sont hébergées en Tunisie chez [hébergeur], et ne sont pas transférées hors du territoire, à l'exception des accès ponctuels de maintenance réalisés par le Prestataire depuis la Tunisie.

## 7. Mesures de sécurité

Le Prestataire met en œuvre, au minimum, les mesures suivantes :

- **Chiffrement des échanges** : accès au Service uniquement en HTTPS (TLS).
- **Authentification** : mots de passe stockés sous forme hachée (jamais en clair), politique de mots de passe robustes, **double authentification (MFA)** disponible, verrouillage contre les tentatives répétées de connexion, déconnexion automatique après inactivité.
- **Contrôle d'accès** : rôles et droits par fonction (administrateur, responsable, finance, magasin, atelier, qualité…), chaque action protégée côté serveur selon une politique d'accès documentée.
- **Traçabilité** : journal d'activité des créations, modifications, validations et imports, consultable par l'administrateur du Client.
- **Séparation** : les données de chaque client sont stockées dans une base dédiée [ou : logiquement séparées].
- **Sauvegardes** : sauvegardes automatiques [quotidiennes] de la base, conservées [......] jours, avec possibilité de restauration ; tests de restauration [semestriels].
- **Accès du Prestataire** : nominatif, protégé par MFA, limité aux besoins d'exploitation, de maintenance et d'assistance.
- **Mises à jour** : application des correctifs de sécurité du Logiciel et de ses composants dans des délais raisonnables.

Le Prestataire peut faire évoluer ces mesures à condition de ne pas diminuer le niveau de sécurité global.

## 8. Audit

Le Client peut, une fois par an et avec un préavis de [trente (30)] jours, demander au Prestataire de répondre à un questionnaire de sécurité ou faire réaliser, à ses frais, un audit par un auditeur indépendant tenu au secret, sans accès aux données des autres clients ni aux infrastructures des hébergeurs (pour lesquelles les certifications et rapports publiés par ceux-ci tiennent lieu d'audit).

## 9. Installation chez le Client

Lorsque le Logiciel est installé sur les serveurs du Client (contrat de licence), le Client assure l'hébergement, la sécurité de l'infrastructure et les sauvegardes. La présente annexe s'applique alors seulement aux **accès de maintenance et d'assistance** du Prestataire ; les articles 5 et 6 ne s'appliquent pas.

| Le Prestataire | Le Client |
|---|---|
| [Prénom NOM] | [Nom, qualité], pour [Raison sociale] |
| Signature : | Signature et cachet : |
