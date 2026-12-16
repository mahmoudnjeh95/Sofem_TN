-- Down-payment invoices, invoice templates (with the designer's layout), cheque / bill printing.

-- A down-payment invoice (source 'ACOMPTE') is issued against a customer order.
ALTER TABLE factures ADD COLUMN IF NOT EXISTS commande_id INTEGER REFERENCES commandes_client(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_factures_commande ON factures(commande_id);

-- On the final invoice, the line that deducts a down-payment invoice points to it. The
-- down-payment is "deducted" while that final invoice is not cancelled (deleting or cancelling
-- the final invoice frees it again).
ALTER TABLE facture_lignes ADD COLUMN IF NOT EXISTS acompte_facture_id INTEGER REFERENCES factures(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_facl_acompte ON facture_lignes(acompte_facture_id);

-- Invoice templates: overrides of the document look + an optional hand-made layout.
CREATE TABLE IF NOT EXISTS modeles_document (
    id           SERIAL PRIMARY KEY,
    nom          VARCHAR(100) NOT NULL UNIQUE,
    parametres   JSONB NOT NULL DEFAULT '{}'::jsonb,
    mise_en_page JSONB,
    par_defaut   BOOLEAN NOT NULL DEFAULT FALSE,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_modeles_document_defaut ON modeles_document(par_defaut) WHERE par_defaut;

ALTER TABLE clients ADD COLUMN IF NOT EXISTS modele_facture_id INTEGER REFERENCES modeles_document(id) ON DELETE SET NULL;

-- Cheque / bill of exchange print layouts (positions in mm on the bank form) and their history.
CREATE TABLE IF NOT EXISTS effets_gabarits (
    id          SERIAL PRIMARY KEY,
    nom         VARCHAR(100) NOT NULL UNIQUE,
    type_effet  VARCHAR(10) NOT NULL CHECK (type_effet IN ('CHEQUE','TRAITE')),
    gabarit     JSONB NOT NULL DEFAULT '{}'::jsonb,
    par_defaut  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS effets_impressions (
    id          SERIAL PRIMARY KEY,
    type_effet  VARCHAR(10) NOT NULL,
    gabarit_id  INTEGER REFERENCES effets_gabarits(id) ON DELETE SET NULL,
    beneficiaire VARCHAR(255),
    montant     NUMERIC(15,3) NOT NULL DEFAULT 0,
    echeance    DATE,
    numero      VARCHAR(50),
    source_type VARCHAR(30),
    source_id   INTEGER,
    printed_by  INTEGER,
    printed_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
