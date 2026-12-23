-- Files of a work order that the operators may open on their tablet (drawings, instructions). FALSE for the
-- existing ones: some carry prices, so somebody has to choose each file.
-- rollback: none, additive (the previous release ignores the column)
ALTER TABLE of_documents ADD COLUMN IF NOT EXISTS pour_atelier BOOLEAN NOT NULL DEFAULT FALSE;
