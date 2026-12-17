-- The maintenance technician is an operator (the form lists the operators, every screen reads
-- operateurs), but the baseline tied ordres_maintenance.technicien_id to users: choosing an
-- operator failed with "violates foreign key constraint fk_om_technicien" whenever no user had
-- the same id. Point the link at operateurs; a value that is no operator is cleared.
ALTER TABLE ordres_maintenance DROP CONSTRAINT IF EXISTS fk_om_technicien;
UPDATE ordres_maintenance om SET technicien_id = NULL
 WHERE technicien_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM operateurs o WHERE o.id = om.technicien_id);
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_om_technicien_operateur') THEN
        ALTER TABLE ordres_maintenance ADD CONSTRAINT fk_om_technicien_operateur
            FOREIGN KEY (technicien_id) REFERENCES operateurs(id) ON DELETE SET NULL;
    END IF;
END $$;
