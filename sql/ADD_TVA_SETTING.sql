-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES — Add TVA Percentage Setting
-- Allows dynamic configuration of TVA (Tax) percentage used in all calculations
-- ════════════════════════════════════════════════════════════════════════════════

-- Insert TVA percentage setting if it doesn't exist
INSERT INTO settings (cle, valeur, type, groupe, label, description) VALUES
    ('tva_pourcentage', '19', 'number', 'Fiscalité', 'TVA Pourcentage', 'Standard VAT/TVA rate percentage (default 19%)')
ON CONFLICT (cle) DO NOTHING;

-- Verification: Check if setting was created
SELECT cle, valeur, groupe, type 
FROM settings 
WHERE cle = 'tva_pourcentage';
