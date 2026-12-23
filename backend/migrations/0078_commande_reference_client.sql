-- The customer's own purchase order number, printed on our delivery notes and invoices.
-- rollback: none, additive (the previous release ignores the column)
ALTER TABLE commandes_client ADD COLUMN IF NOT EXISTS reference_client VARCHAR(80);
