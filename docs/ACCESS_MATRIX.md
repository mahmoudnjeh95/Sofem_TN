# Matrice d'accès — qui peut appeler quoi

> Généré par `python scripts/access_matrix.py --update` : chaque endpoint est appelé avec chaque rôle sur l'application réelle. Ne pas modifier à la main. Les règles sont dans `backend/access_policy.py` (verrou 1) et sur chaque route (verrou 2) ; une requête doit passer les deux.

614 endpoints. Lettres : **A** Administrateur, **M** Responsable, **S** Superviseur, **C** Chef d'atelier, **W** Chef magasin, **Q** Chef qualité, **F** Finance, **O** Opérateur.

## Par rôle

| Rôle | Endpoints atteints | Lecture | Écriture |
|---|---:|---:|---:|
| Administrateur (`ADMIN`) | 614 | 300 | 314 |
| Responsable (`MANAGER`) | 564 | 286 | 278 |
| Superviseur (`SUPERVISOR`) | 131 | 77 | 54 |
| Chef d'atelier (`CHEF_ATELIER`) | 152 | 84 | 68 |
| Chef magasin (`WAREHOUSE_MANAGER`) | 145 | 80 | 65 |
| Chef qualité (`QUALITY_MANAGER`) | 75 | 53 | 22 |
| Finance (`FINANCE`) | 375 | 228 | 147 |
| Opérateur (`OPERATOR`) | 37 | 19 | 18 |

### Responsable (`MANAGER`)

- **abandons** : `GET /api/abandons`, `POST /api/abandons/{aid}/annuler`
- **achats** : `GET /api/achats/avoirs`, `POST /api/achats/avoirs`, `GET /api/achats/avoirs/{aid}`, `POST /api/achats/avoirs/{aid}/affecter`, `POST /api/achats/avoirs/{aid}/annuler`, `GET /api/achats/balance-fournisseurs`, `GET /api/achats/bc`, `POST /api/achats/bc`, `POST /api/achats/bc/preview/pdf`, `GET /api/achats/bc/{bc_id}`, `PUT /api/achats/bc/{bc_id}`, `PUT /api/achats/bc/{bc_id}/cancel`, `POST /api/achats/bc/{bc_id}/email`, `PUT /api/achats/bc/{bc_id}/livraison`, `GET /api/achats/bc/{bc_id}/pdf`, `PUT /api/achats/bc/{bc_id}/statut`, `GET /api/achats/br`, `POST /api/achats/br`, `GET /api/achats/br-a-facturer`, `GET /api/achats/br/{br_id}`, `PUT /api/achats/br/{br_id}/cancel`, `PUT /api/achats/br/{br_id}/confirmer`, `DELETE /api/achats/br/{br_id}/litige`, `POST /api/achats/br/{br_id}/litige`, `GET /api/achats/br/{br_id}/pdf`, `PUT /api/achats/br/{br_id}/quantite`, `GET /api/achats/da`, `POST /api/achats/da`, `POST /api/achats/da/bulk-approve`, `PUT /api/achats/da/{da_id}`, `GET /api/achats/da/{da_id}/ba`, `PUT /api/achats/da/{da_id}/cancel`, `GET /api/achats/demandes-prix`, `POST /api/achats/demandes-prix`, `GET /api/achats/demandes-prix/{did}`, `POST /api/achats/demandes-prix/{did}/annuler`, `POST /api/achats/demandes-prix/{did}/commander`, `PUT /api/achats/demandes-prix/{did}/offres`, `GET /api/achats/demandes-prix/{did}/pdf`, `GET /api/achats/echeancier`, `GET /api/achats/effets`, `GET /api/achats/fa`, `POST /api/achats/fa`, `POST /api/achats/fa/from-brs`, `GET /api/achats/fa/{fa_id}`, `GET /api/achats/fa/{fa_id}/files`, `POST /api/achats/fa/{fa_id}/files`, `DELETE /api/achats/fa/{fa_id}/files/{file_id}`, `GET /api/achats/fa/{fa_id}/files/{file_id}`, `GET /api/achats/fa/{fa_id}/historique`, `PUT /api/achats/fa/{fa_id}/payer`, `GET /api/achats/fa/{fa_id}/pdf`, `GET /api/achats/fa/{fa_id}/rapprochement`, `GET /api/achats/paiements`, `POST /api/achats/paiements`, `PUT /api/achats/paiements/lignes/{lid}/effet`, `GET /api/achats/paiements/{pid}`, `POST /api/achats/paiements/{pid}/affecter`, `POST /api/achats/paiements/{pid}/annuler`, `GET /api/achats/retenues`, `GET /api/achats/retenues/{lid}/certificat`
- **analytics** : `GET /api/analytics/achats`, `GET /api/analytics/alerts`, `GET /api/analytics/business`, `GET /api/analytics/cashflow`, `GET /api/analytics/fournisseurs`, `GET /api/analytics/fournisseurs/{fournisseur}/bcs`, `GET /api/analytics/inventory`, `GET /api/analytics/materiaux`, `GET /api/analytics/materiaux/{mat_id}`, `GET /api/analytics/mom`, `GET /api/analytics/oee`, `GET /api/analytics/operateurs`, `GET /api/analytics/price-history`, `GET /api/analytics/production`, `GET /api/analytics/qualite`, `GET /api/analytics/studio/capacity`, `GET /api/analytics/studio/operations`, `GET /api/analytics/studio/profit`, `GET /api/analytics/studio/scrap`, `GET /api/analytics/traceabilite/{entity_type}/{entity_id}`
- **approvals** : `GET /api/approvals`, `GET /api/approvals/pending-count`, `POST /api/approvals/{req_id}/approve`, `POST /api/approvals/{req_id}/reject`
- **atp** : `GET /api/atp/check`, `GET /api/atp/overview`
- **auth** : `PUT /api/auth/langue`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/mfa/backup-codes`, `POST /api/auth/mfa/confirm`, `POST /api/auth/mfa/disable`, `POST /api/auth/mfa/enroll`, `POST /api/auth/mfa/setup/finish`, `POST /api/auth/mfa/setup/start`, `GET /api/auth/mfa/status`, `POST /api/auth/password/change`, `POST /api/auth/password/setup`, `GET /api/auth/roles`, `GET /api/auth/sso/callback`, `GET /api/auth/sso/config`, `GET /api/auth/sso/login`
- **authz** : `GET /api/authz/approval-limits`
- **avoirs** : `GET /api/avoirs`, `POST /api/avoirs`, `GET /api/avoirs/preparation/{facture_id}`, `GET /api/avoirs/{avoir_id}`, `POST /api/avoirs/{avoir_id}/affecter`, `POST /api/avoirs/{avoir_id}/annuler`, `GET /api/avoirs/{avoir_id}/pdf`
- **bc** : `GET /api/bc`
- **bl** : `GET /api/bl`, `POST /api/bl`, `GET /api/bl/commande/{commande_id}/restes`, `POST /api/bl/from-commande/{commande_id}`, `POST /api/bl/stock`, `GET /api/bl/stock/disponible`, `POST /api/bl/stock/preview/pdf`, `PUT /api/bl/{bl_id}`, `POST /api/bl/{bl_id}/annuler-stock`, `PUT /api/bl/{bl_id}/cancel`, `GET /api/bl/{bl_id}/detail`, `POST /api/bl/{bl_id}/email`, `PUT /api/bl/{bl_id}/lignes`, `PUT /api/bl/{bl_id}/lignes/{ligne_id}/prix`, `POST /api/bl/{bl_id}/livrer`, `PUT /api/bl/{bl_id}/livrer`, `GET /api/bl/{bl_id}/pdf`, `GET /api/bl/{bl_id}/pdf-stock`, `POST /api/bl/{bl_id}/valider`
- **br** : `GET /api/br`
- **charges** : `GET /api/charges`, `POST /api/charges`, `GET /api/charges/categories`, `POST /api/charges/categories`, `GET /api/charges/par-categorie`, `POST /api/charges/recurrentes`, `POST /api/charges/recurrentes/generer`, `GET /api/charges/recurrentes/liste`, `DELETE /api/charges/recurrentes/{rid}`, `PUT /api/charges/recurrentes/{rid}`, `GET /api/charges/{cid}`, `POST /api/charges/{cid}/annuler`, `GET /api/charges/{cid}/certificat-retenue`, `POST /api/charges/{cid}/decision`, `GET /api/charges/{cid}/justificatif`, `POST /api/charges/{cid}/payer`, `POST /api/charges/{cid}/soumettre`
- **clients** : `GET /api/clients`, `POST /api/clients`, `GET /api/clients/choix`, `GET /api/clients/next-code`, `DELETE /api/clients/{cid}`, `GET /api/clients/{cid}`, `PUT /api/clients/{cid}`, `GET /api/clients/{cid}/files`, `POST /api/clients/{cid}/files`, `DELETE /api/clients/{cid}/files/{fid}`, `GET /api/clients/{cid}/files/{fid}/download`, `GET /api/clients/{cid}/situation`, `GET /api/clients/{cid}/statement`
- **cloture** : `GET /api/cloture`, `GET /api/cloture/{periode}`, `POST /api/cloture/{periode}`, `GET /api/cloture/{periode}/export.csv`
- **commandes-client** : `GET /api/commandes-client`, `POST /api/commandes-client`, `POST /api/commandes-client/preview/pdf`, `DELETE /api/commandes-client/{cmd_id}`, `GET /api/commandes-client/{cmd_id}`, `POST /api/commandes-client/{cmd_id}/create-ofs`, `PUT /api/commandes-client/{cmd_id}/lignes/{ligne_id}/prix`, `GET /api/commandes-client/{cmd_id}/pdf`, `POST /api/commandes-client/{cmd_id}/produits`, `GET /api/commandes-client/{cmd_id}/proforma/pdf`, `PUT /api/commandes-client/{cmd_id}/reference-client`, `POST /api/commandes-client/{cmd_id}/resync-amount`, `PUT /api/commandes-client/{cmd_id}/statut`
- **comptabilite** : `GET /api/comptabilite/balance`, `GET /api/comptabilite/balance.csv`, `GET /api/comptabilite/export.csv`, `GET /api/comptabilite/grand-livre`, `GET /api/comptabilite/journaux`, `GET /api/comptabilite/od`, `POST /api/comptabilite/od`, `POST /api/comptabilite/od/{eid}/annuler`, `GET /api/comptabilite/parametres`, `PUT /api/comptabilite/parametres`, `GET /api/comptabilite/plan`, `POST /api/comptabilite/plan`, `PUT /api/comptabilite/plan/{numero}`
- **creances** : `GET /api/creances/client/{client_id}`, `POST /api/creances/promesse`, `POST /api/creances/relance`, `POST /api/creances/relance/email`, `GET /api/creances/relances/{client_id}`, `GET /api/creances/summary`
- **csp-report** : `POST /api/csp-report`
- **da** : `GET /api/da`
- **dashboard** : `GET /api/dashboard`, `GET /api/dashboard/finance`, `GET /api/dashboard/operator/{opId}/alerts`, `GET /api/dashboard/operator/{opId}/material-status`, `POST /api/dashboard/operator/{opId}/message`, `GET /api/dashboard/operator/{opId}/messages`, `GET /api/dashboard/operator/{opId}/tasks-timeline`, `GET /api/dashboard/operator/{operateur_id}`
- **devis** : `GET /api/devis`, `POST /api/devis`, `POST /api/devis/preview/pdf`, `DELETE /api/devis/{devis_id}`, `GET /api/devis/{devis_id}`, `PUT /api/devis/{devis_id}`, `POST /api/devis/{devis_id}/convert`, `POST /api/devis/{devis_id}/email`, `GET /api/devis/{devis_id}/pdf`, `GET /api/devis/{devis_id}/proforma/pdf`, `PUT /api/devis/{devis_id}/statut`
- **document-chain** : `GET /api/document-chain/achat/{kind}/{doc_id}`, `GET /api/document-chain/{kind}/{doc_id}`
- **documents** : `POST /api/documents/pdf-bulk`
- **echeanciers** : `GET /api/echeanciers`, `POST /api/echeanciers`, `GET /api/echeanciers/open-invoices`, `POST /api/echeanciers/preview`, `DELETE /api/echeanciers/{plan_id}`, `GET /api/echeanciers/{plan_id}`, `PUT /api/echeanciers/{plan_id}/lignes/{ligne_id}`, `POST /api/echeanciers/{plan_id}/lignes/{ligne_id}/encaisser`
- **efacture** : `GET /api/efacture`, `GET /api/efacture/avoirs/{avoir_id}/xml`, `GET /api/efacture/certificat`, `POST /api/efacture/export`, `PUT /api/efacture/statut`, `GET /api/efacture/ttn`, `POST /api/efacture/ttn/actualiser`, `POST /api/efacture/ttn/envoyer`, `GET /api/efacture/{facture_id}/xml`
- **effets** : `GET /api/effets/a-imprimer`, `POST /api/effets/calibrage`, `GET /api/effets/gabarits`, `GET /api/effets/historique`, `POST /api/effets/imprimer`
- **encaissements** : `GET /api/encaissements`, `POST /api/encaissements`, `POST /api/encaissements/batch`, `GET /api/encaissements/open-invoices`, `DELETE /api/encaissements/{enc_id}`, `GET /api/encaissements/{enc_id}`, `POST /api/encaissements/{enc_id}/affecter`, `PUT /api/encaissements/{enc_id}/rapprocher`, `PUT /api/encaissements/{enc_id}/statut`
- **facture** : `POST /api/facture/grouped`, `GET /api/facture/{of_id}`
- **factures** : `GET /api/factures`, `GET /api/factures/a-facturer`, `POST /api/factures/acompte`, `GET /api/factures/acomptes`, `GET /api/factures/bl-a-facturer`, `GET /api/factures/commande/{cmd_id}/a-facturer`, `GET /api/factures/eligible-ofs`, `POST /api/factures/estimate-bls`, `POST /api/factures/from-bls`, `POST /api/factures/from-commande/{cmd_id}`, `POST /api/factures/from-of/{of_id}`, `POST /api/factures/ouverture`, `POST /api/factures/preview-bls/pdf`, `POST /api/factures/preview-of/{of_id}/pdf`, `GET /api/factures/stats`, `DELETE /api/factures/{facture_id}`, `GET /api/factures/{facture_id}`, `POST /api/factures/{facture_id}/abandon`, `POST /api/factures/{facture_id}/email`, `GET /api/factures/{facture_id}/historique`, `PUT /api/factures/{facture_id}/lignes/{ligne_id}/prix`, `GET /api/factures/{facture_id}/pdf`, `PUT /api/factures/{facture_id}/statut`, `GET /api/factures/{facture_id}/versions`, `GET /api/factures/{facture_id}/versions/{version_id}/pdf`
- **fournisseurs** : `GET /api/fournisseurs`, `POST /api/fournisseurs`, `DELETE /api/fournisseurs/{fid}`, `GET /api/fournisseurs/{fid}`, `PUT /api/fournisseurs/{fid}`, `GET /api/fournisseurs/{fid}/files`, `POST /api/fournisseurs/{fid}/files`, `DELETE /api/fournisseurs/{fid}/files/{file_id}`, `GET /api/fournisseurs/{fid}/files/{file_id}`, `GET /api/fournisseurs/{fid}/releve`, `GET /api/fournisseurs/{fid}/situation`
- **health** : `GET /api/health`
- **immobilisations** : `GET /api/immobilisations`, `POST /api/immobilisations`, `GET /api/immobilisations/categories`, `GET /api/immobilisations/tableau`, `GET /api/immobilisations/{iid}`, `PUT /api/immobilisations/{iid}`, `POST /api/immobilisations/{iid}/sortie`
- **import** : `GET /api/import/entites`, `POST /api/import/{entite}/analyser`, `POST /api/import/{entite}/importer`, `GET /api/import/{entite}/modele`, `POST /api/import/{entite}/rejets`
- **inventory** : `GET /api/inventory/dashboard`, `GET /api/inventory/lots`, `GET /api/inventory/low-stock-count`, `GET /api/inventory/procurement`, `POST /api/inventory/purchase-orders`, `POST /api/inventory/receipts/{br_id}/post`, `GET /api/inventory/reorder-suggestions`, `POST /api/inventory/requisitions`
- **machines** : `GET /api/machines`, `POST /api/machines`, `GET /api/machines/heures-echues`, `GET /api/machines/stats/overview`, `DELETE /api/machines/{mid}`, `GET /api/machines/{mid}`, `PUT /api/machines/{mid}`, `PUT /api/machines/{mid}/heures`, `GET /api/machines/{mid}/operations`, `POST /api/machines/{mid}/transferer`
- **maintenance** : `GET /api/maintenance`, `POST /api/maintenance`, `GET /api/maintenance/stats/overview`, `DELETE /api/maintenance/{oid}`, `GET /api/maintenance/{oid}`, `PUT /api/maintenance/{oid}`, `PUT /api/maintenance/{oid}/cancel`
- **materiaux** : `GET /api/materiaux`, `POST /api/materiaux`, `POST /api/materiaux/mouvement`, `GET /api/materiaux/mouvements`, `DELETE /api/materiaux/{mat_id}`, `PUT /api/materiaux/{mat_id}`, `PUT /api/materiaux/{mat_id}/prix`, `GET /api/materiaux/{mat_id}/prix-historique`
- **modeles-document** : `GET /api/modeles-document`, `GET /api/modeles-document/disposition-standard`, `GET /api/modeles-document/{mid}`
- **mrp** : `POST /api/mrp/create-da`, `POST /api/mrp/create-da-bulk`, `GET /api/mrp/run`
- **notifications** : `GET /api/notifications`, `GET /api/notifications/activity`, `POST /api/notifications/activity`, `GET /api/notifications/activity/entity/{entity_type}/{entity_id}`, `GET /api/notifications/activity/stats`, `GET /api/notifications/lues`, `POST /api/notifications/lues`
- **of** : `GET /api/of`, `POST /api/of`, `GET /api/of/chefs`, `GET /api/of/late-count`, `GET /api/of/matieres-pretes`, `GET /api/of/operateurs-occupes`, `DELETE /api/of/{of_id}`, `GET /api/of/{of_id}`, `PUT /api/of/{of_id}`, `GET /api/of/{of_id}/bom`, `POST /api/of/{of_id}/bom`, `PUT /api/of/{of_id}/bom`, `DELETE /api/of/{of_id}/bom/{mat_id}`, `PUT /api/of/{of_id}/cancel`, `GET /api/of/{of_id}/documents`, `POST /api/of/{of_id}/documents`, `DELETE /api/of/{of_id}/documents/{doc_id}`, `PUT /api/of/{of_id}/documents/{doc_id}`, `GET /api/of/{of_id}/documents/{doc_id}/download`, `GET /api/of/{of_id}/dossier`, `POST /api/of/{of_id}/duplicate`, `GET /api/of/{of_id}/fiche`, `PUT /api/of/{of_id}/full`, `GET /api/of/{of_id}/operations`, `POST /api/of/{of_id}/operations`, `DELETE /api/of/{of_id}/operations/{op_id}`, `PUT /api/of/{of_id}/operations/{op_id}`, `PUT /api/of/{of_id}/operations/{op_id}/operateurs`, `GET /api/of/{of_id}/plans`, `GET /api/of/{of_id}/plans/{doc_id}/download`, `PUT /api/of/{of_id}/prix`, `PUT /api/of/{of_id}/prix-snapshot`
- **operateurs** : `GET /api/operateurs`, `POST /api/operateurs`, `DELETE /api/operateurs/{op_id}`, `GET /api/operateurs/{op_id}`, `PUT /api/operateurs/{op_id}`, `POST /api/operateurs/{op_id}/create-user`
- **operation-types** : `GET /api/operation-types`
- **paie** : `GET /api/paie/attestations`, `POST /api/paie/attestations`, `POST /api/paie/attestations/{aid}/annuler`, `GET /api/paie/attestations/{aid}/pdf`, `GET /api/paie/avances`, `POST /api/paie/avances`, `POST /api/paie/avances/{aid}/annuler`, `GET /api/paie/cnss`, `GET /api/paie/cnss/pdf`, `GET /api/paie/cnss/xlsx`, `GET /api/paie/configuration`, `GET /api/paie/employes`, `POST /api/paie/employes`, `POST /api/paie/employes/depuis-operateurs`, `PUT /api/paie/employes/{eid}`, `POST /api/paie/employes/{eid}/depart`, `GET /api/paie/livre`, `GET /api/paie/presence`, `GET /api/paie/rattrapage-perte-emploi`, `GET /api/paie/recap`, `GET /api/paie/salaires`, `GET /api/paie/salaires/fiches.pdf`, `GET /api/paie/salaires/fiches.zip`, `POST /api/paie/salaires/payer`, `POST /api/paie/salaires/preparer`, `POST /api/paie/salaires/valider`, `PUT /api/paie/salaires/{sid}`, `POST /api/paie/salaires/{sid}/annuler`, `GET /api/paie/salaires/{sid}/fiche`, `POST /api/paie/salaires/{sid}/recalculer`, `GET /api/paie/virements`, `POST /api/paie/virements`, `GET /api/paie/virements/{oid}`, `POST /api/paie/virements/{oid}/annuler`, `POST /api/paie/virements/{oid}/envoyer`, `POST /api/paie/virements/{oid}/executer`, `GET /api/paie/virements/{oid}/fichier`, `GET /api/paie/virements/{oid}/lettre.pdf`
- **parametres-financiers** : `GET /api/parametres-financiers`, `GET /api/parametres-financiers/banques`, `GET /api/parametres-financiers/paie`, `GET /api/parametres-financiers/valeurs`, `GET /api/parametres-financiers/{cle}/historique`
- **planning** : `GET /api/planning`, `POST /api/planning`, `GET /api/planning/gantt`, `DELETE /api/planning/{pid}`, `PUT /api/planning/{pid}`
- **pricing** : `GET /api/pricing/conditions`, `POST /api/pricing/conditions`, `DELETE /api/pricing/conditions/{cond_id}`, `GET /api/pricing/last-prices`, `POST /api/pricing/quote`
- **produits** : `GET /api/produits`, `POST /api/produits`, `GET /api/produits/a-completer/count`, `DELETE /api/produits/{pid}`, `GET /api/produits/{pid}`, `PUT /api/produits/{pid}`, `GET /api/produits/{pid}/bom`, `POST /api/produits/{pid}/bom`, `PUT /api/produits/{pid}/bom`, `DELETE /api/produits/{pid}/bom/{mid}`, `PUT /api/produits/{pid}/prix`, `GET /api/produits/{pid}/prix-historique`, `POST /api/produits/{pid}/prix/appliquer`, `GET /api/produits/{pid}/prix/documents`, `POST /api/produits/{pid}/stock-direct`
- **qualite** : `GET /api/qualite/controles`, `POST /api/qualite/controles`, `PUT /api/qualite/controles/{cid}`, `GET /api/qualite/cq/{cqId}`, `GET /api/qualite/nc`, `POST /api/qualite/nc`, `GET /api/qualite/nc/open-count`, `GET /api/qualite/nc/{nid}`, `PUT /api/qualite/nc/{nid}`, `GET /api/qualite/nc/{nid}/timeline`, `GET /api/qualite/stats`
- **rapports** : `GET /api/rapports/operateurs`, `GET /api/rapports/production-mensuelle`, `GET /api/rapports/stock-alertes`
- **remboursements** : `GET /api/remboursements`, `POST /api/remboursements`, `POST /api/remboursements/{rid}/annuler`
- **retenues** : `GET /api/retenues`, `POST /api/retenues`, `PUT /api/retenues/{rid}`, `POST /api/retenues/{rid}/annuler`
- **settings** : `GET /api/settings/flat`, `GET /api/settings/session`
- **shifts** : `GET /api/shifts/attendance`, `GET /api/shifts/attendance-month`, `POST /api/shifts/end`, `GET /api/shifts/history`, `GET /api/shifts/kpis`, `POST /api/shifts/ping`, `POST /api/shifts/start`, `GET /api/shifts/today`, `PUT /api/shifts/{shift_id}/end`
- **tresorerie** : `GET /api/tresorerie/activity`, `GET /api/tresorerie/arretes`, `POST /api/tresorerie/arretes`, `GET /api/tresorerie/banques`, `POST /api/tresorerie/banques`, `GET /api/tresorerie/batches`, `POST /api/tresorerie/batches`, `DELETE /api/tresorerie/batches/{batch_id}`, `PUT /api/tresorerie/batches/{batch_id}`, `PUT /api/tresorerie/batches/{batch_id}/submit`, `GET /api/tresorerie/cheques`, `POST /api/tresorerie/cheques`, `DELETE /api/tresorerie/cheques/{cheque_id}`, `PUT /api/tresorerie/cheques/{cheque_id}`, `GET /api/tresorerie/comptes`, `POST /api/tresorerie/comptes`, `PUT /api/tresorerie/comptes/{cid}`, `GET /api/tresorerie/comptes/{cid}/rapprochement`, `GET /api/tresorerie/comptes/{cid}/releve`, `POST /api/tresorerie/comptes/{cid}/releve-import`, `GET /api/tresorerie/comptes/{cid}/releve.csv`, `GET /api/tresorerie/config`, `PUT /api/tresorerie/config`, `GET /api/tresorerie/dashboard`, `GET /api/tresorerie/echeancier`, `GET /api/tresorerie/especes`, `POST /api/tresorerie/especes`, `DELETE /api/tresorerie/especes/{espece_id}`, `POST /api/tresorerie/extract-scan`, `GET /api/tresorerie/lettres-change`, `POST /api/tresorerie/lettres-change`, `DELETE /api/tresorerie/lettres-change/{lettre_id}`, `PUT /api/tresorerie/lettres-change/{lettre_id}`, `POST /api/tresorerie/mouvements`, `POST /api/tresorerie/mouvements/{mid}/annuler`, `PUT /api/tresorerie/mouvements/{mid}/compte`, `PUT /api/tresorerie/mouvements/{mid}/rapprocher`, `GET /api/tresorerie/notifications`, `PUT /api/tresorerie/notifications/{notif_id}/read`, `GET /api/tresorerie/periode`, `POST /api/tresorerie/rapprochement/match`, `POST /api/tresorerie/releve-lignes/{lid}/creer-mouvement`, `POST /api/tresorerie/releve-lignes/{lid}/encaisser`, `GET /api/tresorerie/releve-lignes/{lid}/pistes`, `POST /api/tresorerie/sync`, `POST /api/tresorerie/test-email`, `GET /api/tresorerie/virements`, `POST /api/tresorerie/virements`, `POST /api/tresorerie/virements/{vid}/annuler`
- **tva** : `GET /api/tva/calendrier`, `GET /api/tva/declaration`, `POST /api/tva/declaration/{periode}/deposer`, `GET /api/tva/declaration/{periode}/export.csv`, `GET /api/tva/declaration/{periode}/tej`, `GET /api/tva/declaration/{periode}/tej.xml`, `GET /api/tva/declarations`, `POST /api/tva/paiements`
- **variants** : `GET /api/variants/all`, `POST /api/variants/characteristics`, `DELETE /api/variants/characteristics/{cid}`, `POST /api/variants/configure`, `GET /api/variants/product/{produit_id}/config`, `POST /api/variants/values`, `DELETE /api/variants/values/{vid}`
- **warehouses** : `GET /api/warehouses`, `POST /api/warehouses`, `GET /api/warehouses/lots/trace`, `POST /api/warehouses/quants/transfer`, `GET /api/warehouses/stock/by-material/{materiau_id}`, `GET /api/warehouses/stock/overview`, `GET /api/warehouses/{wid}/bins`, `POST /api/warehouses/{wid}/bins`

### Superviseur (`SUPERVISOR`)

- **achats** : `GET /api/achats/bc`, `GET /api/achats/br`, `GET /api/achats/da`, `POST /api/achats/da`, `POST /api/achats/da/bulk-approve`, `GET /api/achats/da/{da_id}/ba`
- **approvals** : `GET /api/approvals`, `GET /api/approvals/pending-count`, `POST /api/approvals/{req_id}/approve`, `POST /api/approvals/{req_id}/reject`
- **auth** : `PUT /api/auth/langue`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/mfa/backup-codes`, `POST /api/auth/mfa/confirm`, `POST /api/auth/mfa/disable`, `POST /api/auth/mfa/enroll`, `POST /api/auth/mfa/setup/finish`, `POST /api/auth/mfa/setup/start`, `GET /api/auth/mfa/status`, `POST /api/auth/password/change`, `POST /api/auth/password/setup`, `GET /api/auth/roles`, `GET /api/auth/sso/callback`, `GET /api/auth/sso/config`, `GET /api/auth/sso/login`
- **bl** : `GET /api/bl`, `POST /api/bl`, `GET /api/bl/commande/{commande_id}/restes`, `POST /api/bl/from-commande/{commande_id}`, `POST /api/bl/stock`, `GET /api/bl/stock/disponible`, `POST /api/bl/stock/preview/pdf`, `PUT /api/bl/{bl_id}`, `PUT /api/bl/{bl_id}/cancel`, `GET /api/bl/{bl_id}/detail`, `PUT /api/bl/{bl_id}/lignes`, `POST /api/bl/{bl_id}/livrer`, `PUT /api/bl/{bl_id}/livrer`, `GET /api/bl/{bl_id}/pdf`, `GET /api/bl/{bl_id}/pdf-stock`, `POST /api/bl/{bl_id}/valider`
- **charges** : `GET /api/charges`, `POST /api/charges`, `GET /api/charges/categories`, `GET /api/charges/par-categorie`, `GET /api/charges/{cid}`, `GET /api/charges/{cid}/justificatif`, `POST /api/charges/{cid}/soumettre`
- **clients** : `GET /api/clients/choix`, `GET /api/clients/{cid}/situation`
- **csp-report** : `POST /api/csp-report`
- **dashboard** : `GET /api/dashboard`, `GET /api/dashboard/operator/{opId}/alerts`, `GET /api/dashboard/operator/{opId}/material-status`, `POST /api/dashboard/operator/{opId}/message`, `GET /api/dashboard/operator/{opId}/messages`, `GET /api/dashboard/operator/{opId}/tasks-timeline`, `GET /api/dashboard/operator/{operateur_id}`
- **documents** : `POST /api/documents/pdf-bulk`
- **health** : `GET /api/health`
- **inventory** : `GET /api/inventory/dashboard`, `GET /api/inventory/low-stock-count`
- **machines** : `GET /api/machines`, `GET /api/machines/heures-echues`, `GET /api/machines/{mid}`
- **maintenance** : `GET /api/maintenance`, `GET /api/maintenance/{oid}`
- **materiaux** : `GET /api/materiaux`, `GET /api/materiaux/mouvements`
- **notifications** : `GET /api/notifications`, `POST /api/notifications/activity`, `GET /api/notifications/lues`, `POST /api/notifications/lues`
- **of** : `GET /api/of`, `POST /api/of`, `GET /api/of/chefs`, `GET /api/of/late-count`, `GET /api/of/matieres-pretes`, `GET /api/of/operateurs-occupes`, `DELETE /api/of/{of_id}`, `GET /api/of/{of_id}`, `PUT /api/of/{of_id}`, `GET /api/of/{of_id}/bom`, `POST /api/of/{of_id}/bom`, `PUT /api/of/{of_id}/bom`, `DELETE /api/of/{of_id}/bom/{mat_id}`, `PUT /api/of/{of_id}/cancel`, `POST /api/of/{of_id}/duplicate`, `GET /api/of/{of_id}/fiche`, `PUT /api/of/{of_id}/full`, `GET /api/of/{of_id}/operations`, `POST /api/of/{of_id}/operations`, `DELETE /api/of/{of_id}/operations/{op_id}`, `PUT /api/of/{of_id}/operations/{op_id}`, `PUT /api/of/{of_id}/operations/{op_id}/operateurs`, `GET /api/of/{of_id}/plans`, `GET /api/of/{of_id}/plans/{doc_id}/download`
- **operateurs** : `GET /api/operateurs`, `GET /api/operateurs/{op_id}`
- **operation-types** : `GET /api/operation-types`
- **planning** : `GET /api/planning`, `GET /api/planning/gantt`
- **produits** : `GET /api/produits`, `GET /api/produits/{pid}`, `GET /api/produits/{pid}/bom`
- **qualite** : `GET /api/qualite/controles`, `POST /api/qualite/controles`, `PUT /api/qualite/controles/{cid}`, `GET /api/qualite/cq/{cqId}`, `GET /api/qualite/nc`, `POST /api/qualite/nc`, `GET /api/qualite/nc/open-count`, `GET /api/qualite/nc/{nid}`, `PUT /api/qualite/nc/{nid}`, `GET /api/qualite/nc/{nid}/timeline`, `GET /api/qualite/stats`
- **settings** : `GET /api/settings/flat`, `GET /api/settings/session`
- **shifts** : `GET /api/shifts/attendance`, `GET /api/shifts/attendance-month`, `POST /api/shifts/end`, `GET /api/shifts/history`, `GET /api/shifts/kpis`, `POST /api/shifts/ping`, `POST /api/shifts/start`, `GET /api/shifts/today`, `PUT /api/shifts/{shift_id}/end`
- **variants** : `POST /api/variants/configure`, `GET /api/variants/product/{produit_id}/config`

### Chef d'atelier (`CHEF_ATELIER`)

- **achats** : `GET /api/achats/bc`, `GET /api/achats/br`, `GET /api/achats/da`, `POST /api/achats/da`, `PUT /api/achats/da/{da_id}`, `GET /api/achats/da/{da_id}/ba`, `PUT /api/achats/da/{da_id}/cancel`
- **atp** : `GET /api/atp/check`, `GET /api/atp/overview`
- **auth** : `PUT /api/auth/langue`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/mfa/backup-codes`, `POST /api/auth/mfa/confirm`, `POST /api/auth/mfa/disable`, `POST /api/auth/mfa/enroll`, `POST /api/auth/mfa/setup/finish`, `POST /api/auth/mfa/setup/start`, `GET /api/auth/mfa/status`, `POST /api/auth/password/change`, `POST /api/auth/password/setup`, `GET /api/auth/roles`, `GET /api/auth/sso/callback`, `GET /api/auth/sso/config`, `GET /api/auth/sso/login`
- **bl** : `GET /api/bl`, `POST /api/bl`, `GET /api/bl/commande/{commande_id}/restes`, `POST /api/bl/from-commande/{commande_id}`, `POST /api/bl/stock`, `GET /api/bl/stock/disponible`, `POST /api/bl/stock/preview/pdf`, `PUT /api/bl/{bl_id}`, `PUT /api/bl/{bl_id}/cancel`, `GET /api/bl/{bl_id}/detail`, `PUT /api/bl/{bl_id}/lignes`, `POST /api/bl/{bl_id}/livrer`, `PUT /api/bl/{bl_id}/livrer`, `GET /api/bl/{bl_id}/pdf`, `GET /api/bl/{bl_id}/pdf-stock`, `POST /api/bl/{bl_id}/valider`
- **charges** : `GET /api/charges`, `POST /api/charges`, `GET /api/charges/categories`, `GET /api/charges/par-categorie`, `GET /api/charges/{cid}`, `GET /api/charges/{cid}/justificatif`, `POST /api/charges/{cid}/soumettre`
- **clients** : `GET /api/clients/choix`, `GET /api/clients/{cid}/situation`
- **csp-report** : `POST /api/csp-report`
- **da** : `GET /api/da`
- **dashboard** : `GET /api/dashboard`, `GET /api/dashboard/operator/{opId}/alerts`, `GET /api/dashboard/operator/{opId}/material-status`, `POST /api/dashboard/operator/{opId}/message`, `GET /api/dashboard/operator/{opId}/messages`, `GET /api/dashboard/operator/{opId}/tasks-timeline`, `GET /api/dashboard/operator/{operateur_id}`
- **documents** : `POST /api/documents/pdf-bulk`
- **health** : `GET /api/health`
- **inventory** : `GET /api/inventory/dashboard`, `GET /api/inventory/lots`, `GET /api/inventory/low-stock-count`, `GET /api/inventory/procurement`, `GET /api/inventory/reorder-suggestions`, `POST /api/inventory/requisitions`
- **machines** : `GET /api/machines`, `POST /api/machines`, `GET /api/machines/heures-echues`, `GET /api/machines/stats/overview`, `GET /api/machines/{mid}`, `PUT /api/machines/{mid}`, `PUT /api/machines/{mid}/heures`, `GET /api/machines/{mid}/operations`, `POST /api/machines/{mid}/transferer`
- **maintenance** : `GET /api/maintenance`, `POST /api/maintenance`, `GET /api/maintenance/stats/overview`, `DELETE /api/maintenance/{oid}`, `GET /api/maintenance/{oid}`, `PUT /api/maintenance/{oid}`, `PUT /api/maintenance/{oid}/cancel`
- **materiaux** : `GET /api/materiaux`, `GET /api/materiaux/mouvements`
- **mrp** : `POST /api/mrp/create-da`, `POST /api/mrp/create-da-bulk`, `GET /api/mrp/run`
- **notifications** : `GET /api/notifications`, `POST /api/notifications/activity`, `GET /api/notifications/lues`, `POST /api/notifications/lues`
- **of** : `GET /api/of`, `POST /api/of`, `GET /api/of/chefs`, `GET /api/of/late-count`, `GET /api/of/matieres-pretes`, `GET /api/of/operateurs-occupes`, `DELETE /api/of/{of_id}`, `GET /api/of/{of_id}`, `PUT /api/of/{of_id}`, `GET /api/of/{of_id}/bom`, `POST /api/of/{of_id}/bom`, `PUT /api/of/{of_id}/bom`, `DELETE /api/of/{of_id}/bom/{mat_id}`, `PUT /api/of/{of_id}/cancel`, `GET /api/of/{of_id}/documents`, `POST /api/of/{of_id}/documents`, `PUT /api/of/{of_id}/documents/{doc_id}`, `GET /api/of/{of_id}/documents/{doc_id}/download`, `GET /api/of/{of_id}/dossier`, `POST /api/of/{of_id}/duplicate`, `GET /api/of/{of_id}/fiche`, `PUT /api/of/{of_id}/full`, `GET /api/of/{of_id}/operations`, `POST /api/of/{of_id}/operations`, `DELETE /api/of/{of_id}/operations/{op_id}`, `PUT /api/of/{of_id}/operations/{op_id}`, `PUT /api/of/{of_id}/operations/{op_id}/operateurs`, `GET /api/of/{of_id}/plans`, `GET /api/of/{of_id}/plans/{doc_id}/download`
- **operateurs** : `GET /api/operateurs`, `POST /api/operateurs`, `GET /api/operateurs/{op_id}`, `PUT /api/operateurs/{op_id}`
- **operation-types** : `GET /api/operation-types`
- **planning** : `GET /api/planning`, `POST /api/planning`, `GET /api/planning/gantt`, `DELETE /api/planning/{pid}`, `PUT /api/planning/{pid}`
- **produits** : `GET /api/produits`, `GET /api/produits/{pid}`, `GET /api/produits/{pid}/bom`
- **qualite** : `GET /api/qualite/controles`, `POST /api/qualite/nc`
- **settings** : `GET /api/settings/flat`, `GET /api/settings/session`
- **shifts** : `POST /api/shifts/end`, `GET /api/shifts/history`, `POST /api/shifts/ping`, `POST /api/shifts/start`, `GET /api/shifts/today`
- **variants** : `POST /api/variants/configure`, `GET /api/variants/product/{produit_id}/config`
- **warehouses** : `GET /api/warehouses`, `GET /api/warehouses/lots/trace`, `POST /api/warehouses/quants/transfer`, `GET /api/warehouses/stock/by-material/{materiau_id}`, `GET /api/warehouses/stock/overview`, `GET /api/warehouses/{wid}/bins`

### Chef magasin (`WAREHOUSE_MANAGER`)

- **achats** : `GET /api/achats/bc`, `POST /api/achats/bc`, `POST /api/achats/bc/preview/pdf`, `GET /api/achats/bc/{bc_id}`, `PUT /api/achats/bc/{bc_id}`, `PUT /api/achats/bc/{bc_id}/cancel`, `POST /api/achats/bc/{bc_id}/email`, `PUT /api/achats/bc/{bc_id}/livraison`, `GET /api/achats/bc/{bc_id}/pdf`, `PUT /api/achats/bc/{bc_id}/statut`, `GET /api/achats/br`, `POST /api/achats/br`, `GET /api/achats/br/{br_id}`, `PUT /api/achats/br/{br_id}/cancel`, `PUT /api/achats/br/{br_id}/confirmer`, `DELETE /api/achats/br/{br_id}/litige`, `POST /api/achats/br/{br_id}/litige`, `GET /api/achats/br/{br_id}/pdf`, `PUT /api/achats/br/{br_id}/quantite`, `GET /api/achats/da`, `POST /api/achats/da`, `PUT /api/achats/da/{da_id}`, `GET /api/achats/da/{da_id}/ba`, `PUT /api/achats/da/{da_id}/cancel`, `GET /api/achats/demandes-prix`, `POST /api/achats/demandes-prix`, `GET /api/achats/demandes-prix/{did}`, `POST /api/achats/demandes-prix/{did}/annuler`, `POST /api/achats/demandes-prix/{did}/commander`, `PUT /api/achats/demandes-prix/{did}/offres`, `GET /api/achats/demandes-prix/{did}/pdf`, `GET /api/achats/fa`, `GET /api/achats/fa/{fa_id}`, `GET /api/achats/fa/{fa_id}/files`, `POST /api/achats/fa/{fa_id}/files`, `GET /api/achats/fa/{fa_id}/files/{file_id}`, `GET /api/achats/fa/{fa_id}/pdf`, `GET /api/achats/fa/{fa_id}/rapprochement`
- **atp** : `GET /api/atp/check`, `GET /api/atp/overview`
- **auth** : `PUT /api/auth/langue`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/mfa/backup-codes`, `POST /api/auth/mfa/confirm`, `POST /api/auth/mfa/disable`, `POST /api/auth/mfa/enroll`, `POST /api/auth/mfa/setup/finish`, `POST /api/auth/mfa/setup/start`, `GET /api/auth/mfa/status`, `POST /api/auth/password/change`, `POST /api/auth/password/setup`, `GET /api/auth/roles`, `GET /api/auth/sso/callback`, `GET /api/auth/sso/config`, `GET /api/auth/sso/login`
- **bc** : `GET /api/bc`
- **bl** : `GET /api/bl`, `GET /api/bl/commande/{commande_id}/restes`, `POST /api/bl/from-commande/{commande_id}`, `POST /api/bl/stock`, `GET /api/bl/stock/disponible`, `POST /api/bl/stock/preview/pdf`, `PUT /api/bl/{bl_id}/cancel`, `GET /api/bl/{bl_id}/detail`, `PUT /api/bl/{bl_id}/lignes`, `GET /api/bl/{bl_id}/pdf`, `GET /api/bl/{bl_id}/pdf-stock`, `POST /api/bl/{bl_id}/valider`
- **br** : `GET /api/br`
- **charges** : `GET /api/charges`, `POST /api/charges`, `GET /api/charges/categories`, `GET /api/charges/par-categorie`, `GET /api/charges/{cid}`, `GET /api/charges/{cid}/justificatif`, `POST /api/charges/{cid}/soumettre`
- **clients** : `GET /api/clients/{cid}/situation`
- **csp-report** : `POST /api/csp-report`
- **da** : `GET /api/da`
- **dashboard** : `GET /api/dashboard`
- **document-chain** : `GET /api/document-chain/achat/{kind}/{doc_id}`
- **documents** : `POST /api/documents/pdf-bulk`
- **fournisseurs** : `GET /api/fournisseurs`, `POST /api/fournisseurs`, `DELETE /api/fournisseurs/{fid}`, `GET /api/fournisseurs/{fid}`, `PUT /api/fournisseurs/{fid}`, `GET /api/fournisseurs/{fid}/files`, `POST /api/fournisseurs/{fid}/files`, `DELETE /api/fournisseurs/{fid}/files/{file_id}`, `GET /api/fournisseurs/{fid}/files/{file_id}`
- **health** : `GET /api/health`
- **import** : `GET /api/import/entites`, `POST /api/import/{entite}/analyser`, `POST /api/import/{entite}/importer`, `GET /api/import/{entite}/modele`, `POST /api/import/{entite}/rejets`
- **inventory** : `GET /api/inventory/dashboard`, `GET /api/inventory/lots`, `GET /api/inventory/low-stock-count`, `GET /api/inventory/procurement`, `GET /api/inventory/reorder-suggestions`, `POST /api/inventory/requisitions`
- **machines** : `GET /api/machines`, `GET /api/machines/heures-echues`, `GET /api/machines/{mid}`
- **materiaux** : `GET /api/materiaux`, `POST /api/materiaux`, `POST /api/materiaux/mouvement`, `GET /api/materiaux/mouvements`, `PUT /api/materiaux/{mat_id}`, `PUT /api/materiaux/{mat_id}/prix`, `GET /api/materiaux/{mat_id}/prix-historique`
- **mrp** : `POST /api/mrp/create-da`, `POST /api/mrp/create-da-bulk`, `GET /api/mrp/run`
- **notifications** : `GET /api/notifications`, `POST /api/notifications/activity`, `GET /api/notifications/lues`, `POST /api/notifications/lues`
- **of** : `GET /api/of`, `GET /api/of/{of_id}/dossier`
- **produits** : `GET /api/produits`, `GET /api/produits/{pid}`, `GET /api/produits/{pid}/bom`, `GET /api/produits/{pid}/prix-historique`
- **qualite** : `POST /api/qualite/nc`
- **settings** : `GET /api/settings/flat`, `GET /api/settings/session`
- **shifts** : `POST /api/shifts/end`, `GET /api/shifts/history`, `POST /api/shifts/ping`, `POST /api/shifts/start`, `GET /api/shifts/today`
- **variants** : `GET /api/variants/all`, `POST /api/variants/configure`, `GET /api/variants/product/{produit_id}/config`
- **warehouses** : `GET /api/warehouses`, `GET /api/warehouses/lots/trace`, `POST /api/warehouses/quants/transfer`, `GET /api/warehouses/stock/by-material/{materiau_id}`, `GET /api/warehouses/stock/overview`, `GET /api/warehouses/{wid}/bins`

### Chef qualité (`QUALITY_MANAGER`)

- **analytics** : `GET /api/analytics/alerts`, `GET /api/analytics/inventory`, `GET /api/analytics/oee`, `GET /api/analytics/price-history`, `GET /api/analytics/production`, `GET /api/analytics/qualite`, `GET /api/analytics/traceabilite/{entity_type}/{entity_id}`
- **auth** : `PUT /api/auth/langue`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/mfa/backup-codes`, `POST /api/auth/mfa/confirm`, `POST /api/auth/mfa/disable`, `POST /api/auth/mfa/enroll`, `POST /api/auth/mfa/setup/finish`, `POST /api/auth/mfa/setup/start`, `GET /api/auth/mfa/status`, `POST /api/auth/password/change`, `POST /api/auth/password/setup`, `GET /api/auth/roles`, `GET /api/auth/sso/callback`, `GET /api/auth/sso/config`, `GET /api/auth/sso/login`
- **bl** : `GET /api/bl`, `GET /api/bl/commande/{commande_id}/restes`, `GET /api/bl/{bl_id}/detail`, `GET /api/bl/{bl_id}/pdf`, `GET /api/bl/{bl_id}/pdf-stock`
- **csp-report** : `POST /api/csp-report`
- **dashboard** : `GET /api/dashboard`
- **documents** : `POST /api/documents/pdf-bulk`
- **health** : `GET /api/health`
- **materiaux** : `GET /api/materiaux`
- **notifications** : `GET /api/notifications`, `POST /api/notifications/activity`, `GET /api/notifications/lues`, `POST /api/notifications/lues`
- **of** : `GET /api/of`, `GET /api/of/chefs`, `GET /api/of/late-count`, `GET /api/of/matieres-pretes`, `GET /api/of/{of_id}`, `GET /api/of/{of_id}/bom`, `GET /api/of/{of_id}/documents`, `GET /api/of/{of_id}/documents/{doc_id}/download`, `GET /api/of/{of_id}/dossier`, `GET /api/of/{of_id}/fiche`, `GET /api/of/{of_id}/operations`
- **operateurs** : `GET /api/operateurs`, `GET /api/operateurs/{op_id}`
- **produits** : `GET /api/produits`, `GET /api/produits/{pid}`, `GET /api/produits/{pid}/bom`
- **qualite** : `GET /api/qualite/controles`, `POST /api/qualite/controles`, `PUT /api/qualite/controles/{cid}`, `GET /api/qualite/cq/{cqId}`, `GET /api/qualite/nc`, `POST /api/qualite/nc`, `GET /api/qualite/nc/open-count`, `GET /api/qualite/nc/{nid}`, `PUT /api/qualite/nc/{nid}`, `GET /api/qualite/nc/{nid}/timeline`, `GET /api/qualite/stats`
- **rapports** : `GET /api/rapports/operateurs`, `GET /api/rapports/production-mensuelle`, `GET /api/rapports/stock-alertes`
- **settings** : `GET /api/settings/flat`, `GET /api/settings/session`
- **shifts** : `POST /api/shifts/end`, `GET /api/shifts/history`, `POST /api/shifts/ping`, `POST /api/shifts/start`, `GET /api/shifts/today`

### Finance (`FINANCE`)

- **abandons** : `GET /api/abandons`
- **achats** : `GET /api/achats/avoirs`, `POST /api/achats/avoirs`, `GET /api/achats/avoirs/{aid}`, `POST /api/achats/avoirs/{aid}/affecter`, `GET /api/achats/balance-fournisseurs`, `GET /api/achats/bc`, `GET /api/achats/bc/{bc_id}`, `POST /api/achats/bc/{bc_id}/email`, `GET /api/achats/bc/{bc_id}/pdf`, `GET /api/achats/br`, `GET /api/achats/br-a-facturer`, `GET /api/achats/br/{br_id}`, `DELETE /api/achats/br/{br_id}/litige`, `POST /api/achats/br/{br_id}/litige`, `GET /api/achats/br/{br_id}/pdf`, `GET /api/achats/da`, `GET /api/achats/da/{da_id}/ba`, `GET /api/achats/echeancier`, `GET /api/achats/effets`, `GET /api/achats/fa`, `POST /api/achats/fa`, `POST /api/achats/fa/from-brs`, `GET /api/achats/fa/{fa_id}`, `GET /api/achats/fa/{fa_id}/files`, `POST /api/achats/fa/{fa_id}/files`, `DELETE /api/achats/fa/{fa_id}/files/{file_id}`, `GET /api/achats/fa/{fa_id}/files/{file_id}`, `GET /api/achats/fa/{fa_id}/historique`, `PUT /api/achats/fa/{fa_id}/payer`, `GET /api/achats/fa/{fa_id}/pdf`, `GET /api/achats/fa/{fa_id}/rapprochement`, `GET /api/achats/paiements`, `POST /api/achats/paiements`, `PUT /api/achats/paiements/lignes/{lid}/effet`, `GET /api/achats/paiements/{pid}`, `POST /api/achats/paiements/{pid}/affecter`, `GET /api/achats/retenues`, `GET /api/achats/retenues/{lid}/certificat`
- **analytics** : `GET /api/analytics/achats`, `GET /api/analytics/alerts`, `GET /api/analytics/business`, `GET /api/analytics/cashflow`, `GET /api/analytics/fournisseurs`, `GET /api/analytics/fournisseurs/{fournisseur}/bcs`, `GET /api/analytics/inventory`, `GET /api/analytics/materiaux`, `GET /api/analytics/materiaux/{mat_id}`, `GET /api/analytics/mom`, `GET /api/analytics/oee`, `GET /api/analytics/operateurs`, `GET /api/analytics/price-history`, `GET /api/analytics/production`, `GET /api/analytics/qualite`, `GET /api/analytics/studio/capacity`, `GET /api/analytics/studio/operations`, `GET /api/analytics/studio/profit`, `GET /api/analytics/studio/scrap`, `GET /api/analytics/traceabilite/{entity_type}/{entity_id}`
- **approvals** : `GET /api/approvals`, `GET /api/approvals/pending-count`, `POST /api/approvals/{req_id}/approve`, `POST /api/approvals/{req_id}/reject`
- **auth** : `PUT /api/auth/langue`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/mfa/backup-codes`, `POST /api/auth/mfa/confirm`, `POST /api/auth/mfa/disable`, `POST /api/auth/mfa/enroll`, `POST /api/auth/mfa/setup/finish`, `POST /api/auth/mfa/setup/start`, `GET /api/auth/mfa/status`, `POST /api/auth/password/change`, `POST /api/auth/password/setup`, `GET /api/auth/roles`, `GET /api/auth/sso/callback`, `GET /api/auth/sso/config`, `GET /api/auth/sso/login`
- **avoirs** : `GET /api/avoirs`, `POST /api/avoirs`, `GET /api/avoirs/preparation/{facture_id}`, `GET /api/avoirs/{avoir_id}`, `POST /api/avoirs/{avoir_id}/affecter`, `GET /api/avoirs/{avoir_id}/pdf`
- **bc** : `GET /api/bc`
- **bl** : `GET /api/bl`, `GET /api/bl/commande/{commande_id}/restes`, `POST /api/bl/from-commande/{commande_id}`, `POST /api/bl/stock`, `GET /api/bl/stock/disponible`, `POST /api/bl/stock/preview/pdf`, `POST /api/bl/{bl_id}/annuler-stock`, `PUT /api/bl/{bl_id}/cancel`, `GET /api/bl/{bl_id}/detail`, `POST /api/bl/{bl_id}/email`, `PUT /api/bl/{bl_id}/lignes`, `PUT /api/bl/{bl_id}/lignes/{ligne_id}/prix`, `GET /api/bl/{bl_id}/pdf`, `GET /api/bl/{bl_id}/pdf-stock`, `POST /api/bl/{bl_id}/valider`
- **br** : `GET /api/br`
- **charges** : `GET /api/charges`, `POST /api/charges`, `GET /api/charges/categories`, `GET /api/charges/par-categorie`, `POST /api/charges/recurrentes/generer`, `GET /api/charges/recurrentes/liste`, `GET /api/charges/{cid}`, `GET /api/charges/{cid}/certificat-retenue`, `GET /api/charges/{cid}/justificatif`, `POST /api/charges/{cid}/payer`, `POST /api/charges/{cid}/soumettre`
- **clients** : `GET /api/clients`, `POST /api/clients`, `GET /api/clients/choix`, `GET /api/clients/next-code`, `GET /api/clients/{cid}`, `PUT /api/clients/{cid}`, `GET /api/clients/{cid}/files`, `POST /api/clients/{cid}/files`, `GET /api/clients/{cid}/files/{fid}/download`, `GET /api/clients/{cid}/situation`, `GET /api/clients/{cid}/statement`
- **cloture** : `GET /api/cloture`, `GET /api/cloture/{periode}`, `GET /api/cloture/{periode}/export.csv`
- **commandes-client** : `GET /api/commandes-client`, `POST /api/commandes-client`, `POST /api/commandes-client/preview/pdf`, `DELETE /api/commandes-client/{cmd_id}`, `GET /api/commandes-client/{cmd_id}`, `POST /api/commandes-client/{cmd_id}/create-ofs`, `PUT /api/commandes-client/{cmd_id}/lignes/{ligne_id}/prix`, `GET /api/commandes-client/{cmd_id}/pdf`, `POST /api/commandes-client/{cmd_id}/produits`, `GET /api/commandes-client/{cmd_id}/proforma/pdf`, `PUT /api/commandes-client/{cmd_id}/reference-client`, `POST /api/commandes-client/{cmd_id}/resync-amount`, `PUT /api/commandes-client/{cmd_id}/statut`
- **comptabilite** : `GET /api/comptabilite/balance`, `GET /api/comptabilite/balance.csv`, `GET /api/comptabilite/export.csv`, `GET /api/comptabilite/grand-livre`, `GET /api/comptabilite/journaux`, `GET /api/comptabilite/od`, `GET /api/comptabilite/parametres`, `GET /api/comptabilite/plan`
- **creances** : `GET /api/creances/client/{client_id}`, `POST /api/creances/promesse`, `POST /api/creances/relance`, `POST /api/creances/relance/email`, `GET /api/creances/relances/{client_id}`, `GET /api/creances/summary`
- **csp-report** : `POST /api/csp-report`
- **da** : `GET /api/da`
- **dashboard** : `GET /api/dashboard`, `GET /api/dashboard/finance`
- **devis** : `GET /api/devis`, `POST /api/devis`, `POST /api/devis/preview/pdf`, `DELETE /api/devis/{devis_id}`, `GET /api/devis/{devis_id}`, `PUT /api/devis/{devis_id}`, `POST /api/devis/{devis_id}/convert`, `POST /api/devis/{devis_id}/email`, `GET /api/devis/{devis_id}/pdf`, `GET /api/devis/{devis_id}/proforma/pdf`, `PUT /api/devis/{devis_id}/statut`
- **document-chain** : `GET /api/document-chain/achat/{kind}/{doc_id}`, `GET /api/document-chain/{kind}/{doc_id}`
- **documents** : `POST /api/documents/pdf-bulk`
- **echeanciers** : `GET /api/echeanciers`, `POST /api/echeanciers`, `GET /api/echeanciers/open-invoices`, `POST /api/echeanciers/preview`, `DELETE /api/echeanciers/{plan_id}`, `GET /api/echeanciers/{plan_id}`, `PUT /api/echeanciers/{plan_id}/lignes/{ligne_id}`, `POST /api/echeanciers/{plan_id}/lignes/{ligne_id}/encaisser`
- **efacture** : `GET /api/efacture`, `GET /api/efacture/avoirs/{avoir_id}/xml`, `GET /api/efacture/certificat`, `POST /api/efacture/export`, `PUT /api/efacture/statut`, `GET /api/efacture/ttn`, `POST /api/efacture/ttn/actualiser`, `POST /api/efacture/ttn/envoyer`, `GET /api/efacture/{facture_id}/xml`
- **effets** : `GET /api/effets/a-imprimer`, `POST /api/effets/calibrage`, `GET /api/effets/gabarits`, `GET /api/effets/historique`, `POST /api/effets/imprimer`
- **encaissements** : `GET /api/encaissements`, `POST /api/encaissements`, `POST /api/encaissements/batch`, `GET /api/encaissements/open-invoices`, `DELETE /api/encaissements/{enc_id}`, `GET /api/encaissements/{enc_id}`, `POST /api/encaissements/{enc_id}/affecter`, `PUT /api/encaissements/{enc_id}/rapprocher`, `PUT /api/encaissements/{enc_id}/statut`
- **facture** : `POST /api/facture/grouped`, `GET /api/facture/{of_id}`
- **factures** : `GET /api/factures`, `GET /api/factures/a-facturer`, `POST /api/factures/acompte`, `GET /api/factures/acomptes`, `GET /api/factures/bl-a-facturer`, `GET /api/factures/commande/{cmd_id}/a-facturer`, `GET /api/factures/eligible-ofs`, `POST /api/factures/estimate-bls`, `POST /api/factures/from-bls`, `POST /api/factures/from-commande/{cmd_id}`, `POST /api/factures/from-of/{of_id}`, `POST /api/factures/preview-bls/pdf`, `POST /api/factures/preview-of/{of_id}/pdf`, `GET /api/factures/stats`, `DELETE /api/factures/{facture_id}`, `GET /api/factures/{facture_id}`, `POST /api/factures/{facture_id}/email`, `GET /api/factures/{facture_id}/historique`, `PUT /api/factures/{facture_id}/lignes/{ligne_id}/prix`, `GET /api/factures/{facture_id}/pdf`, `PUT /api/factures/{facture_id}/statut`, `GET /api/factures/{facture_id}/versions`, `GET /api/factures/{facture_id}/versions/{version_id}/pdf`
- **fournisseurs** : `GET /api/fournisseurs`, `GET /api/fournisseurs/{fid}`, `GET /api/fournisseurs/{fid}/files`, `GET /api/fournisseurs/{fid}/files/{file_id}`, `GET /api/fournisseurs/{fid}/releve`, `GET /api/fournisseurs/{fid}/situation`
- **health** : `GET /api/health`
- **immobilisations** : `GET /api/immobilisations`, `GET /api/immobilisations/categories`, `GET /api/immobilisations/tableau`, `GET /api/immobilisations/{iid}`
- **import** : `GET /api/import/entites`, `POST /api/import/{entite}/analyser`, `POST /api/import/{entite}/importer`, `GET /api/import/{entite}/modele`, `POST /api/import/{entite}/rejets`
- **inventory** : `GET /api/inventory/procurement`
- **machines** : `GET /api/machines`, `GET /api/machines/heures-echues`, `GET /api/machines/{mid}`
- **materiaux** : `GET /api/materiaux`, `GET /api/materiaux/{mat_id}/prix-historique`
- **modeles-document** : `GET /api/modeles-document`, `GET /api/modeles-document/disposition-standard`, `GET /api/modeles-document/{mid}`
- **notifications** : `GET /api/notifications`, `POST /api/notifications/activity`, `GET /api/notifications/lues`, `POST /api/notifications/lues`
- **of** : `GET /api/of`, `GET /api/of/{of_id}`, `GET /api/of/{of_id}/documents`, `POST /api/of/{of_id}/documents`, `GET /api/of/{of_id}/documents/{doc_id}/download`, `GET /api/of/{of_id}/dossier`, `PUT /api/of/{of_id}/prix`
- **operateurs** : `GET /api/operateurs`, `GET /api/operateurs/{op_id}`
- **paie** : `GET /api/paie/attestations`, `POST /api/paie/attestations`, `GET /api/paie/attestations/{aid}/pdf`, `GET /api/paie/avances`, `POST /api/paie/avances`, `GET /api/paie/cnss`, `GET /api/paie/cnss/pdf`, `GET /api/paie/cnss/xlsx`, `GET /api/paie/configuration`, `GET /api/paie/employes`, `GET /api/paie/livre`, `GET /api/paie/presence`, `GET /api/paie/rattrapage-perte-emploi`, `GET /api/paie/recap`, `GET /api/paie/salaires`, `GET /api/paie/salaires/fiches.pdf`, `GET /api/paie/salaires/fiches.zip`, `POST /api/paie/salaires/payer`, `POST /api/paie/salaires/preparer`, `PUT /api/paie/salaires/{sid}`, `GET /api/paie/salaires/{sid}/fiche`, `GET /api/paie/virements`, `POST /api/paie/virements`, `GET /api/paie/virements/{oid}`, `POST /api/paie/virements/{oid}/annuler`, `POST /api/paie/virements/{oid}/envoyer`, `POST /api/paie/virements/{oid}/executer`, `GET /api/paie/virements/{oid}/fichier`, `GET /api/paie/virements/{oid}/lettre.pdf`
- **parametres-financiers** : `GET /api/parametres-financiers`, `POST /api/parametres-financiers`, `GET /api/parametres-financiers/banques`, `POST /api/parametres-financiers/banques`, `PUT /api/parametres-financiers/banques/{bid}`, `GET /api/parametres-financiers/paie`, `POST /api/parametres-financiers/valeur/{vid}/annuler`, `GET /api/parametres-financiers/valeurs`, `POST /api/parametres-financiers/{cle}/confirmer`, `GET /api/parametres-financiers/{cle}/historique`
- **pricing** : `GET /api/pricing/conditions`, `POST /api/pricing/conditions`, `DELETE /api/pricing/conditions/{cond_id}`, `GET /api/pricing/last-prices`, `POST /api/pricing/quote`
- **produits** : `GET /api/produits`, `GET /api/produits/{pid}`, `GET /api/produits/{pid}/bom`, `GET /api/produits/{pid}/prix-historique`
- **qualite** : `POST /api/qualite/nc`
- **rapports** : `GET /api/rapports/operateurs`, `GET /api/rapports/production-mensuelle`, `GET /api/rapports/stock-alertes`
- **remboursements** : `GET /api/remboursements`, `POST /api/remboursements`
- **retenues** : `GET /api/retenues`, `POST /api/retenues`, `PUT /api/retenues/{rid}`, `POST /api/retenues/{rid}/annuler`
- **settings** : `GET /api/settings/flat`, `GET /api/settings/session`
- **shifts** : `POST /api/shifts/end`, `GET /api/shifts/history`, `POST /api/shifts/ping`, `POST /api/shifts/start`, `GET /api/shifts/today`
- **tresorerie** : `GET /api/tresorerie/arretes`, `POST /api/tresorerie/arretes`, `GET /api/tresorerie/banques`, `GET /api/tresorerie/batches`, `POST /api/tresorerie/batches`, `DELETE /api/tresorerie/batches/{batch_id}`, `PUT /api/tresorerie/batches/{batch_id}`, `PUT /api/tresorerie/batches/{batch_id}/submit`, `GET /api/tresorerie/cheques`, `POST /api/tresorerie/cheques`, `DELETE /api/tresorerie/cheques/{cheque_id}`, `PUT /api/tresorerie/cheques/{cheque_id}`, `GET /api/tresorerie/comptes`, `GET /api/tresorerie/comptes/{cid}/rapprochement`, `GET /api/tresorerie/comptes/{cid}/releve`, `POST /api/tresorerie/comptes/{cid}/releve-import`, `GET /api/tresorerie/comptes/{cid}/releve.csv`, `GET /api/tresorerie/dashboard`, `GET /api/tresorerie/echeancier`, `GET /api/tresorerie/especes`, `POST /api/tresorerie/especes`, `DELETE /api/tresorerie/especes/{espece_id}`, `GET /api/tresorerie/lettres-change`, `POST /api/tresorerie/lettres-change`, `DELETE /api/tresorerie/lettres-change/{lettre_id}`, `PUT /api/tresorerie/lettres-change/{lettre_id}`, `PUT /api/tresorerie/mouvements/{mid}/compte`, `PUT /api/tresorerie/mouvements/{mid}/rapprocher`, `GET /api/tresorerie/notifications`, `PUT /api/tresorerie/notifications/{notif_id}/read`, `GET /api/tresorerie/periode`, `POST /api/tresorerie/rapprochement/match`, `POST /api/tresorerie/releve-lignes/{lid}/encaisser`, `GET /api/tresorerie/releve-lignes/{lid}/pistes`, `POST /api/tresorerie/sync`, `GET /api/tresorerie/virements`, `POST /api/tresorerie/virements`
- **tva** : `GET /api/tva/calendrier`, `GET /api/tva/declaration`, `GET /api/tva/declaration/{periode}/export.csv`, `GET /api/tva/declaration/{periode}/tej`, `GET /api/tva/declaration/{periode}/tej.xml`, `GET /api/tva/declarations`

### Opérateur (`OPERATOR`)

- **auth** : `PUT /api/auth/langue`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/mfa/backup-codes`, `POST /api/auth/mfa/confirm`, `POST /api/auth/mfa/disable`, `POST /api/auth/mfa/enroll`, `POST /api/auth/mfa/setup/finish`, `POST /api/auth/mfa/setup/start`, `GET /api/auth/mfa/status`, `POST /api/auth/password/change`, `POST /api/auth/password/setup`, `GET /api/auth/roles`, `GET /api/auth/sso/callback`, `GET /api/auth/sso/config`, `GET /api/auth/sso/login`
- **csp-report** : `POST /api/csp-report`
- **dashboard** : `GET /api/dashboard/operator/{opId}/alerts`, `GET /api/dashboard/operator/{opId}/material-status`, `POST /api/dashboard/operator/{opId}/message`, `GET /api/dashboard/operator/{opId}/messages`, `GET /api/dashboard/operator/{opId}/tasks-timeline`, `GET /api/dashboard/operator/{operateur_id}`
- **health** : `GET /api/health`
- **of** : `GET /api/of`, `GET /api/of/{of_id}`, `PUT /api/of/{of_id}/operations/{op_id}`, `GET /api/of/{of_id}/plans`, `GET /api/of/{of_id}/plans/{doc_id}/download`
- **qualite** : `POST /api/qualite/nc`
- **settings** : `GET /api/settings/session`
- **shifts** : `POST /api/shifts/end`, `GET /api/shifts/history`, `POST /api/shifts/ping`, `POST /api/shifts/start`, `GET /api/shifts/today`

## Table complète

| Endpoint | A | M | S | C | W | Q | F | O |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `GET /api/abandons` | ● | ● | · | · | · | · | ● | · |
| `POST /api/abandons/{aid}/annuler` | ● | ● | · | · | · | · | · | · |
| `GET /api/achats/avoirs` | ● | ● | · | · | · | · | ● | · |
| `POST /api/achats/avoirs` | ● | ● | · | · | · | · | ● | · |
| `GET /api/achats/avoirs/{aid}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/achats/avoirs/{aid}/affecter` | ● | ● | · | · | · | · | ● | · |
| `POST /api/achats/avoirs/{aid}/annuler` | ● | ● | · | · | · | · | · | · |
| `GET /api/achats/balance-fournisseurs` | ● | ● | · | · | · | · | ● | · |
| `GET /api/achats/bc` | ● | ● | ● | ● | ● | · | ● | · |
| `POST /api/achats/bc` | ● | ● | · | · | ● | · | · | · |
| `POST /api/achats/bc/preview/pdf` | ● | ● | · | · | ● | · | · | · |
| `GET /api/achats/bc/{bc_id}` | ● | ● | · | · | ● | · | ● | · |
| `PUT /api/achats/bc/{bc_id}` | ● | ● | · | · | ● | · | · | · |
| `PUT /api/achats/bc/{bc_id}/cancel` | ● | ● | · | · | ● | · | · | · |
| `POST /api/achats/bc/{bc_id}/email` | ● | ● | · | · | ● | · | ● | · |
| `PUT /api/achats/bc/{bc_id}/livraison` | ● | ● | · | · | ● | · | · | · |
| `GET /api/achats/bc/{bc_id}/pdf` | ● | ● | · | · | ● | · | ● | · |
| `PUT /api/achats/bc/{bc_id}/statut` | ● | ● | · | · | ● | · | · | · |
| `GET /api/achats/br` | ● | ● | ● | ● | ● | · | ● | · |
| `POST /api/achats/br` | ● | ● | · | · | ● | · | · | · |
| `GET /api/achats/br-a-facturer` | ● | ● | · | · | · | · | ● | · |
| `GET /api/achats/br/{br_id}` | ● | ● | · | · | ● | · | ● | · |
| `PUT /api/achats/br/{br_id}/cancel` | ● | ● | · | · | ● | · | · | · |
| `PUT /api/achats/br/{br_id}/confirmer` | ● | ● | · | · | ● | · | · | · |
| `DELETE /api/achats/br/{br_id}/litige` | ● | ● | · | · | ● | · | ● | · |
| `POST /api/achats/br/{br_id}/litige` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/achats/br/{br_id}/pdf` | ● | ● | · | · | ● | · | ● | · |
| `PUT /api/achats/br/{br_id}/quantite` | ● | ● | · | · | ● | · | · | · |
| `GET /api/achats/da` | ● | ● | ● | ● | ● | · | ● | · |
| `POST /api/achats/da` | ● | ● | ● | ● | ● | · | · | · |
| `POST /api/achats/da/bulk-approve` | ● | ● | ● | · | · | · | · | · |
| `PUT /api/achats/da/{da_id}` | ● | ● | · | ● | ● | · | · | · |
| `GET /api/achats/da/{da_id}/ba` | ● | ● | ● | ● | ● | · | ● | · |
| `PUT /api/achats/da/{da_id}/cancel` | ● | ● | · | ● | ● | · | · | · |
| `GET /api/achats/demandes-prix` | ● | ● | · | · | ● | · | · | · |
| `POST /api/achats/demandes-prix` | ● | ● | · | · | ● | · | · | · |
| `GET /api/achats/demandes-prix/{did}` | ● | ● | · | · | ● | · | · | · |
| `POST /api/achats/demandes-prix/{did}/annuler` | ● | ● | · | · | ● | · | · | · |
| `POST /api/achats/demandes-prix/{did}/commander` | ● | ● | · | · | ● | · | · | · |
| `PUT /api/achats/demandes-prix/{did}/offres` | ● | ● | · | · | ● | · | · | · |
| `GET /api/achats/demandes-prix/{did}/pdf` | ● | ● | · | · | ● | · | · | · |
| `GET /api/achats/echeancier` | ● | ● | · | · | · | · | ● | · |
| `GET /api/achats/effets` | ● | ● | · | · | · | · | ● | · |
| `GET /api/achats/fa` | ● | ● | · | · | ● | · | ● | · |
| `POST /api/achats/fa` | ● | ● | · | · | · | · | ● | · |
| `POST /api/achats/fa/from-brs` | ● | ● | · | · | · | · | ● | · |
| `GET /api/achats/fa/{fa_id}` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/achats/fa/{fa_id}/files` | ● | ● | · | · | ● | · | ● | · |
| `POST /api/achats/fa/{fa_id}/files` | ● | ● | · | · | ● | · | ● | · |
| `DELETE /api/achats/fa/{fa_id}/files/{file_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/achats/fa/{fa_id}/files/{file_id}` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/achats/fa/{fa_id}/historique` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/achats/fa/{fa_id}/payer` | ● | ● | · | · | · | · | ● | · |
| `GET /api/achats/fa/{fa_id}/pdf` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/achats/fa/{fa_id}/rapprochement` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/achats/paiements` | ● | ● | · | · | · | · | ● | · |
| `POST /api/achats/paiements` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/achats/paiements/lignes/{lid}/effet` | ● | ● | · | · | · | · | ● | · |
| `GET /api/achats/paiements/{pid}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/achats/paiements/{pid}/affecter` | ● | ● | · | · | · | · | ● | · |
| `POST /api/achats/paiements/{pid}/annuler` | ● | ● | · | · | · | · | · | · |
| `GET /api/achats/retenues` | ● | ● | · | · | · | · | ● | · |
| `GET /api/achats/retenues/{lid}/certificat` | ● | ● | · | · | · | · | ● | · |
| `GET /api/admin/backups/download` | ● | · | · | · | · | · | · | · |
| `POST /api/admin/backups/run` | ● | · | · | · | · | · | · | · |
| `GET /api/admin/backups/status` | ● | · | · | · | · | · | · | · |
| `GET /api/admin/data-health` | ● | · | · | · | · | · | · | · |
| `GET /api/admin/jobs` | ● | · | · | · | · | · | · | · |
| `POST /api/admin/jobs/{job_id}/cancel` | ● | · | · | · | · | · | · | · |
| `POST /api/admin/jobs/{job_id}/retry` | ● | · | · | · | · | · | · | · |
| `GET /api/analytics/achats` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/alerts` | ● | ● | · | · | · | ● | ● | · |
| `GET /api/analytics/business` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/cashflow` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/fournisseurs` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/fournisseurs/{fournisseur}/bcs` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/inventory` | ● | ● | · | · | · | ● | ● | · |
| `GET /api/analytics/materiaux` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/materiaux/{mat_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/mom` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/oee` | ● | ● | · | · | · | ● | ● | · |
| `GET /api/analytics/operateurs` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/price-history` | ● | ● | · | · | · | ● | ● | · |
| `GET /api/analytics/production` | ● | ● | · | · | · | ● | ● | · |
| `GET /api/analytics/qualite` | ● | ● | · | · | · | ● | ● | · |
| `GET /api/analytics/studio/capacity` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/studio/operations` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/studio/profit` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/studio/scrap` | ● | ● | · | · | · | · | ● | · |
| `GET /api/analytics/traceabilite/{entity_type}/{entity_id}` | ● | ● | · | · | · | ● | ● | · |
| `GET /api/approvals` | ● | ● | ● | · | · | · | ● | · |
| `GET /api/approvals/pending-count` | ● | ● | ● | · | · | · | ● | · |
| `POST /api/approvals/{req_id}/approve` | ● | ● | ● | · | · | · | ● | · |
| `POST /api/approvals/{req_id}/reject` | ● | ● | ● | · | · | · | ● | · |
| `GET /api/atp/check` | ● | ● | · | ● | ● | · | · | · |
| `GET /api/atp/overview` | ● | ● | · | ● | ● | · | · | · |
| `GET /api/auth/activity-logs` | ● | · | · | · | · | · | · | · |
| `GET /api/auth/activity-logs/stats` | ● | · | · | · | · | · | · | · |
| `GET /api/auth/check-pin-hashes` | ● | · | · | · | · | · | · | · |
| `PUT /api/auth/langue` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/auth/login` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/auth/logout` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/auth/me` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/auth/mfa/backup-codes` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/auth/mfa/confirm` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/auth/mfa/disable` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/auth/mfa/enroll` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/auth/mfa/setup/finish` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/auth/mfa/setup/start` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/auth/mfa/status` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/auth/password/change` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/auth/password/setup` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/auth/roles` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/auth/sso/callback` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/auth/sso/config` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/auth/sso/login` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/auth/users` | ● | · | · | · | · | · | · | · |
| `POST /api/auth/users` | ● | · | · | · | · | · | · | · |
| `DELETE /api/auth/users/{uid}` | ● | · | · | · | · | · | · | · |
| `PUT /api/auth/users/{uid}` | ● | · | · | · | · | · | · | · |
| `POST /api/auth/users/{uid}/mfa/disable` | ● | · | · | · | · | · | · | · |
| `GET /api/auth/weak-pins` | ● | · | · | · | · | · | · | · |
| `GET /api/authz/approval-limits` | ● | ● | · | · | · | · | · | · |
| `PUT /api/authz/approval-limits` | ● | · | · | · | · | · | · | · |
| `GET /api/avoirs` | ● | ● | · | · | · | · | ● | · |
| `POST /api/avoirs` | ● | ● | · | · | · | · | ● | · |
| `GET /api/avoirs/preparation/{facture_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/avoirs/{avoir_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/avoirs/{avoir_id}/affecter` | ● | ● | · | · | · | · | ● | · |
| `POST /api/avoirs/{avoir_id}/annuler` | ● | ● | · | · | · | · | · | · |
| `GET /api/avoirs/{avoir_id}/pdf` | ● | ● | · | · | · | · | ● | · |
| `GET /api/bc` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/bl` | ● | ● | ● | ● | ● | ● | ● | · |
| `POST /api/bl` | ● | ● | ● | ● | · | · | · | · |
| `GET /api/bl/commande/{commande_id}/restes` | ● | ● | ● | ● | ● | ● | ● | · |
| `POST /api/bl/from-commande/{commande_id}` | ● | ● | ● | ● | ● | · | ● | · |
| `POST /api/bl/stock` | ● | ● | ● | ● | ● | · | ● | · |
| `GET /api/bl/stock/disponible` | ● | ● | ● | ● | ● | · | ● | · |
| `POST /api/bl/stock/preview/pdf` | ● | ● | ● | ● | ● | · | ● | · |
| `PUT /api/bl/{bl_id}` | ● | ● | ● | ● | · | · | · | · |
| `POST /api/bl/{bl_id}/annuler-stock` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/bl/{bl_id}/cancel` | ● | ● | ● | ● | ● | · | ● | · |
| `GET /api/bl/{bl_id}/detail` | ● | ● | ● | ● | ● | ● | ● | · |
| `POST /api/bl/{bl_id}/email` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/bl/{bl_id}/lignes` | ● | ● | ● | ● | ● | · | ● | · |
| `PUT /api/bl/{bl_id}/lignes/{ligne_id}/prix` | ● | ● | · | · | · | · | ● | · |
| `POST /api/bl/{bl_id}/livrer` | ● | ● | ● | ● | · | · | · | · |
| `PUT /api/bl/{bl_id}/livrer` | ● | ● | ● | ● | · | · | · | · |
| `GET /api/bl/{bl_id}/pdf` | ● | ● | ● | ● | ● | ● | ● | · |
| `GET /api/bl/{bl_id}/pdf-stock` | ● | ● | ● | ● | ● | ● | ● | · |
| `POST /api/bl/{bl_id}/valider` | ● | ● | ● | ● | ● | · | ● | · |
| `GET /api/br` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/charges` | ● | ● | ● | ● | ● | · | ● | · |
| `POST /api/charges` | ● | ● | ● | ● | ● | · | ● | · |
| `GET /api/charges/categories` | ● | ● | ● | ● | ● | · | ● | · |
| `POST /api/charges/categories` | ● | ● | · | · | · | · | · | · |
| `GET /api/charges/par-categorie` | ● | ● | ● | ● | ● | · | ● | · |
| `POST /api/charges/recurrentes` | ● | ● | · | · | · | · | · | · |
| `POST /api/charges/recurrentes/generer` | ● | ● | · | · | · | · | ● | · |
| `GET /api/charges/recurrentes/liste` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/charges/recurrentes/{rid}` | ● | ● | · | · | · | · | · | · |
| `PUT /api/charges/recurrentes/{rid}` | ● | ● | · | · | · | · | · | · |
| `GET /api/charges/{cid}` | ● | ● | ● | ● | ● | · | ● | · |
| `POST /api/charges/{cid}/annuler` | ● | ● | · | · | · | · | · | · |
| `GET /api/charges/{cid}/certificat-retenue` | ● | ● | · | · | · | · | ● | · |
| `POST /api/charges/{cid}/decision` | ● | ● | · | · | · | · | · | · |
| `GET /api/charges/{cid}/justificatif` | ● | ● | ● | ● | ● | · | ● | · |
| `POST /api/charges/{cid}/payer` | ● | ● | · | · | · | · | ● | · |
| `POST /api/charges/{cid}/soumettre` | ● | ● | ● | ● | ● | · | ● | · |
| `GET /api/clients` | ● | ● | · | · | · | · | ● | · |
| `POST /api/clients` | ● | ● | · | · | · | · | ● | · |
| `GET /api/clients/choix` | ● | ● | ● | ● | · | · | ● | · |
| `GET /api/clients/next-code` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/clients/{cid}` | ● | ● | · | · | · | · | · | · |
| `GET /api/clients/{cid}` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/clients/{cid}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/clients/{cid}/files` | ● | ● | · | · | · | · | ● | · |
| `POST /api/clients/{cid}/files` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/clients/{cid}/files/{fid}` | ● | ● | · | · | · | · | · | · |
| `GET /api/clients/{cid}/files/{fid}/download` | ● | ● | · | · | · | · | ● | · |
| `GET /api/clients/{cid}/situation` | ● | ● | ● | ● | ● | · | ● | · |
| `GET /api/clients/{cid}/statement` | ● | ● | · | · | · | · | ● | · |
| `GET /api/cloture` | ● | ● | · | · | · | · | ● | · |
| `GET /api/cloture/{periode}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/cloture/{periode}` | ● | ● | · | · | · | · | · | · |
| `GET /api/cloture/{periode}/export.csv` | ● | ● | · | · | · | · | ● | · |
| `POST /api/cloture/{periode}/rouvrir` | ● | · | · | · | · | · | · | · |
| `GET /api/commandes-client` | ● | ● | · | · | · | · | ● | · |
| `POST /api/commandes-client` | ● | ● | · | · | · | · | ● | · |
| `POST /api/commandes-client/preview/pdf` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/commandes-client/{cmd_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/commandes-client/{cmd_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/commandes-client/{cmd_id}/create-ofs` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/commandes-client/{cmd_id}/lignes/{ligne_id}/prix` | ● | ● | · | · | · | · | ● | · |
| `GET /api/commandes-client/{cmd_id}/pdf` | ● | ● | · | · | · | · | ● | · |
| `POST /api/commandes-client/{cmd_id}/produits` | ● | ● | · | · | · | · | ● | · |
| `GET /api/commandes-client/{cmd_id}/proforma/pdf` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/commandes-client/{cmd_id}/reference-client` | ● | ● | · | · | · | · | ● | · |
| `POST /api/commandes-client/{cmd_id}/resync-amount` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/commandes-client/{cmd_id}/statut` | ● | ● | · | · | · | · | ● | · |
| `GET /api/comptabilite/balance` | ● | ● | · | · | · | · | ● | · |
| `GET /api/comptabilite/balance.csv` | ● | ● | · | · | · | · | ● | · |
| `GET /api/comptabilite/export.csv` | ● | ● | · | · | · | · | ● | · |
| `GET /api/comptabilite/grand-livre` | ● | ● | · | · | · | · | ● | · |
| `GET /api/comptabilite/journaux` | ● | ● | · | · | · | · | ● | · |
| `GET /api/comptabilite/od` | ● | ● | · | · | · | · | ● | · |
| `POST /api/comptabilite/od` | ● | ● | · | · | · | · | · | · |
| `POST /api/comptabilite/od/{eid}/annuler` | ● | ● | · | · | · | · | · | · |
| `GET /api/comptabilite/parametres` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/comptabilite/parametres` | ● | ● | · | · | · | · | · | · |
| `GET /api/comptabilite/plan` | ● | ● | · | · | · | · | ● | · |
| `POST /api/comptabilite/plan` | ● | ● | · | · | · | · | · | · |
| `PUT /api/comptabilite/plan/{numero}` | ● | ● | · | · | · | · | · | · |
| `GET /api/creances/client/{client_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/creances/promesse` | ● | ● | · | · | · | · | ● | · |
| `POST /api/creances/relance` | ● | ● | · | · | · | · | ● | · |
| `POST /api/creances/relance/email` | ● | ● | · | · | · | · | ● | · |
| `GET /api/creances/relances/{client_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/creances/summary` | ● | ● | · | · | · | · | ● | · |
| `POST /api/csp-report` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/da` | ● | ● | · | ● | ● | · | ● | · |
| `GET /api/dashboard` | ● | ● | ● | ● | ● | ● | ● | · |
| `GET /api/dashboard/finance` | ● | ● | · | · | · | · | ● | · |
| `GET /api/dashboard/operator/{opId}/alerts` | ● | ● | ● | ● | · | · | · | ● |
| `GET /api/dashboard/operator/{opId}/material-status` | ● | ● | ● | ● | · | · | · | ● |
| `POST /api/dashboard/operator/{opId}/message` | ● | ● | ● | ● | · | · | · | ● |
| `GET /api/dashboard/operator/{opId}/messages` | ● | ● | ● | ● | · | · | · | ● |
| `GET /api/dashboard/operator/{opId}/tasks-timeline` | ● | ● | ● | ● | · | · | · | ● |
| `GET /api/dashboard/operator/{operateur_id}` | ● | ● | ● | ● | · | · | · | ● |
| `GET /api/devis` | ● | ● | · | · | · | · | ● | · |
| `POST /api/devis` | ● | ● | · | · | · | · | ● | · |
| `POST /api/devis/preview/pdf` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/devis/{devis_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/devis/{devis_id}` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/devis/{devis_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/devis/{devis_id}/convert` | ● | ● | · | · | · | · | ● | · |
| `POST /api/devis/{devis_id}/email` | ● | ● | · | · | · | · | ● | · |
| `GET /api/devis/{devis_id}/pdf` | ● | ● | · | · | · | · | ● | · |
| `GET /api/devis/{devis_id}/proforma/pdf` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/devis/{devis_id}/statut` | ● | ● | · | · | · | · | ● | · |
| `GET /api/document-chain/achat/{kind}/{doc_id}` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/document-chain/{kind}/{doc_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/documents/pdf-bulk` | ● | ● | ● | ● | ● | ● | ● | · |
| `GET /api/echeanciers` | ● | ● | · | · | · | · | ● | · |
| `POST /api/echeanciers` | ● | ● | · | · | · | · | ● | · |
| `GET /api/echeanciers/open-invoices` | ● | ● | · | · | · | · | ● | · |
| `POST /api/echeanciers/preview` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/echeanciers/{plan_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/echeanciers/{plan_id}` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/echeanciers/{plan_id}/lignes/{ligne_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/echeanciers/{plan_id}/lignes/{ligne_id}/encaisser` | ● | ● | · | · | · | · | ● | · |
| `GET /api/efacture` | ● | ● | · | · | · | · | ● | · |
| `GET /api/efacture/avoirs/{avoir_id}/xml` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/efacture/certificat` | ● | · | · | · | · | · | · | · |
| `GET /api/efacture/certificat` | ● | ● | · | · | · | · | ● | · |
| `POST /api/efacture/certificat` | ● | · | · | · | · | · | · | · |
| `POST /api/efacture/export` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/efacture/statut` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/efacture/ttn` | ● | · | · | · | · | · | · | · |
| `GET /api/efacture/ttn` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/efacture/ttn` | ● | · | · | · | · | · | · | · |
| `POST /api/efacture/ttn/actualiser` | ● | ● | · | · | · | · | ● | · |
| `POST /api/efacture/ttn/envoyer` | ● | ● | · | · | · | · | ● | · |
| `POST /api/efacture/ttn/tester` | ● | · | · | · | · | · | · | · |
| `GET /api/efacture/{facture_id}/xml` | ● | ● | · | · | · | · | ● | · |
| `GET /api/effets/a-imprimer` | ● | ● | · | · | · | · | ● | · |
| `POST /api/effets/calibrage` | ● | ● | · | · | · | · | ● | · |
| `GET /api/effets/gabarits` | ● | ● | · | · | · | · | ● | · |
| `POST /api/effets/gabarits` | ● | · | · | · | · | · | · | · |
| `DELETE /api/effets/gabarits/{gid}` | ● | · | · | · | · | · | · | · |
| `PUT /api/effets/gabarits/{gid}` | ● | · | · | · | · | · | · | · |
| `GET /api/effets/historique` | ● | ● | · | · | · | · | ● | · |
| `POST /api/effets/imprimer` | ● | ● | · | · | · | · | ● | · |
| `GET /api/encaissements` | ● | ● | · | · | · | · | ● | · |
| `POST /api/encaissements` | ● | ● | · | · | · | · | ● | · |
| `POST /api/encaissements/batch` | ● | ● | · | · | · | · | ● | · |
| `GET /api/encaissements/open-invoices` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/encaissements/{enc_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/encaissements/{enc_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/encaissements/{enc_id}/affecter` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/encaissements/{enc_id}/rapprocher` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/encaissements/{enc_id}/statut` | ● | ● | · | · | · | · | ● | · |
| `POST /api/facture/grouped` | ● | ● | · | · | · | · | ● | · |
| `GET /api/facture/{of_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures/a-facturer` | ● | ● | · | · | · | · | ● | · |
| `POST /api/factures/acompte` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures/acomptes` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures/bl-a-facturer` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures/commande/{cmd_id}/a-facturer` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures/eligible-ofs` | ● | ● | · | · | · | · | ● | · |
| `POST /api/factures/estimate-bls` | ● | ● | · | · | · | · | ● | · |
| `POST /api/factures/from-bls` | ● | ● | · | · | · | · | ● | · |
| `POST /api/factures/from-commande/{cmd_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/factures/from-of/{of_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/factures/ouverture` | ● | ● | · | · | · | · | · | · |
| `POST /api/factures/preview-bls/pdf` | ● | ● | · | · | · | · | ● | · |
| `POST /api/factures/preview-of/{of_id}/pdf` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures/stats` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/factures/{facture_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures/{facture_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/factures/{facture_id}/abandon` | ● | ● | · | · | · | · | · | · |
| `POST /api/factures/{facture_id}/email` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures/{facture_id}/historique` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/factures/{facture_id}/lignes/{ligne_id}/prix` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures/{facture_id}/pdf` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/factures/{facture_id}/statut` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures/{facture_id}/versions` | ● | ● | · | · | · | · | ● | · |
| `GET /api/factures/{facture_id}/versions/{version_id}/pdf` | ● | ● | · | · | · | · | ● | · |
| `GET /api/fournisseurs` | ● | ● | · | · | ● | · | ● | · |
| `POST /api/fournisseurs` | ● | ● | · | · | ● | · | · | · |
| `DELETE /api/fournisseurs/{fid}` | ● | ● | · | · | ● | · | · | · |
| `GET /api/fournisseurs/{fid}` | ● | ● | · | · | ● | · | ● | · |
| `PUT /api/fournisseurs/{fid}` | ● | ● | · | · | ● | · | · | · |
| `GET /api/fournisseurs/{fid}/files` | ● | ● | · | · | ● | · | ● | · |
| `POST /api/fournisseurs/{fid}/files` | ● | ● | · | · | ● | · | · | · |
| `DELETE /api/fournisseurs/{fid}/files/{file_id}` | ● | ● | · | · | ● | · | · | · |
| `GET /api/fournisseurs/{fid}/files/{file_id}` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/fournisseurs/{fid}/releve` | ● | ● | · | · | · | · | ● | · |
| `GET /api/fournisseurs/{fid}/situation` | ● | ● | · | · | · | · | ● | · |
| `GET /api/health` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/immobilisations` | ● | ● | · | · | · | · | ● | · |
| `POST /api/immobilisations` | ● | ● | · | · | · | · | · | · |
| `GET /api/immobilisations/categories` | ● | ● | · | · | · | · | ● | · |
| `GET /api/immobilisations/tableau` | ● | ● | · | · | · | · | ● | · |
| `GET /api/immobilisations/{iid}` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/immobilisations/{iid}` | ● | ● | · | · | · | · | · | · |
| `POST /api/immobilisations/{iid}/sortie` | ● | ● | · | · | · | · | · | · |
| `GET /api/import/entites` | ● | ● | · | · | ● | · | ● | · |
| `POST /api/import/{entite}/analyser` | ● | ● | · | · | ● | · | ● | · |
| `POST /api/import/{entite}/importer` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/import/{entite}/modele` | ● | ● | · | · | ● | · | ● | · |
| `POST /api/import/{entite}/rejets` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/inventory/dashboard` | ● | ● | ● | ● | ● | · | · | · |
| `GET /api/inventory/lots` | ● | ● | · | ● | ● | · | · | · |
| `GET /api/inventory/low-stock-count` | ● | ● | ● | ● | ● | · | · | · |
| `GET /api/inventory/procurement` | ● | ● | · | ● | ● | · | ● | · |
| `POST /api/inventory/purchase-orders` | ● | ● | · | · | · | · | · | · |
| `POST /api/inventory/receipts/{br_id}/post` | ● | ● | · | · | · | · | · | · |
| `GET /api/inventory/reorder-suggestions` | ● | ● | · | ● | ● | · | · | · |
| `POST /api/inventory/requisitions` | ● | ● | · | ● | ● | · | · | · |
| `GET /api/machines` | ● | ● | ● | ● | ● | · | ● | · |
| `POST /api/machines` | ● | ● | · | ● | · | · | · | · |
| `GET /api/machines/heures-echues` | ● | ● | ● | ● | ● | · | ● | · |
| `GET /api/machines/stats/overview` | ● | ● | · | ● | · | · | · | · |
| `DELETE /api/machines/{mid}` | ● | ● | · | · | · | · | · | · |
| `GET /api/machines/{mid}` | ● | ● | ● | ● | ● | · | ● | · |
| `PUT /api/machines/{mid}` | ● | ● | · | ● | · | · | · | · |
| `PUT /api/machines/{mid}/heures` | ● | ● | · | ● | · | · | · | · |
| `GET /api/machines/{mid}/operations` | ● | ● | · | ● | · | · | · | · |
| `POST /api/machines/{mid}/transferer` | ● | ● | · | ● | · | · | · | · |
| `GET /api/maintenance` | ● | ● | ● | ● | · | · | · | · |
| `POST /api/maintenance` | ● | ● | · | ● | · | · | · | · |
| `GET /api/maintenance/stats/overview` | ● | ● | · | ● | · | · | · | · |
| `DELETE /api/maintenance/{oid}` | ● | ● | · | ● | · | · | · | · |
| `GET /api/maintenance/{oid}` | ● | ● | ● | ● | · | · | · | · |
| `PUT /api/maintenance/{oid}` | ● | ● | · | ● | · | · | · | · |
| `PUT /api/maintenance/{oid}/cancel` | ● | ● | · | ● | · | · | · | · |
| `GET /api/materiaux` | ● | ● | ● | ● | ● | ● | ● | · |
| `POST /api/materiaux` | ● | ● | · | · | ● | · | · | · |
| `POST /api/materiaux/mouvement` | ● | ● | · | · | ● | · | · | · |
| `GET /api/materiaux/mouvements` | ● | ● | ● | ● | ● | · | · | · |
| `DELETE /api/materiaux/{mat_id}` | ● | ● | · | · | · | · | · | · |
| `PUT /api/materiaux/{mat_id}` | ● | ● | · | · | ● | · | · | · |
| `PUT /api/materiaux/{mat_id}/prix` | ● | ● | · | · | ● | · | · | · |
| `GET /api/materiaux/{mat_id}/prix-historique` | ● | ● | · | · | ● | · | ● | · |
| `GET /api/modeles-document` | ● | ● | · | · | · | · | ● | · |
| `POST /api/modeles-document` | ● | · | · | · | · | · | · | · |
| `POST /api/modeles-document/apercu` | ● | · | · | · | · | · | · | · |
| `GET /api/modeles-document/disposition-standard` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/modeles-document/{mid}` | ● | · | · | · | · | · | · | · |
| `GET /api/modeles-document/{mid}` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/modeles-document/{mid}` | ● | · | · | · | · | · | · | · |
| `POST /api/mrp/create-da` | ● | ● | · | ● | ● | · | · | · |
| `POST /api/mrp/create-da-bulk` | ● | ● | · | ● | ● | · | · | · |
| `GET /api/mrp/run` | ● | ● | · | ● | ● | · | · | · |
| `GET /api/notifications` | ● | ● | ● | ● | ● | ● | ● | · |
| `GET /api/notifications/activity` | ● | ● | · | · | · | · | · | · |
| `POST /api/notifications/activity` | ● | ● | ● | ● | ● | ● | ● | · |
| `GET /api/notifications/activity/entity/{entity_type}/{entity_id}` | ● | ● | · | · | · | · | · | · |
| `GET /api/notifications/activity/stats` | ● | ● | · | · | · | · | · | · |
| `GET /api/notifications/lues` | ● | ● | ● | ● | ● | ● | ● | · |
| `POST /api/notifications/lues` | ● | ● | ● | ● | ● | ● | ● | · |
| `GET /api/of` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/of` | ● | ● | ● | ● | · | · | · | · |
| `GET /api/of/chefs` | ● | ● | ● | ● | · | ● | · | · |
| `GET /api/of/late-count` | ● | ● | ● | ● | · | ● | · | · |
| `GET /api/of/matieres-pretes` | ● | ● | ● | ● | · | ● | · | · |
| `GET /api/of/operateurs-occupes` | ● | ● | ● | ● | · | · | · | · |
| `DELETE /api/of/{of_id}` | ● | ● | ● | ● | · | · | · | · |
| `GET /api/of/{of_id}` | ● | ● | ● | ● | · | ● | ● | ● |
| `PUT /api/of/{of_id}` | ● | ● | ● | ● | · | · | · | · |
| `GET /api/of/{of_id}/bom` | ● | ● | ● | ● | · | ● | · | · |
| `POST /api/of/{of_id}/bom` | ● | ● | ● | ● | · | · | · | · |
| `PUT /api/of/{of_id}/bom` | ● | ● | ● | ● | · | · | · | · |
| `DELETE /api/of/{of_id}/bom/{mat_id}` | ● | ● | ● | ● | · | · | · | · |
| `PUT /api/of/{of_id}/cancel` | ● | ● | ● | ● | · | · | · | · |
| `GET /api/of/{of_id}/documents` | ● | ● | · | ● | · | ● | ● | · |
| `POST /api/of/{of_id}/documents` | ● | ● | · | ● | · | · | ● | · |
| `DELETE /api/of/{of_id}/documents/{doc_id}` | ● | ● | · | · | · | · | · | · |
| `PUT /api/of/{of_id}/documents/{doc_id}` | ● | ● | · | ● | · | · | · | · |
| `GET /api/of/{of_id}/documents/{doc_id}/download` | ● | ● | · | ● | · | ● | ● | · |
| `GET /api/of/{of_id}/dossier` | ● | ● | · | ● | ● | ● | ● | · |
| `POST /api/of/{of_id}/duplicate` | ● | ● | ● | ● | · | · | · | · |
| `GET /api/of/{of_id}/fiche` | ● | ● | ● | ● | · | ● | · | · |
| `PUT /api/of/{of_id}/full` | ● | ● | ● | ● | · | · | · | · |
| `GET /api/of/{of_id}/operations` | ● | ● | ● | ● | · | ● | · | · |
| `POST /api/of/{of_id}/operations` | ● | ● | ● | ● | · | · | · | · |
| `DELETE /api/of/{of_id}/operations/{op_id}` | ● | ● | ● | ● | · | · | · | · |
| `PUT /api/of/{of_id}/operations/{op_id}` | ● | ● | ● | ● | · | · | · | ● |
| `PUT /api/of/{of_id}/operations/{op_id}/operateurs` | ● | ● | ● | ● | · | · | · | · |
| `GET /api/of/{of_id}/plans` | ● | ● | ● | ● | · | · | · | ● |
| `GET /api/of/{of_id}/plans/{doc_id}/download` | ● | ● | ● | ● | · | · | · | ● |
| `PUT /api/of/{of_id}/prix` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/of/{of_id}/prix-snapshot` | ● | ● | · | · | · | · | · | · |
| `GET /api/operateurs` | ● | ● | ● | ● | · | ● | ● | · |
| `POST /api/operateurs` | ● | ● | · | ● | · | · | · | · |
| `DELETE /api/operateurs/{op_id}` | ● | ● | · | · | · | · | · | · |
| `GET /api/operateurs/{op_id}` | ● | ● | ● | ● | · | ● | ● | · |
| `PUT /api/operateurs/{op_id}` | ● | ● | · | ● | · | · | · | · |
| `POST /api/operateurs/{op_id}/create-user` | ● | ● | · | · | · | · | · | · |
| `GET /api/operation-types` | ● | ● | ● | ● | · | · | · | · |
| `POST /api/operation-types` | ● | · | · | · | · | · | · | · |
| `GET /api/operation-types/all` | ● | · | · | · | · | · | · | · |
| `DELETE /api/operation-types/{oid}` | ● | · | · | · | · | · | · | · |
| `PUT /api/operation-types/{oid}` | ● | · | · | · | · | · | · | · |
| `GET /api/paie/attestations` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/attestations` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/attestations/{aid}/annuler` | ● | ● | · | · | · | · | · | · |
| `GET /api/paie/attestations/{aid}/pdf` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/avances` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/avances` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/avances/{aid}/annuler` | ● | ● | · | · | · | · | · | · |
| `GET /api/paie/cnss` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/cnss/pdf` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/cnss/xlsx` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/configuration` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/employes` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/employes` | ● | ● | · | · | · | · | · | · |
| `POST /api/paie/employes/depuis-operateurs` | ● | ● | · | · | · | · | · | · |
| `PUT /api/paie/employes/{eid}` | ● | ● | · | · | · | · | · | · |
| `POST /api/paie/employes/{eid}/depart` | ● | ● | · | · | · | · | · | · |
| `GET /api/paie/livre` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/presence` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/rattrapage-perte-emploi` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/recap` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/salaires` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/salaires/fiches.pdf` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/salaires/fiches.zip` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/salaires/payer` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/salaires/preparer` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/salaires/valider` | ● | ● | · | · | · | · | · | · |
| `PUT /api/paie/salaires/{sid}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/salaires/{sid}/annuler` | ● | ● | · | · | · | · | · | · |
| `GET /api/paie/salaires/{sid}/fiche` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/salaires/{sid}/recalculer` | ● | ● | · | · | · | · | · | · |
| `GET /api/paie/virements` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/virements` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/virements/{oid}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/virements/{oid}/annuler` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/virements/{oid}/envoyer` | ● | ● | · | · | · | · | ● | · |
| `POST /api/paie/virements/{oid}/executer` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/virements/{oid}/fichier` | ● | ● | · | · | · | · | ● | · |
| `GET /api/paie/virements/{oid}/lettre.pdf` | ● | ● | · | · | · | · | ● | · |
| `GET /api/parametres-financiers` | ● | ● | · | · | · | · | ● | · |
| `POST /api/parametres-financiers` | ● | · | · | · | · | · | ● | · |
| `GET /api/parametres-financiers/banques` | ● | ● | · | · | · | · | ● | · |
| `POST /api/parametres-financiers/banques` | ● | · | · | · | · | · | ● | · |
| `PUT /api/parametres-financiers/banques/{bid}` | ● | · | · | · | · | · | ● | · |
| `GET /api/parametres-financiers/paie` | ● | ● | · | · | · | · | ● | · |
| `POST /api/parametres-financiers/valeur/{vid}/annuler` | ● | · | · | · | · | · | ● | · |
| `GET /api/parametres-financiers/valeurs` | ● | ● | · | · | · | · | ● | · |
| `POST /api/parametres-financiers/{cle}/confirmer` | ● | · | · | · | · | · | ● | · |
| `GET /api/parametres-financiers/{cle}/historique` | ● | ● | · | · | · | · | ● | · |
| `GET /api/planning` | ● | ● | ● | ● | · | · | · | · |
| `POST /api/planning` | ● | ● | · | ● | · | · | · | · |
| `GET /api/planning/gantt` | ● | ● | ● | ● | · | · | · | · |
| `DELETE /api/planning/{pid}` | ● | ● | · | ● | · | · | · | · |
| `PUT /api/planning/{pid}` | ● | ● | · | ● | · | · | · | · |
| `GET /api/pricing/conditions` | ● | ● | · | · | · | · | ● | · |
| `POST /api/pricing/conditions` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/pricing/conditions/{cond_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/pricing/last-prices` | ● | ● | · | · | · | · | ● | · |
| `POST /api/pricing/quote` | ● | ● | · | · | · | · | ● | · |
| `GET /api/produits` | ● | ● | ● | ● | ● | ● | ● | · |
| `POST /api/produits` | ● | ● | · | · | · | · | · | · |
| `GET /api/produits/a-completer/count` | ● | ● | · | · | · | · | · | · |
| `DELETE /api/produits/{pid}` | ● | ● | · | · | · | · | · | · |
| `GET /api/produits/{pid}` | ● | ● | ● | ● | ● | ● | ● | · |
| `PUT /api/produits/{pid}` | ● | ● | · | · | · | · | · | · |
| `GET /api/produits/{pid}/bom` | ● | ● | ● | ● | ● | ● | ● | · |
| `POST /api/produits/{pid}/bom` | ● | ● | · | · | · | · | · | · |
| `PUT /api/produits/{pid}/bom` | ● | ● | · | · | · | · | · | · |
| `DELETE /api/produits/{pid}/bom/{mid}` | ● | ● | · | · | · | · | · | · |
| `PUT /api/produits/{pid}/prix` | ● | ● | · | · | · | · | · | · |
| `GET /api/produits/{pid}/prix-historique` | ● | ● | · | · | ● | · | ● | · |
| `POST /api/produits/{pid}/prix/appliquer` | ● | ● | · | · | · | · | · | · |
| `GET /api/produits/{pid}/prix/documents` | ● | ● | · | · | · | · | · | · |
| `POST /api/produits/{pid}/stock-direct` | ● | ● | · | · | · | · | · | · |
| `GET /api/qualite/controles` | ● | ● | ● | ● | · | ● | · | · |
| `POST /api/qualite/controles` | ● | ● | ● | · | · | ● | · | · |
| `PUT /api/qualite/controles/{cid}` | ● | ● | ● | · | · | ● | · | · |
| `GET /api/qualite/cq/{cqId}` | ● | ● | ● | · | · | ● | · | · |
| `GET /api/qualite/nc` | ● | ● | ● | · | · | ● | · | · |
| `POST /api/qualite/nc` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/qualite/nc/open-count` | ● | ● | ● | · | · | ● | · | · |
| `GET /api/qualite/nc/{nid}` | ● | ● | ● | · | · | ● | · | · |
| `PUT /api/qualite/nc/{nid}` | ● | ● | ● | · | · | ● | · | · |
| `GET /api/qualite/nc/{nid}/timeline` | ● | ● | ● | · | · | ● | · | · |
| `GET /api/qualite/stats` | ● | ● | ● | · | · | ● | · | · |
| `GET /api/rapports/operateurs` | ● | ● | · | · | · | ● | ● | · |
| `GET /api/rapports/production-mensuelle` | ● | ● | · | · | · | ● | ● | · |
| `GET /api/rapports/stock-alertes` | ● | ● | · | · | · | ● | ● | · |
| `GET /api/remboursements` | ● | ● | · | · | · | · | ● | · |
| `POST /api/remboursements` | ● | ● | · | · | · | · | ● | · |
| `POST /api/remboursements/{rid}/annuler` | ● | ● | · | · | · | · | · | · |
| `GET /api/retenues` | ● | ● | · | · | · | · | ● | · |
| `POST /api/retenues` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/retenues/{rid}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/retenues/{rid}/annuler` | ● | ● | · | · | · | · | ● | · |
| `GET /api/settings` | ● | · | · | · | · | · | · | · |
| `POST /api/settings/apercu-facture` | ● | · | · | · | · | · | · | · |
| `PUT /api/settings/bulk` | ● | · | · | · | · | · | · | · |
| `GET /api/settings/flat` | ● | ● | ● | ● | ● | ● | ● | · |
| `GET /api/settings/info` | ● | · | · | · | · | · | · | · |
| `DELETE /api/settings/logo` | ● | · | · | · | · | · | · | · |
| `GET /api/settings/logo` | ● | · | · | · | · | · | · | · |
| `PUT /api/settings/logo` | ● | · | · | · | · | · | · | · |
| `GET /api/settings/session` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/settings/setup` | ● | · | · | · | · | · | · | · |
| `PUT /api/settings/{cle}` | ● | · | · | · | · | · | · | · |
| `GET /api/shifts/attendance` | ● | ● | ● | · | · | · | · | · |
| `GET /api/shifts/attendance-month` | ● | ● | ● | · | · | · | · | · |
| `POST /api/shifts/end` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/shifts/history` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/shifts/kpis` | ● | ● | ● | · | · | · | · | · |
| `POST /api/shifts/ping` | ● | ● | ● | ● | ● | ● | ● | ● |
| `POST /api/shifts/start` | ● | ● | ● | ● | ● | ● | ● | ● |
| `GET /api/shifts/today` | ● | ● | ● | ● | ● | ● | ● | ● |
| `PUT /api/shifts/{shift_id}/end` | ● | ● | ● | · | · | · | · | · |
| `GET /api/tresorerie/activity` | ● | ● | · | · | · | · | · | · |
| `GET /api/tresorerie/arretes` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/arretes` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tresorerie/banques` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/banques` | ● | ● | · | · | · | · | · | · |
| `GET /api/tresorerie/batches` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/batches` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/tresorerie/batches/{batch_id}` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/tresorerie/batches/{batch_id}` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/tresorerie/batches/{batch_id}/submit` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tresorerie/cheques` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/cheques` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/tresorerie/cheques/{cheque_id}` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/tresorerie/cheques/{cheque_id}` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tresorerie/comptes` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/comptes` | ● | ● | · | · | · | · | · | · |
| `PUT /api/tresorerie/comptes/{cid}` | ● | ● | · | · | · | · | · | · |
| `GET /api/tresorerie/comptes/{cid}/rapprochement` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tresorerie/comptes/{cid}/releve` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/comptes/{cid}/releve-import` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tresorerie/comptes/{cid}/releve.csv` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tresorerie/config` | ● | ● | · | · | · | · | · | · |
| `PUT /api/tresorerie/config` | ● | ● | · | · | · | · | · | · |
| `GET /api/tresorerie/dashboard` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tresorerie/echeancier` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tresorerie/especes` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/especes` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/tresorerie/especes/{espece_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/extract-scan` | ● | ● | · | · | · | · | · | · |
| `GET /api/tresorerie/lettres-change` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/lettres-change` | ● | ● | · | · | · | · | ● | · |
| `DELETE /api/tresorerie/lettres-change/{lettre_id}` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/tresorerie/lettres-change/{lettre_id}` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/mouvements` | ● | ● | · | · | · | · | · | · |
| `POST /api/tresorerie/mouvements/{mid}/annuler` | ● | ● | · | · | · | · | · | · |
| `PUT /api/tresorerie/mouvements/{mid}/compte` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/tresorerie/mouvements/{mid}/rapprocher` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tresorerie/notifications` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/tresorerie/notifications/{notif_id}/read` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tresorerie/periode` | ● | ● | · | · | · | · | ● | · |
| `PUT /api/tresorerie/periode` | ● | · | · | · | · | · | · | · |
| `POST /api/tresorerie/rapprochement/match` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/releve-lignes/{lid}/creer-mouvement` | ● | ● | · | · | · | · | · | · |
| `POST /api/tresorerie/releve-lignes/{lid}/encaisser` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tresorerie/releve-lignes/{lid}/pistes` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/sync` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/test-email` | ● | ● | · | · | · | · | · | · |
| `GET /api/tresorerie/virements` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/virements` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tresorerie/virements/{vid}/annuler` | ● | ● | · | · | · | · | · | · |
| `GET /api/tva/calendrier` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tva/declaration` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tva/declaration/{periode}/annuler-depot` | ● | · | · | · | · | · | · | · |
| `POST /api/tva/declaration/{periode}/deposer` | ● | ● | · | · | · | · | · | · |
| `GET /api/tva/declaration/{periode}/export.csv` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tva/declaration/{periode}/tej` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tva/declaration/{periode}/tej.xml` | ● | ● | · | · | · | · | ● | · |
| `GET /api/tva/declarations` | ● | ● | · | · | · | · | ● | · |
| `POST /api/tva/paiements` | ● | ● | · | · | · | · | · | · |
| `GET /api/variants/all` | ● | ● | · | · | ● | · | · | · |
| `POST /api/variants/characteristics` | ● | ● | · | · | · | · | · | · |
| `DELETE /api/variants/characteristics/{cid}` | ● | ● | · | · | · | · | · | · |
| `POST /api/variants/configure` | ● | ● | ● | ● | ● | · | · | · |
| `GET /api/variants/product/{produit_id}/config` | ● | ● | ● | ● | ● | · | · | · |
| `POST /api/variants/values` | ● | ● | · | · | · | · | · | · |
| `DELETE /api/variants/values/{vid}` | ● | ● | · | · | · | · | · | · |
| `GET /api/warehouses` | ● | ● | · | ● | ● | · | · | · |
| `POST /api/warehouses` | ● | ● | · | · | · | · | · | · |
| `GET /api/warehouses/lots/trace` | ● | ● | · | ● | ● | · | · | · |
| `POST /api/warehouses/quants/transfer` | ● | ● | · | ● | ● | · | · | · |
| `GET /api/warehouses/stock/by-material/{materiau_id}` | ● | ● | · | ● | ● | · | · | · |
| `GET /api/warehouses/stock/overview` | ● | ● | · | ● | ● | · | · | · |
| `GET /api/warehouses/{wid}/bins` | ● | ● | · | ● | ● | · | · | · |
| `POST /api/warehouses/{wid}/bins` | ● | ● | · | · | · | · | · | · |
