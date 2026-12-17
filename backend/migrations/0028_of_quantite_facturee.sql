-- An OF launched from an order line with a decimal quantity (12,5 m) makes a whole
-- number (13) but invoices what the customer ordered, at the order's unit price.
ALTER TABLE ordres_fabrication ADD COLUMN IF NOT EXISTS quantite_facturee NUMERIC(12,3);
