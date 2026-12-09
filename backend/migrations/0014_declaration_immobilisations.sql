-- Monthly tax return filed (déclaration mensuelle): frozen figures, VAT credit carried forward.
CREATE TABLE IF NOT EXISTS declarations_mensuelles (
    periode           CHAR(7) PRIMARY KEY,                     -- AAAA-MM
    statut            VARCHAR(12) NOT NULL DEFAULT 'DEPOSEE',
    date_depot        DATE NOT NULL DEFAULT CURRENT_DATE,
    reference         VARCHAR(80),                             -- n° de quittance / de dépôt
    total_a_payer     NUMERIC(15,3) NOT NULL DEFAULT 0,
    credit_a_reporter NUMERIC(15,3) NOT NULL DEFAULT 0,
    donnees           JSONB NOT NULL DEFAULT '{}',
    created_by        INTEGER,
    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Fixed assets register and straight-line depreciation (amortissement linéaire).
CREATE TABLE IF NOT EXISTS immobilisations (
    id                SERIAL PRIMARY KEY,
    code              VARCHAR(30) NOT NULL UNIQUE,             -- IMM-AAAA-NNN
    designation       VARCHAR(255) NOT NULL,
    categorie         VARCHAR(30) NOT NULL DEFAULT 'MATERIEL_INDUSTRIEL',
    compte_comptable  VARCHAR(20),                             -- 22x / 23x (SCE)
    date_acquisition  DATE NOT NULL,
    date_mise_service DATE NOT NULL,
    valeur_ht         NUMERIC(15,3) NOT NULL,                  -- valeur d'origine (amortissable)
    montant_tva       NUMERIC(15,3) NOT NULL DEFAULT 0,
    tva_deductible    BOOLEAN NOT NULL DEFAULT TRUE,
    taux_amortissement NUMERIC(6,3) NOT NULL,                  -- % par an (linéaire)
    valeur_residuelle NUMERIC(15,3) NOT NULL DEFAULT 0,
    fournisseur_id    BIGINT REFERENCES fournisseurs(id) ON DELETE SET NULL,
    fa_id             BIGINT REFERENCES factures_achat(id) ON DELETE SET NULL,
    machine_id        BIGINT REFERENCES machines(id) ON DELETE SET NULL,
    reference_facture VARCHAR(80),
    statut            VARCHAR(12) NOT NULL DEFAULT 'EN_SERVICE', -- EN_SERVICE, CEDEE, REBUTEE, ANNULEE
    date_sortie       DATE,
    prix_cession      NUMERIC(15,3),
    notes             TEXT,
    created_by        INTEGER,
    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_immo_acq ON immobilisations(date_acquisition);

-- Supplier invoices were stored with 2 decimals: the dinar counts in millimes (3 decimals).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='factures_achat' AND column_name='montant_ht'
             AND numeric_scale = 2) THEN
    ALTER TABLE factures_achat ALTER COLUMN montant_ht  TYPE NUMERIC(15,3);
    ALTER TABLE factures_achat ALTER COLUMN montant_tva TYPE NUMERIC(15,3);
    ALTER TABLE factures_achat ALTER COLUMN montant_ttc TYPE NUMERIC(15,3);
  END IF;
END $$;
