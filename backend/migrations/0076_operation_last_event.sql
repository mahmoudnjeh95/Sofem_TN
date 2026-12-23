-- Time of the operation's last start / pause / resume / finish: an action typed offline and sent later may
-- never be dated before it. Nullable, no backfill (without it the start and pause times are used).
-- rollback: none, additive (the previous release ignores the column)
ALTER TABLE of_operations ADD COLUMN IF NOT EXISTS dernier_evenement TIMESTAMP;
