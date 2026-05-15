-- Add destination metadata for letters of exchange

ALTER TABLE lettres_change
ADD COLUMN IF NOT EXISTS destination_type VARCHAR(20) DEFAULT 'BANK';

ALTER TABLE lettres_change
ADD COLUMN IF NOT EXISTS destination_name VARCHAR(255);

UPDATE lettres_change
SET destination_type = COALESCE(destination_type, 'BANK')
WHERE destination_type IS NULL;
