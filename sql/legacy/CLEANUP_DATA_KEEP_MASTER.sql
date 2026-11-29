-- ════════════════════════════════════════════════════════════════════════════
-- DATA CLEANUP: Delete all transactional data, keep only master tables
-- Keep:5 users, materiaux, clients, produits, bom, operations, operateurs
-- ════════════════════════════════════════════════════════════════════════════

-- ── Use TRUNCATE CASCADE instead of DELETE ──
-- TRUNCATE automatically:
-- • Handles all foreign key constraints
-- • Resets IDENTITY sequences to 1 with RESTART IDENTITY
-- • Is much faster than DELETE for large tables
-- • Cannot be disabled (safer than DISABLE TRIGGER)

TRUNCATE TABLE ordres_fabrication CASCADE;
TRUNCATE TABLE bons_livraison CASCADE;
TRUNCATE TABLE demandes_achat CASCADE;
TRUNCATE TABLE bons_commande CASCADE;
TRUNCATE TABLE bons_reception CASCADE;
TRUNCATE TABLE factures_achat CASCADE;
TRUNCATE TABLE factures_vente CASCADE;
TRUNCATE TABLE planning_production CASCADE;
TRUNCATE TABLE mouvements_stock CASCADE;
TRUNCATE TABLE of_invoice_snapshot CASCADE;
TRUNCATE TABLE activity_log CASCADE;
TRUNCATE TABLE qualite_nc CASCADE;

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
