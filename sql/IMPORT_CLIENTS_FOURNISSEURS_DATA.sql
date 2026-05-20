-- ============================================================================
-- Data Import: Clients (TVA Codes) and Fournisseurs (Suppliers)
-- Extracted from reference documents dated May 2026
-- ============================================================================

-- Note: All records include auto-incrementing codes (CLT-XXX, FOUR-XXX)

-- ──────────────────────────────────────────────────────────────────────────
-- MARK EXISTING DATA WITH TEST SUFFIX TO AVOID CONFLICTS
-- ──────────────────────────────────────────────────────────────────────────

-- Update existing clients: append 'CLT-00test' to code
UPDATE clients SET code = CONCAT(code, '-CLT-00test') 
  WHERE code IS NOT NULL AND code != '';

-- Update existing fournisseurs: append 'FOUR-00test' to code
UPDATE fournisseurs SET code = CONCAT(code, '-FOUR-00test') 
  WHERE code IS NOT NULL AND code != '';

-- ──────────────────────────────────────────────────────────────────────────
-- CLIENTS: Insert New Records with TVA Codes (matricule_fiscal)
-- ──────────────────────────────────────────────────────────────────────────

-- Insert/Update Clients with TVA information (actif = TRUE for all)
INSERT INTO clients (nom, code, matricule_fiscal, actif) VALUES
('OLIVA', 'CLT-001', '418675GAM/000', TRUE),
('CHO COMPANY', 'CLT-002', '635822KAM/000', TRUE),
('STE HUILES LA GAZELLE', 'CLT-003', '1598465FAM/000', TRUE),
('SOCOHULI COMPANY', 'CLT-004', '018058KPM/000', TRUE),
('STE EL AITHA', 'CLT-005', '1092082KNM/000', TRUE),
('STE EL FAIEH', 'CLT-006', '1599255BPM/000', TRUE),
('SAVONNERIE ELLYSSA', 'CLT-007', '1332353WAM/000', TRUE),
('ELYSSA DISTRIBUTION', 'CLT-008', '1187568BPM/000', TRUE),
('ULYSSE AGRO INDUSTRIE', 'CLT-009', '1127231UPM/000', TRUE),
('CHO', 'CLT-010', '504316TAM/000', TRUE),
('LA BRIQUE TUNISIENNE', 'CLT-011', '002129BAM/000', TRUE),
('SNAF', 'CLT-012', '024021VJAM/000', TRUE),
('CERAC', 'CLT-013', '010555NAM/000', TRUE),
('BRIQUETERIE DAOUD', 'CLT-014', '1056601GAM/000', TRUE),
('STE CERAMIQUE MOKNINE', 'CLT-015', '318039BAM/000', TRUE),
('MB 3000', 'CLT-016', '745567BAM/000', TRUE),
('IDEAL BRIQUE', 'CLT-017', '1086534EAM/000', TRUE),
('BCM', 'CLT-018', '703118YAM/000', TRUE),
('EFPN', 'CLT-019', '492722NAM/000', TRUE),
('ECOCERAT', 'CLT-020', '1603174HAM/000', TRUE),
('BBM', 'CLT-021', '1087275JAM/000', TRUE),
('BJO', 'CLT-022', '1485105HAM/000', TRUE),
('STE CERAMIQUE SUD', 'CLT-023', '003532NAM/000', TRUE),
('UBS', 'CLT-024', '1251162WAM/000', TRUE),
('SBM BEL MABROUK', 'CLT-025', '1088769GAM/000', TRUE),
('BRIQUETERIE ESSID', 'CLT-026', '0992393ZAM/000', TRUE),
('CONFISERIE TRIKI', 'CLT-027', '4208HAE/000', TRUE),
('SOKAPO', 'CLT-028', '0045358YAM/000', TRUE),
('CHAHRAZED', 'CLT-029', '1188675HAM/000', TRUE),
('ICF', 'CLT-030', '6094AAM/000', TRUE),
('GROUPE CHIMIQUE T', 'CLT-031', '3876LAM/000', TRUE),
('SOFAP', 'CLT-032', '0017773CAM/000', TRUE),
('SEREPT', 'CLT-033', '0006194DPM/000', TRUE),
('FCS', 'CLT-034', '000611XAM/000', TRUE),
('SIAM', 'CLT-035', '004092PAM/000', TRUE),
('ICOMETAL', 'CLT-036', '1490420AAM/000', TRUE),
('SOTINAV', 'CLT-037', '1485612YAM/000', TRUE),
('MICALUX', 'CLT-038', '1378897DAM/000', TRUE),
('SEMIA', 'CLT-039', '1701176HMA/000', TRUE),
('SOTRACOP', 'CLT-040', '443965JAM/000', TRUE),
('SOFAMEC', 'CLT-041', '1326783HAM/000', TRUE),
('SOGIC', 'CLT-042', '17857FAM/000', TRUE),
('SIG', 'CLT-043', '0004085QAM/000', TRUE),
('SIMA', 'CLT-044', '0584300DAM/000', TRUE),
('SFAX IMOULE', 'CLT-045', '36398FAM/000', TRUE),
('ECL', 'CLT-046', '420726WAC/000', TRUE),
('CIEF', 'CLT-047', '418949PAM/000', TRUE),
('AHS', 'CLT-048', '419872PAC/000', TRUE),
('STEG EL BOURMA', 'CLT-049', '005910DAM/000', TRUE),
('SDI', 'CLT-050', '582878TBM/000', TRUE),
('SIGAM', 'CLT-051', '004092PAM/000', TRUE),
('SOPAL', 'CLT-052', '17601GAM/000', TRUE),
('AFH', 'CLT-053', '1515605SNM/000', TRUE),
('PREMECA', 'CLT-054', '026718AWM/000', TRUE);

-- ──────────────────────────────────────────────────────────────────────────
-- FOURNISSEURS: Insert Suppliers with Contact Information
-- ──────────────────────────────────────────────────────────────────────────

INSERT INTO fournisseurs (code, nom, contact_person, telephone, statut, actif) VALUES
('FOUR-001', 'REVELON', 'HASSAN', '26112116 / 71334599 (Fax)', 'ACTIF', TRUE),
('FOUR-002', 'TOUMED', '', '74467048', 'ACTIF', TRUE),
('FOUR-003', 'MCM', 'NOUREDINE SAMI', '94990435 / 94990436 (Fax: 71795939)', 'ACTIF', TRUE),
('FOUR-004', 'GENERAL EQUIPEMENT', '', '74469521 (Fax: 74469660)', 'ACTIF', TRUE),
('FOUR-005', 'EGM', '', '74297512', 'ACTIF', TRUE),
('FOUR-006', 'AIA Kelmoun', 'Ahmed', '54830131', 'ACTIF', TRUE),
('FOUR-007', 'LA MAISON DE QUINCAILLERIE', '', '74297512', 'ACTIF', TRUE),
('FOUR-008', 'ELECTRO SYS', '', '74229838', 'ACTIF', TRUE),
('FOUR-009', 'CMI', '', '74623076', 'ACTIF', TRUE),
('FOUR-010', 'SIM', '', '74401301', 'ACTIF', TRUE),
('FOUR-011', 'SMA', 'MOEZ', '74401876 (Fax: 74401876)', 'ACTIF', TRUE),
('FOUR-012', 'ABDJEUL TRANSPORT', 'ABDJEUL YOUSSEF', '98438816 / 2015261', 'ACTIF', TRUE),
('FOUR-013', 'CMT', '', '74681252', 'ACTIF', TRUE),
('FOUR-014', 'ABRAOUF BAKLOUTI', 'FAROUK', '98990100 / 98788785', 'ACTIF', TRUE),
('FOUR-015', 'MEIS', 'RAMI', '74227521', 'ACTIF', TRUE),
('FOUR-016', 'CARTHAGE EXPRESS', 'FATEN', '74115291', 'ACTIF', TRUE),
('FOUR-017', 'COGIC', 'MAJDI', '27200452 (Fax: 74200901)', 'ACTIF', TRUE),
('FOUR-018', 'ETB BOUCHALAA', 'KAMEL', '21413060', 'ACTIF', TRUE),
('FOUR-019', 'IOCOMETAI', 'kais', '29467722', 'ACTIF', TRUE),
('FOUR-020', 'PROSID sud', 'ZINA', '70253529', 'ACTIF', TRUE),
('FOUR-021', 'MED INDUSTRIEL', 'TAREK', '74240310', 'ACTIF', TRUE),
('FOUR-022', 'MED MARAAAOUII', 'MED MARRAAOUI', '74229575', 'ACTIF', TRUE);

-- ──────────────────────────────────────────────────────────────────────────
-- VERIFICATION: Check imported records
-- ──────────────────────────────────────────────────────────────────────────

SELECT 'Clients imported:' as status, COUNT(*) as count FROM clients WHERE actif = TRUE;
SELECT 'Fournisseurs imported:' as status, COUNT(*) as count FROM fournisseurs WHERE actif = TRUE;

