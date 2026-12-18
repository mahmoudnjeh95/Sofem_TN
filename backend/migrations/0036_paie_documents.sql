-- Payroll phase 1 (docs/payroll/ACCOUNTANT_SPEC.md P1.1-P1.8): employee master data, the frozen
-- payslip snapshot and year-to-date totals, the payroll register archive, salary transfer orders
-- and HR attestations. Idempotent: every statement can run again.

-- 1. Employee master data (P1.1). ``cin`` stays as the compatibility column: it holds the number
--    when the identity document is a CIN (8 digits) and is NULL for a passport / residence card.
ALTER TABLE employes ADD COLUMN IF NOT EXISTS type_piece VARCHAR(15) NOT NULL DEFAULT 'CIN';   -- CIN | PASSEPORT | CARTE_SEJOUR
ALTER TABLE employes ADD COLUMN IF NOT EXISTS numero_piece VARCHAR(20);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS nationalite VARCHAR(60) DEFAULT 'Tunisienne';
ALTER TABLE employes ADD COLUMN IF NOT EXISTS date_naissance DATE;
ALTER TABLE employes ADD COLUMN IF NOT EXISTS lieu_naissance VARCHAR(120);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS sexe CHAR(1);                                   -- M | F
ALTER TABLE employes ADD COLUMN IF NOT EXISTS adresse TEXT;
ALTER TABLE employes ADD COLUMN IF NOT EXISTS ville VARCHAR(120);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS code_postal VARCHAR(10);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS situation_familiale VARCHAR(12);                -- CELIBATAIRE | MARIE | DIVORCE | VEUF
ALTER TABLE employes ADD COLUMN IF NOT EXISTS parents_a_charge INTEGER NOT NULL DEFAULT 0;
ALTER TABLE employes ADD COLUMN IF NOT EXISTS categorie VARCHAR(60);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS echelon VARCHAR(30);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS qualification VARCHAR(120);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS convention_collective VARCHAR(120);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS centre_cout VARCHAR(60);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS departement VARCHAR(80);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS banque VARCHAR(120);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS date_sortie DATE;
ALTER TABLE employes ADD COLUMN IF NOT EXISTS motif_sortie VARCHAR(30);
ALTER TABLE employes ADD COLUMN IF NOT EXISTS contrat_actuel_id INTEGER;                      -- P5.1 (contracts table later)
ALTER TABLE employes ADD COLUMN IF NOT EXISTS type_contrat VARCHAR(20);                       -- CDI | CDD | CIVP | KARAMA | APPRENTISSAGE | AUTRE
ALTER TABLE employes ADD COLUMN IF NOT EXISTS date_fin_contrat DATE;

UPDATE employes SET numero_piece = cin WHERE numero_piece IS NULL AND cin IS NOT NULL;

-- Dependent children (replaces nb_enfants, kept as the computed count).
CREATE TABLE IF NOT EXISTS employe_enfants (
    id                     SERIAL PRIMARY KEY,
    employe_id             INTEGER NOT NULL REFERENCES employes(id) ON DELETE CASCADE,
    prenom                 VARCHAR(120) NOT NULL,
    date_naissance         DATE,
    etudiant_non_boursier  BOOLEAN NOT NULL DEFAULT FALSE,
    handicape              BOOLEAN NOT NULL DEFAULT FALSE,
    a_charge               BOOLEAN NOT NULL DEFAULT TRUE,
    date_fin_charge        DATE,
    created_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_employe_enfants_emp ON employe_enfants(employe_id);

-- 2. The payslip is printed from its snapshot (D3): employee and employer identity of the day it
--    was validated, and the year-to-date totals (P1.3 item 15).
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS snapshot JSONB;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS cumuls JSONB;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS ordre_virement_id INTEGER;

-- 3. Filed payroll documents (livre de paie of a declared month, P1.5).
CREATE TABLE IF NOT EXISTS documents_paie (
    id          SERIAL PRIMARY KEY,
    type        VARCHAR(30) NOT NULL,           -- LIVRE_PAIE
    periode     VARCHAR(7) NOT NULL,            -- YYYY-MM
    sha256      VARCHAR(64) NOT NULL,
    fichier     BYTEA NOT NULL,
    arrete_le   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by  INTEGER,
    UNIQUE (type, periode)
);

-- 4. Salary transfer orders (P1.6).
CREATE TABLE IF NOT EXISTS ordres_virement (
    id               SERIAL PRIMARY KEY,
    numero           VARCHAR(20) NOT NULL UNIQUE,      -- OV-YYYY-NNNN
    periode          VARCHAR(7) NOT NULL,
    compte_id        INTEGER REFERENCES comptes_tresorerie(id),
    date_execution   DATE NOT NULL,
    total            NUMERIC(15,3) NOT NULL DEFAULT 0,
    nb               INTEGER NOT NULL DEFAULT 0,
    statut           VARCHAR(10) NOT NULL DEFAULT 'PREPARE',   -- PREPARE | ENVOYE | EXECUTE | ANNULE
    format_fichier   VARCHAR(30),
    mouvement_groupe BOOLEAN NOT NULL DEFAULT FALSE,           -- set at execution from virement_mouvement_groupe
    contenu          JSONB,                                    -- debit account, bank, signatories (frozen)
    created_by       INTEGER,
    created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    execute_le       TIMESTAMP,
    annule_le        TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ordres_virement_lignes (
    id            SERIAL PRIMARY KEY,
    ordre_id      INTEGER NOT NULL REFERENCES ordres_virement(id) ON DELETE CASCADE,
    salaire_id    INTEGER NOT NULL REFERENCES salaires(id),
    beneficiaire  VARCHAR(250) NOT NULL,
    rib           VARCHAR(20) NOT NULL,
    banque        VARCHAR(120),
    montant       NUMERIC(15,3) NOT NULL,
    cle_rib_ok    BOOLEAN
);
CREATE INDEX IF NOT EXISTS ix_ov_lignes_salaire ON ordres_virement_lignes(salaire_id);

-- 5. Attestations and certificates (P1.7).
CREATE TABLE IF NOT EXISTS attestations (
    id             SERIAL PRIMARY KEY,
    numero         VARCHAR(20) NOT NULL UNIQUE,         -- ATT-YYYY-NNNN
    type           VARCHAR(30) NOT NULL,                -- ATTESTATION_TRAVAIL | ATTESTATION_SALAIRE | CERTIFICAT_TRAVAIL
    employe_id     INTEGER NOT NULL REFERENCES employes(id),
    date_emission  DATE NOT NULL DEFAULT CURRENT_DATE,
    contenu        JSONB NOT NULL,
    created_by     INTEGER,
    created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    annulee        BOOLEAN NOT NULL DEFAULT FALSE,
    annulee_motif  TEXT
);
CREATE INDEX IF NOT EXISTS ix_attestations_emp ON attestations(employe_id);
