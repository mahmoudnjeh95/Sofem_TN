-- Tunisian dinar amounts have 3 decimals (millimes): money columns still at 2 decimals
-- move to NUMERIC(15,3), unit costs to NUMERIC(15,4). Each step is guarded: a column used
-- by a view is left as it is (logged), the rest still converts.

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='bc_lignes' AND column_name='montant' AND numeric_scale < 3) THEN
        ALTER TABLE bc_lignes ALTER COLUMN montant TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (bc_lignes.montant): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='bons_commande' AND column_name='montant_total' AND numeric_scale < 3) THEN
        ALTER TABLE bons_commande ALTER COLUMN montant_total TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (bons_commande.montant_total): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='cost_main_oeuvre_total' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN cost_main_oeuvre_total TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.cost_main_oeuvre_total): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='cost_materiau_total_ht' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN cost_materiau_total_ht TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.cost_materiau_total_ht): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='cost_materiau_ttc' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN cost_materiau_ttc TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.cost_materiau_ttc): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='cost_materiau_tva' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN cost_materiau_tva TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.cost_materiau_tva): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='cost_operations' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN cost_operations TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.cost_operations): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='cost_overhead_total' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN cost_overhead_total TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.cost_overhead_total): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='cost_production_total' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN cost_production_total TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.cost_production_total): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='cost_sous_traitance' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN cost_sous_traitance TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.cost_sous_traitance): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='marge_brute_montant' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN marge_brute_montant TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.marge_brute_montant): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='montant_vente_ht' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN montant_vente_ht TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.montant_vente_ht): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='montant_vente_ttc' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN montant_vente_ttc TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.montant_vente_ttc): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed' AND column_name='tva_montant' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed ALTER COLUMN tva_montant TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed.tva_montant): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed_materials' AND column_name='montant_achat_ht' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed_materials ALTER COLUMN montant_achat_ht TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed_materials.montant_achat_ht): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed_materials' AND column_name='montant_achat_ttc' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed_materials ALTER COLUMN montant_achat_ttc TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed_materials.montant_achat_ttc): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed_materials' AND column_name='montant_total' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed_materials ALTER COLUMN montant_total TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed_materials.montant_total): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed_materials' AND column_name='tva_montant' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed_materials ALTER COLUMN tva_montant TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed_materials.tva_montant): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed_operations' AND column_name='cout_operation_total' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed_operations ALTER COLUMN cout_operation_total TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed_operations.cout_operation_total): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_completed_operations' AND column_name='montant_total' AND numeric_scale < 3) THEN
        ALTER TABLE of_completed_operations ALTER COLUMN montant_total TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_completed_operations.montant_total): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_costs' AND column_name='amount' AND numeric_scale < 3) THEN
        ALTER TABLE of_costs ALTER COLUMN amount TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_costs.amount): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_invoice_snapshot' AND column_name='cost_main_oeuvre_estime' AND numeric_scale < 3) THEN
        ALTER TABLE of_invoice_snapshot ALTER COLUMN cost_main_oeuvre_estime TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_invoice_snapshot.cost_main_oeuvre_estime): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_invoice_snapshot' AND column_name='cost_main_oeuvre_reel' AND numeric_scale < 3) THEN
        ALTER TABLE of_invoice_snapshot ALTER COLUMN cost_main_oeuvre_reel TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_invoice_snapshot.cost_main_oeuvre_reel): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_invoice_snapshot' AND column_name='cost_materiel_estime' AND numeric_scale < 3) THEN
        ALTER TABLE of_invoice_snapshot ALTER COLUMN cost_materiel_estime TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_invoice_snapshot.cost_materiel_estime): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_invoice_snapshot' AND column_name='cost_materiel_reel' AND numeric_scale < 3) THEN
        ALTER TABLE of_invoice_snapshot ALTER COLUMN cost_materiel_reel TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_invoice_snapshot.cost_materiel_reel): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_invoice_snapshot' AND column_name='cost_overhead' AND numeric_scale < 3) THEN
        ALTER TABLE of_invoice_snapshot ALTER COLUMN cost_overhead TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_invoice_snapshot.cost_overhead): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_invoice_snapshot' AND column_name='cost_sous_traitance' AND numeric_scale < 3) THEN
        ALTER TABLE of_invoice_snapshot ALTER COLUMN cost_sous_traitance TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_invoice_snapshot.cost_sous_traitance): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_invoice_snapshot' AND column_name='cost_total_estime' AND numeric_scale < 3) THEN
        ALTER TABLE of_invoice_snapshot ALTER COLUMN cost_total_estime TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_invoice_snapshot.cost_total_estime): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_invoice_snapshot' AND column_name='cost_total_reel' AND numeric_scale < 3) THEN
        ALTER TABLE of_invoice_snapshot ALTER COLUMN cost_total_reel TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_invoice_snapshot.cost_total_reel): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_invoice_snapshot' AND column_name='marge_brute_estime' AND numeric_scale < 3) THEN
        ALTER TABLE of_invoice_snapshot ALTER COLUMN marge_brute_estime TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_invoice_snapshot.marge_brute_estime): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_invoice_snapshot' AND column_name='marge_brute_reel' AND numeric_scale < 3) THEN
        ALTER TABLE of_invoice_snapshot ALTER COLUMN marge_brute_reel TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_invoice_snapshot.marge_brute_reel): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='of_invoice_snapshot' AND column_name='montant_vente_ht' AND numeric_scale < 3) THEN
        ALTER TABLE of_invoice_snapshot ALTER COLUMN montant_vente_ht TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (of_invoice_snapshot.montant_vente_ht): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ordres_fabrication' AND column_name='montant_vente_ht' AND numeric_scale < 3) THEN
        ALTER TABLE ordres_fabrication ALTER COLUMN montant_vente_ht TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (ordres_fabrication.montant_vente_ht): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ordres_fabrication' AND column_name='montant_vente_ttc' AND numeric_scale < 3) THEN
        ALTER TABLE ordres_fabrication ALTER COLUMN montant_vente_ttc TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (ordres_fabrication.montant_vente_ttc): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ordres_fabrication' AND column_name='sous_traitant_cout' AND numeric_scale < 3) THEN
        ALTER TABLE ordres_fabrication ALTER COLUMN sous_traitant_cout TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (ordres_fabrication.sous_traitant_cout): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ordres_fabrication' AND column_name='tva_montant' AND numeric_scale < 3) THEN
        ALTER TABLE ordres_fabrication ALTER COLUMN tva_montant TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (ordres_fabrication.tva_montant): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ordres_maintenance' AND column_name='cout' AND numeric_scale < 3) THEN
        ALTER TABLE ordres_maintenance ALTER COLUMN cout TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (ordres_maintenance.cout): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ordres_maintenance' AND column_name='cout_estime' AND numeric_scale < 3) THEN
        ALTER TABLE ordres_maintenance ALTER COLUMN cout_estime TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (ordres_maintenance.cout_estime): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ordres_maintenance' AND column_name='cout_reel' AND numeric_scale < 3) THEN
        ALTER TABLE ordres_maintenance ALTER COLUMN cout_reel TYPE NUMERIC(15,3);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (ordres_maintenance.cout_reel): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='mouvements_stock' AND column_name='unit_cost' AND numeric_scale < 4) THEN
        ALTER TABLE mouvements_stock ALTER COLUMN unit_cost TYPE NUMERIC(15,4);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (mouvements_stock.unit_cost): %', SQLERRM;
END $mig$;

DO $mig$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='stock_lots' AND column_name='unit_cost' AND numeric_scale < 4) THEN
        ALTER TABLE stock_lots ALTER COLUMN unit_cost TYPE NUMERIC(15,4);
    END IF;
EXCEPTION WHEN others THEN
    RAISE NOTICE 'migration step skipped (stock_lots.unit_cost): %', SQLERRM;
END $mig$;
