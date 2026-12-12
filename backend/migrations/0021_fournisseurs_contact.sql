-- Suppliers: the API and the supplier form save a contact name in fournisseurs.contact, but a database
-- built from the baseline only has contact_person, so creating a supplier with a contact failed (500).
ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS contact VARCHAR(200);
UPDATE fournisseurs SET contact = contact_person WHERE contact IS NULL AND contact_person IS NOT NULL;
