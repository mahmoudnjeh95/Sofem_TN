-- ════════════════════════════════════════════════════════════════════════════
-- DATA CLEANUP: Delete all transactional data, keep only master tables
-- Keep: users, materiaux, clients, produits, bom, operations, operateurs
-- ════════════════════════════════════════════════════════════════════════════

-- ── Disable foreign key constraints temporarily ──
ALTER TABLE IF EXISTS ordres_fabrication DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS bons_livraison DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS demandes_achat DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS bons_commande DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS bons_reception DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS factures_achat DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS factures_vente DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS of_bom DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS of_operations DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS op_operateurs DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS bc_lignes DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS br_lignes DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS planning_production DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS mouvements_stock DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS of_invoice_snapshot DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS activity_log DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS qualite_nc DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS etape_operateurs DISABLE TRIGGER ALL;
ALTER TABLE IF EXISTS planification_OF DISABLE TRIGGER ALL;

-- ── Delete all transactional data (preserve schema) ──
DELETE FROM activity_log;
DELETE FROM of_invoice_snapshot;
DELETE FROM mouvements_stock;
DELETE FROM op_operateurs;
DELETE FROM of_operations;
DELETE FROM of_bom;
DELETE FROM etape_operateurs;
DELETE FROM planification_OF;
DELETE FROM planning_production;
DELETE FROM qualite_nc;
DELETE FROM br_lignes;
DELETE FROM bons_reception;
DELETE FROM bc_lignes;
DELETE FROM bons_commande;
DELETE FROM demandes_achat;
DELETE FROM bons_livraison;
DELETE FROM factures_vente;
DELETE FROM factures_achat;
DELETE FROM ordres_fabrication;

-- ── Reset sequences to 1 ──
ALTER SEQUENCE IF EXISTS ordres_fabrication_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS bons_livraison_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS demandes_achat_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS bons_commande_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS bons_reception_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS factures_achat_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS factures_vente_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS of_bom_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS of_operations_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS op_operateurs_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS bc_lignes_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS br_lignes_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS planning_production_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS mouvements_stock_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS of_invoice_snapshot_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS activity_log_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS qualite_nc_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS etape_operateurs_id_seq RESTART WITH 1;
ALTER SEQUENCE IF EXISTS planification_OF_id_seq RESTART WITH 1;

-- ── Re-enable foreign key constraints ──
ALTER TABLE IF EXISTS ordres_fabrication ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS bons_livraison ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS demandes_achat ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS bons_commande ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS bons_reception ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS factures_achat ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS factures_vente ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS of_bom ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS of_operations ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS op_operateurs ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS bc_lignes ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS br_lignes ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS planning_production ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS mouvements_stock ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS of_invoice_snapshot ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS activity_log ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS qualite_nc ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS etape_operateurs ENABLE TRIGGER ALL;
ALTER TABLE IF EXISTS planification_OF ENABLE TRIGGER ALL;

-- ── Verification ──
SELECT 
  (SELECT COUNT(*) FROM ordres_fabrication) as OF_count,
  (SELECT COUNT(*) FROM bons_livraison) as BL_count,
  (SELECT COUNT(*) FROM demandes_achat) as DA_count,
  (SELECT COUNT(*) FROM bons_commande) as BC_count,
  (SELECT COUNT(*) FROM bons_reception) as BR_count,
  (SELECT COUNT(*) FROM factures_achat) as FA_count,
  (SELECT COUNT(*) FROM materiaux) as materials_count,
  (SELECT COUNT(*) FROM clients) as clients_count,
  (SELECT COUNT(*) FROM produits) as products_count,
  (SELECT COUNT(*) FROM bom) as bom_count,
  (SELECT COUNT(*) FROM operations) as operations_count,
  (SELECT COUNT(*) FROM operateurs) as operators_count,
  (SELECT COUNT(*) FROM users) as users_count;

-- ════════════════════════════════════════════════════════════════════════════
-- CLEANUP COMPLETE
-- Master tables preserved:
-- ✓ users       - User accounts
-- ✓ materiaux   - Raw materials inventory
-- ✓ clients     - Client directory
-- ✓ produits    - Product catalog
-- ✓ bom         - Bill of Materials
-- ✓ operations  - Standard operations
-- ✓ operateurs  - Operators/employees
--
-- All transactional data deleted:
-- ✗ ordres_fabrication    - Manufacturing Orders
-- ✗ bons_livraison        - Delivery Notes
-- ✗ demandes_achat        - Purchase Requests
-- ✗ bons_commande        - Purchase Orders
-- ✗ bons_reception        - Reception Notes
-- ✗ factures_achat        - Purchase Invoices
-- ✗ factures_vente        - Sales Invoices
-- ✗ Planning & Movements  - All transactional logs
-- ════════════════════════════════════════════════════════════════════════════
