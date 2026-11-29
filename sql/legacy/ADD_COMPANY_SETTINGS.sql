-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES — Add Company Information Settings
-- These parameters are used in PDF footers (fiches, BLs, BCs, etc.)
-- ════════════════════════════════════════════════════════════════════════════════

-- Insert company information settings if they don't exist
INSERT INTO settings (cle, valeur, type, groupe, label, description) VALUES
    ('societe_nom', 'SOFEM INDUSTRIES', 'string', 'Informations Société', 'Company Name', 'Official company name displayed in PDFs'),
    ('societe_adresse', '123 Rue de l''Industrie', 'string', 'Informations Société', 'Address', 'Company street address'),
    ('societe_ville', 'Sfax', 'string', 'Informations Société', 'City', 'Company city'),
    ('societe_telephone', '+216 74 469 181', 'string', 'Informations Société', 'Phone Number', 'Main company phone number'),
    ('societe_email', 'contact@sofem-tn.com', 'string', 'Informations Société', 'Email Address', 'Company email for customer correspondence'),
    ('societe_website', 'sofem-tn.com', 'string', 'Informations Société', 'Website', 'Company website URL'),
    ('societe_mf', '000000000/A/M/000', 'string', 'Informations Société', 'Matricule Fiscal (Tax Number)', 'Tax identification number (MF)')
ON CONFLICT (cle) DO NOTHING;

-- Verification: Check if settings were created
SELECT cle, valeur, groupe 
FROM settings 
WHERE groupe = 'Informations Société' 
ORDER BY cle;

-- ════════════════════════════════════════════════════════════════════════════════
-- Workflow Automation Settings
-- ════════════════════════════════════════════════════════════════════════════════

-- Insert workflow automation settings
INSERT INTO settings (cle, valeur, type, groupe, label, description) VALUES
    ('cq_auto_creation', 'false', 'boolean', 'workflow', 'Auto-create quality tickets', 'Automatically create quality control ticket (CQ) when OF is marked as COMPLETED')
ON CONFLICT (cle) DO NOTHING;
