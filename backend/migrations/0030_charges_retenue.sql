-- Withholding (RS) made by SOFEM when it pays an expense (fees, rents, services):
-- the supplier is paid TTC less the RS, and SOFEM owes the RS to the tax office.
ALTER TABLE charges ADD COLUMN IF NOT EXISTS retenue_nature VARCHAR(20);
ALTER TABLE charges ADD COLUMN IF NOT EXISTS retenue_taux NUMERIC(6,3);
ALTER TABLE charges ADD COLUMN IF NOT EXISTS retenue_base NUMERIC(15,3);
ALTER TABLE charges ADD COLUMN IF NOT EXISTS retenue_montant NUMERIC(15,3) NOT NULL DEFAULT 0;
ALTER TABLE charges ADD COLUMN IF NOT EXISTS retenue_certificat VARCHAR(30);
