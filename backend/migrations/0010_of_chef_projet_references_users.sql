-- ordres_fabrication.chef_projet_id holds the USER id of the workshop chief who leads the order:
-- the order form offers CHEF_ATELIER users, the API joins users and compares it with the caller's
-- user id to decide which orders a chief may see and change (routes/of/of.py, _can_access_of).
-- The baseline pointed the foreign key at operateurs instead, so on a real database a chief could
-- only be assigned when his user id happened to also be an operator id (and then the wrong person).
-- Re-point it at users. NOT VALID: rows already stored are kept exactly as they are (no rewrite,
-- no data change); every new or edited order is checked against users.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid = c.confrelid
               WHERE c.conname = 'fk_of_chef_projet' AND t.relname = 'operateurs') THEN
        ALTER TABLE ordres_fabrication DROP CONSTRAINT fk_of_chef_projet;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_of_chef_projet') THEN
        ALTER TABLE ordres_fabrication
            ADD CONSTRAINT fk_of_chef_projet FOREIGN KEY (chef_projet_id)
            REFERENCES users(id) ON DELETE SET NULL NOT VALID;
    END IF;
END $$;
