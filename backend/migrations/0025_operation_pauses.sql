-- Operator pauses, recorded on the server: the pause survives a page reload and its
-- time is left out of the operation's duration (it was only kept in the browser).
ALTER TABLE of_operations ADD COLUMN IF NOT EXISTS pause_debut TIMESTAMP;
ALTER TABLE of_operations ADD COLUMN IF NOT EXISTS pause_secondes INTEGER NOT NULL DEFAULT 0;
