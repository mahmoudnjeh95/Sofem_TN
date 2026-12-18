# Administration : guide utilisateur

[← Tous les départements](../README.md)

**Menu : Administration** (visible par les **administrateurs uniquement**) : *Utilisateurs*, *Paramétrage* (quatre onglets : **Paramètres**, **Modèles de facture**, **Import de données**, **Types d'opérations**), *Activité* (piste d'audit).

**Qui :** l'**Administrateur**. Un Responsable peut lire certains paramètres mais ne peut pas les modifier, ni gérer les comptes.

> Les captures proviennent d'une base de démonstration ; l'interface est en français par défaut.

## Les rôles en un coup d'œil

| Rôle | Niveau | Voit dans le menu |
|---|:--:|---|
| **Administrateur** (ADMIN) | 5 | Tout, y compris l'Administration |
| **Responsable** (MANAGER) | 4 | Tout sauf l'Administration |
| **Chef d'atelier** (CHEF_ATELIER) | 3 | Calendrier, Monitoring, ordres de fabrication, planification, machines, maintenance, opérateurs, livraisons, stock, MRP, matériaux, demandes d'achat, charges |
| **Chef magasin** (WAREHOUSE_MANAGER) | 3 | Stock, entrepôts, disponibilité, MRP, matériaux, produits, variantes, achats (demandes, demandes de prix, commandes, réceptions, factures, fournisseurs), livraisons, charges |
| **Chef qualité** (QUALITY_MANAGER) | 3 | Ordres de fabrication, qualité, non-conformités, livraisons, rapports, analyses |
| **Finance** (FINANCE) | 3 | Documents de vente, créances, règlements fournisseurs, trésorerie, charges, paie, employés, comptabilité, fiscalité, clôture, rapports, approbations |
| **Superviseur** (SUPERVISOR) | 3 | Calendrier, monitoring, ordres de fabrication, livraisons, stock, matériaux, qualité, approbations, charges |
| **Opérateur** (OPERATOR) | 1 | Aucun menu : uniquement l'écran d'atelier ([guide Atelier](../operator/README.md)) |

Chaque rôle voit aussi le **tableau de bord** et **Mon espace**.

> **Deux verrous protègent chaque action.** Une **politique d'accès** (un tableau unique et relisible : quels rôles peuvent utiliser quel domaine) et le **contrôle de l'action elle-même** (par exemple « seul un Responsable peut approuver »). Une route sans règle est refusée, même à un Administrateur, de sorte qu'une nouvelle fonctionnalité ne peut pas sortir sans protection. Le menu du rôle dans l'application suit le même tableau. L'accès exact de chaque rôle à chacun des 500+ points d'entrée est listé dans `docs/ACCESS_MATRIX.md` ; après un changement voulu, lancez `python scripts/access_matrix.py --update` et relisez la différence.

---

## 1. Utilisateurs et comptes

**Où :** *Administration › Utilisateurs.*

![Utilisateurs : nom, identifiant, rôle, opérateur lié, mot de passe, MFA, statut, dernière connexion](../../administration/images/01-users.png)

La liste montre le **rôle** de chaque compte, l'**opérateur** lié, si un **mot de passe est défini**, le statut **MFA**, si le compte est actif et la **dernière connexion** (issue de la piste d'audit). Un bandeau avertit des comptes qui utilisent encore un **PIN trivial ou publié** (1111, 1234…) : changez-les avant la mise en production.

### Créer un compte

1. Cliquez **Nouvel utilisateur**.
2. **Prénom**, **Nom**, **Rôle**.
3. **Identifiant de connexion** : laissez vide pour le générer à partir du prénom et du nom.
4. **Mot de passe** : saisissez-en un, ou cliquez **Générer** pour un mot de passe temporaire robuste. L'utilisateur doit **choisir son propre mot de passe à la première connexion**.
5. **Opérateur lié** : liez le compte à un opérateur d'atelier quand le rôle est *Opérateur* (pour qu'il ne voie que ses propres opérations).
6. **PIN atelier** (facultatif, 4 chiffres) : seulement pour l'ancien terminal d'atelier quand la connexion par PIN est activée. Il n'est jamais affiché ensuite.
7. **Enregistrer**.

![Nouvel utilisateur](../../administration/images/02-new-user.png)

### Modifier, désactiver, réinitialiser

Cliquez un utilisateur.

![Modifier un compte : changer le rôle, réinitialiser le mot de passe, MFA, désactiver](../../administration/images/03-user-detail.png)

- **Les changements de rôle et la désactivation s'appliquent immédiatement** : chaque requête revérifie le compte (en quelques secondes), donc une personne désactivée est bloquée aussitôt.
- **Nouveau mot de passe** (vide = on garde l'actuel) et **Nouveau PIN** pour réinitialiser. Ils ne sont jamais affichés.
- **Désactiver le compte** / **Réactiver le compte** : la personne ne peut plus se connecter. Préférez désactiver à supprimer, pour que l'historique garde ses auteurs.
- **Garde-fous :** vous ne pouvez pas désactiver **votre propre** compte, et le **dernier administrateur actif** ne peut être ni rétrogradé ni désactivé, de sorte que personne ne peut verrouiller le système. Un second administrateur peut être créé à tout moment.

### Mots de passe

Minimum **8 caractères** (jusqu'à 128), pas un mot de passe courant, pas l'identifiant. Les tentatives de connexion sont **limitées** après des échecs répétés (le compteur est partagé entre tous les serveurs).

### Authentification à deux facteurs (MFA)

Dans le panneau du compte, **Activer le MFA** : SOFEM affiche une **clé secrète** à saisir dans une application d'authentification, et des **codes de secours**. Ils ne sont montrés qu'**une fois** : copiez-les avant de fermer le panneau. **Désactiver le MFA** le supprime (après confirmation).

Pour **exiger** le MFA pour certains rôles (par exemple Administrateur et Finance), réglez la variable serveur `MFA_REQUIRED_ROLES=ADMIN,FINANCE`. Ne le faites **qu'après** que ces comptes ont configuré le MFA.

### Authentification unique (facultatif)

Si un fournisseur d'identité OIDC est configuré sur le serveur, un bouton de connexion SSO est proposé sur la page de connexion.

---

## 2. Paramètres de la société

**Où :** *Administration › Paramétrage › Paramètres.*

![Paramètres : informations de la société](../../administration/images/04-settings.png)

Modifiez les valeurs et cliquez **Enregistrer** (ou **Annuler**). Chaque changement est validé et **audité**. Un aperçu de facture montre l'effet des modifications non encore enregistrées.

![Plus bas : taxes et retenues, TEJ, finance](../../administration/images/05-settings-scrolled.png)

| Groupe | Exemples |
|---|---|
| **Informations société** | Nom, adresse, ville, téléphone, e-mail, site web, **matricule fiscal** (utilisé sur chaque PDF et e-facture), registre de commerce |
| **Taxes et retenues** | Taux de TVA, taux de repli, FODEC %, droit de timbre, taux et seuils de retenue client et fournisseur, retenue de TVA des organismes publics, TCL |
| **Finance** | Délai de paiement fournisseur par défaut, plafond d'espèces des paiements fournisseurs, seuil d'approbation des charges |
| **Paie** | Taux CNSS, accident du travail, TFP, FOPROLOS, calcul et déductions de l'IRPP |
| **TEJ** | Catégorie du déclarant et codes d'opération pour le fichier de retenues |
| **Documents** | Titre de la facture, langue (FR ou FR + arabe), colonnes, conditions de paiement, coordonnées bancaires, cadre de signature, QR code El Fatoora, couleurs des PDF, logo |
| **Numérotation** | Formats de numéro : `OF-{YYYY}-{NNN}`, `BC-…`, `BL-…`, `DA-…`, `FA-…` |
| **Planification** | Début / fin de journée, durée des pauses, jours ouvrés, équipes, capacité journalière |
| **Alertes** | Jours avant l'échéance d'un OF, alertes de stock automatiques, passage à *Urgent* après N jours de retard |
| **Workflow** | Créer le BL avec l'OF, déduire le stock au démarrage de la production, autoriser le stock négatif, exiger un contrôle qualité conforme, créer le contrôle automatiquement |
| **Accès** | Approbation automatique des demandes d'achat sous un montant ; rôle requis pour approuver une DA / annuler un OF ; longueur minimale du PIN |
| **Système** | Mode maintenance (bloque les utilisateurs pendant vos travaux), taille maximale des fichiers, délai d'inactivité de la session |

Le **logo** imprimé sur les documents peut être remplacé (PNG ou JPEG, 512 Ko maximum) ou remis à l'original.

Les **plafonds d'approbation** (le montant maximum qu'un rôle peut valider seul : demandes d'achat, bons de commande, factures, échéanciers, paiements clients) se règlent par rôle dans les paramètres d'administration. Ils sont décrits dans le [guide Finance](../finance/06-roles-controls-troubleshooting.md#approvals).

---

## 3. Modèles de facture

**Où :** *Paramétrage › Modèles de facture.* Permet à différents clients de recevoir des factures présentées différemment.

![Liste des modèles](../../administration/images/06-invoice-templates.png)

1. **Nouveau modèle**, donnez-lui un **nom** ; cochez **Modèle par défaut (clients sans modèle)** pour celui utilisé quand un client n'en a pas.
2. Choisissez la **présentation** : couleurs, titre, libellé de signature, pied de page, largeur des colonnes, langue, logo.
3. Organisez la **mise en page** en blocs (le concepteur part de la mise en page standard ; elle doit contenir le tableau des lignes ; **Repartir du standard** la réinitialise). **Aperçu** et **Aperçu sur plusieurs pages** produisent une facture d'exemple avec votre modèle sans rien enregistrer.
4. **Enregistrer**. Puis, sur la fiche de chaque client, choisissez le modèle à utiliser ([guide Ventes](../sales/README.md)).

![Nouveau modèle](../../administration/images/07-new-template.png)

---

## 4. Import de données

**Où :** *Paramétrage › Import de données.* Pour démarrer avec vos données existantes au lieu de tout ressaisir : **clients**, **fournisseurs**, **articles de stock** (avec le **stock initial**) et **produits** du catalogue, depuis un fichier **Excel (.xlsx)** ou **CSV**.

| Import | Qui peut l'utiliser |
|---|---|
| Clients | Administrateur, Responsable, Finance |
| Fournisseurs | Administrateur, Responsable, Chef magasin |
| Articles de stock | Administrateur, Responsable, Chef magasin |
| Produits | Administrateur, Responsable |

La page est aussi dans le menu de la Finance (clients) et du Chef magasin (fournisseurs, articles) ; chacun n'y voit que les imports ouverts à son rôle.

1. **Que voulez-vous importer ?** Choisissez le type de fiches.
2. **Préparez le fichier.** **Télécharger le modèle Excel** donne un fichier avec les bonnes colonnes et une ligne d'exemple ; **Voir les colonnes** liste chaque colonne, si elle est obligatoire et le format attendu. Vous pouvez aussi envoyer votre propre fichier : les en-têtes usuels (*Raison sociale*, *MF*, *Tél*, *Désignation*, *Qté*…) sont reconnus, les colonnes inconnues sont ignorées et signalées. Le CSV peut être séparé par des virgules ou des points-virgules. **5 Mo et 5 000 lignes au plus** par fichier : au-delà, découpez-le.
3. **Vérifier le fichier.** Rien n'est encore enregistré. Chaque ligne reçoit un résultat : **Sera créée**, **Déjà présente, ignorée** (même matricule fiscal ou même nom pour un client, même code ou même désignation pour un article…) ou **À corriger** avec la raison (champ obligatoire vide, matricule fiscal invalide, doublon dans le fichier…). Cochez *Afficher seulement les lignes à corriger ou ignorées* pour les retrouver vite.
4. **Importer *n* ligne(s).** Seules les lignes « Sera créée » sont enregistrées, chacune comme si elle avait été saisie dans son formulaire (mêmes contrôles, numérotation automatique, par exemple `MAT-…` pour un article sans code). Une ligne qui échoue n'empêche pas les autres. Le résultat indique les fiches créées, ignorées et en erreur.

> **Les fiches déjà présentes ne sont jamais écrasées.** Pour corriger une fiche existante, modifiez-la dans son écran. Pour réimporter après correction, renvoyez simplement le même fichier : les lignes déjà créées seront « déjà présentes ». Chaque import est tracé dans le **Journal** (action *IMPORT*, avec le nom du fichier et les compteurs).

**Conseil de démarrage :** importez dans cet ordre : fournisseurs, articles de stock (avec la quantité en stock au jour du démarrage), produits, puis clients. Faites un essai avec quelques lignes, vérifiez le résultat dans l'écran concerné, puis importez le reste.

---

## 5. Types d'opérations

**Où :** *Paramétrage › Types d'opérations.* Le **catalogue des opérations** proposé lors de la construction de la gamme d'un ordre de fabrication.

![Types d'opérations : ordre, nom, description, statut](../../administration/images/08-operation-types.png)

Exemples : Programmation, Usinage, Découpe, Assemblage, Soudage, Peinture, Contrôle, Emballage, Transport, Maintenance.

1. **Nouvelle opération** : **Nom**, **Description**, **Ordre** (position dans la liste).
2. **Enregistrer**. Une opération peut être désactivée sans casser les anciens ordres.

![Nouveau type d'opération](../../administration/images/09-new-operation-type.png)

---

## 6. Journal d'activité (piste d'audit)

**Où :** *Administration › Activité.*

![Piste d'audit : date, utilisateur, action, entité, détails](../../administration/images/10-activity-log.png)

Chaque action importante est enregistrée (ISO 9001) : **qui**, **quand**, **quoi** (document et numéro), **d'où** (adresse), les **anciennes et nouvelles valeurs** et un **motif** quand il est exigé. Filtrez par période (24 heures…), utilisateur et action ; **Charger plus d'entrées** charge les lignes plus anciennes.

Chaque document garde aussi son propre historique (par exemple l'« Historique » de la facture ou la chronologie d'une non-conformité). L'audit ne peut être désactivé qu'en changeant le paramètre *Tracer toutes les actions*, qui doit rester activé.

---

## 7. Exploitation de la plateforme (côté serveur)

Ce ne sont pas des écrans, mais l'administrateur du serveur doit les connaître. Les détails sont dans le `README.md` du dépôt.

| Sujet | À savoir |
|---|---|
| **Variables obligatoires** | `DATABASE_URL` (PostgreSQL) et `SECRET_KEY` (signature des jetons) : l'application refuse de démarrer sans elles |
| **Fuseau horaire métier** | `TZ` / `APP_TIMEZONE`, par défaut `Africa/Tunis` (dates, numéros de documents, changement d'année) |
| **Sauvegardes** | Une **sauvegarde chiffrée nocturne** tourne depuis GitHub Actions : elle exporte la base, prouve que l'export se restaure, le chiffre et le garde 30 jours (secrets du dépôt `BACKUP_DATABASE_URL`, `BACKUP_PASSPHRASE`). Un Administrateur peut aussi télécharger une sauvegarde depuis l'application |
| **Serveur propre** | `deploy/` (Docker Compose : PostgreSQL 17, l'application, HTTPS automatique, sauvegardes nocturnes). Voir `deploy/LINUX_SERVER.md` |
| **Supervision** | Pointez une sonde de disponibilité vers `/api/health` : elle répond **503** quand la base est injoignable |
| **Erreurs** | `SENTRY_DSN` (facultatif) envoie les erreurs serveur avec leur trace |
| **Docs de l'API** | `/docs` est masqué quand `API_ENV=production` ; `API_DOCS=1` l'affiche |
| **Liens des documents** | `ALLOW_QUERY_TOKEN=1` (défaut) autorise `?token=` dans les adresses de documents pour les liens PDF ; mettez `0` quand les clients utilisent l'en-tête Authorization |
| **Changements de base** | Le schéma n'est construit que par `backend/migrate.py` (migrations numérotées, appliquées une fois, au démarrage) |

## Référence rapide

| Action | Admin | Responsable |
|---|:--:|:--:|
| Créer, modifier, désactiver des utilisateurs ; MFA ; réinitialiser les mots de passe | ✔ | |
| Modifier paramètres, modèles, types d'opérations | ✔ | |
| Lire la piste d'audit | ✔ | lit l'historique de certaines entités |
| Logo de la société | ✔ | |
| Fixer les plafonds d'approbation | ✔ | |
| Clôturer et rouvrir des mois, verrouiller des périodes | ✔ | clôturer seulement |
| Télécharger une sauvegarde | ✔ | |

## Messages fréquents

| Message | Cause | Que faire |
|---|---|---|
| Un refus (400) en désactivant ou rétrogradant un administrateur | Garde-fou : votre propre compte, ou le dernier administrateur actif | Créer ou utiliser d'abord un second administrateur |
| Compte créé mais connexion impossible | Compte inactif, ou mot de passe non conforme aux règles | Le réactiver ; utiliser **Générer** |
| L'opérateur voit « Votre compte n'est pas rattaché à un opérateur » | Compte non lié à un opérateur | Choisir **Opérateur lié** sur le compte |
| Documents e-facture bloqués | Matricule fiscal de la société invalide | Corriger **Matricule fiscal** dans *Informations société* |

[← Tous les départements](../README.md)
