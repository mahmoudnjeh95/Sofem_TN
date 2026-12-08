-- Fiscal profile of customers and suppliers (Tunisia).
--
-- Customers: VAT regime drives the invoice (no VAT for exempt / suspended / export sales,
-- with the legal mention and the exemption certificate), plus the withholding the customer
-- makes when paying: its own rate (null = company setting) and, for public bodies, the
-- withholding of 25 % of the VAT (retenue à la source TVA).
ALTER TABLE clients ADD COLUMN IF NOT EXISTS regime_tva VARCHAR(20) NOT NULL DEFAULT 'ASSUJETTI';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS attestation_numero VARCHAR(80);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS attestation_date_fin DATE;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS taux_retenue NUMERIC(6,3);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS retenue_tva BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS compte_comptable VARCHAR(20);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clients_regime_tva_chk') THEN
    ALTER TABLE clients ADD CONSTRAINT clients_regime_tva_chk
      CHECK (regime_tva IN ('ASSUJETTI','EXONERE','SUSPENSION','EXPORT','NON_ASSUJETTI'));
  END IF;
END $$;

-- Invoice snapshot of the regime and of its legal mention (the customer may change later)
ALTER TABLE factures ADD COLUMN IF NOT EXISTS regime_tva VARCHAR(20);
ALTER TABLE factures ADD COLUMN IF NOT EXISTS mention_fiscale TEXT;

-- Customer withholding: part on the VAT (public bodies, 25 % of the VAT)
ALTER TABLE retenues_clients ADD COLUMN IF NOT EXISTS montant_ir NUMERIC(15,3);
ALTER TABLE retenues_clients ADD COLUMN IF NOT EXISTS taux_tva_retenue NUMERIC(6,3) NOT NULL DEFAULT 0;
ALTER TABLE retenues_clients ADD COLUMN IF NOT EXISTS montant_tva_retenue NUMERIC(15,3) NOT NULL DEFAULT 0;

-- Suppliers: nature of the withholding made by SOFEM when paying them
-- (ACHATS: goods and services, 1 000 DT threshold; HONORAIRES; LOYERS; NON_RESIDENT; AUCUNE)
ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS nature_retenue VARCHAR(20);
ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS compte_comptable VARCHAR(20);
ALTER TABLE paiement_fournisseur_lignes ADD COLUMN IF NOT EXISTS nature_retenue VARCHAR(20);
