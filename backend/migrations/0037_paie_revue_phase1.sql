-- Payroll phase 1 review (docs/payroll/REVIEW_PHASE1.md). Idempotent.

-- R1.5: the day a slip was validated (a payment dated before it is flagged).
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS valide_le DATE;

-- R1.3: what archived the livre de paie of a month and on which date it is "arrêté".
ALTER TABLE documents_paie ADD COLUMN IF NOT EXISTS arrete_date DATE;
ALTER TABLE documents_paie ADD COLUMN IF NOT EXISTS evenement VARCHAR(40);

-- User decision 2: banks are a managed list (Paramètres financiers › Banques) used as a drop-down on the
-- employee file and the treasury accounts. code_rib = the first two digits of a Tunisian RIB.
ALTER TABLE banques ADD COLUMN IF NOT EXISTS bic VARCHAR(11);
ALTER TABLE banques ADD COLUMN IF NOT EXISTS code_rib VARCHAR(2);
ALTER TABLE banques ADD COLUMN IF NOT EXISTS format_virement VARCHAR(30) NOT NULL DEFAULT 'GENERIC_CSV';
ALTER TABLE banques ADD COLUMN IF NOT EXISTS a_confirmer BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO banques (code, nom) VALUES
    ('TSB', 'Tunisian Saudi Bank'), ('BTL', 'Banque Tuniso-Libyenne'), ('BTS', 'Banque Tunisienne de Solidarité'),
    ('BFPME', 'Banque de Financement des Petites et Moyennes Entreprises'), ('ABC', 'ABC Tunisie')
ON CONFLICT (code) DO NOTHING;

-- Seed values not verified against a published source: flagged À CONFIRMER, set only where still empty so
-- an entry already corrected by the user is never overwritten.
UPDATE banques b SET code_rib = v.code_rib, bic = COALESCE(b.bic, v.bic), a_confirmer = TRUE
FROM (VALUES ('ATB','01','ATBKTNTT'), ('BNA','03','BNTETNTT'), ('ATTIJARI','04','BSTUTNTT'), ('BT','05','BTBKTNTT'),
             ('AMEN','07','CFCTTNTT'), ('BIAT','08','BIATTNTT'), ('STB','10','STBKTNTT'), ('UBCI','11','UBCITNTT'),
             ('UIB','12','UIBKTNTT'), ('BH','14','BHBKTNTT'), ('CITIBANK','16','CITITNTX'), ('POSTE','17',NULL),
             ('BTK','20','BTKOTNTT'), ('TSB','21',NULL), ('QNB','23',NULL), ('BTE','24','BTEXTNTT'),
             ('ZITOUNA','25','BZITTNTT'), ('BTL','26',NULL)) AS v(code, code_rib, bic)
WHERE b.code = v.code AND b.code_rib IS NULL;
UPDATE banques SET a_confirmer = TRUE WHERE code IN ('BTS','BFPME','ABC','WIFAK','ALBARAKA') AND code_rib IS NULL;

-- The employee's bank is chosen in that list; ``banque`` keeps the name as printed (snapshots, legacy text).
ALTER TABLE employes ADD COLUMN IF NOT EXISTS banque_id INTEGER REFERENCES banques(id);
UPDATE employes e SET banque_id = b.id FROM banques b
WHERE e.banque_id IS NULL AND e.banque IS NOT NULL AND (upper(trim(e.banque)) = b.code OR lower(trim(e.banque)) = lower(b.nom));
