-- rollback: re-create the dropped duplicate numero indexes if ever needed: CREATE UNIQUE INDEX <name> ON <table> (numero). They duplicated an existing unique index, so nothing depends on them.
-- Five document tables carry BOTH a unique constraint on numero and a plain index on the same column
-- (e.g. demandes_achat_numero_key + idx_da_numero): the plain one answers nothing the unique one cannot,
-- and costs space and every insert. Each is dropped only when the unique index on numero is there.
DO $$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT * FROM (VALUES
        ('demandes_achat',     'idx_da_numero'),
        ('bons_commande',      'idx_bc_numero'),
        ('bons_reception',     'idx_br_numero'),
        ('factures_achat',     'idx_fa_numero'),
        ('ordres_fabrication', 'idx_of_numero')) AS v(tbl, idx)
    LOOP
        IF EXISTS (SELECT 1 FROM pg_indexes
                   WHERE tablename = r.tbl AND indexname <> r.idx
                     AND indexdef ILIKE 'CREATE UNIQUE INDEX%(numero)%') THEN
            EXECUTE format('DROP INDEX IF EXISTS %I', r.idx);
        END IF;
    END LOOP;
END $$;
