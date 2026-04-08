-- ════════════════════════════════════════════════════════════════════════════════
-- SOFEM MES v10.0 — Operation Types Reference Table
-- Catalog of standard operations that can be performed in manufacturing
-- ════════════════════════════════════════════════════════════════════════════════

-- ─ Operation Types Catalog ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS operation_types (
    id              SERIAL PRIMARY KEY,
    nom             VARCHAR(100) NOT NULL UNIQUE,         -- Operation name (e.g., "Usinage", "Assemblage")
    description     TEXT,                                 -- Detailed description
    ordre           INT DEFAULT 0,                        -- Display order
    actif           BOOLEAN DEFAULT TRUE,                 -- Is active for new operations
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ─ Indexes for Operation Types ────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_operation_types_nom ON operation_types(nom);
CREATE INDEX IF NOT EXISTS idx_operation_types_ordre ON operation_types(ordre);
CREATE INDEX IF NOT EXISTS idx_operation_types_actif ON operation_types(actif);

-- ─ Default Operation Types ───────────────────────────────────────────────────
-- Insert standard operations if they don't exist
INSERT INTO operation_types (nom, description, ordre, actif) VALUES
    ('Usinage', 'Machining operations (turning, milling, drilling)', 10, TRUE),
    ('Assemblage', 'Assembly of components together', 20, TRUE),
    ('Soudage', 'Welding operations', 30, TRUE),
    ('Peinture', 'Painting and coating', 40, TRUE),
    ('Contrôle', 'Quality inspection and testing', 50, TRUE),
    ('Emballage', 'Packaging operations', 60, TRUE),
    ('Transport', 'Internal transport/logistics', 70, TRUE),
    ('Maintenance', 'Machine maintenance and setup', 80, TRUE),
    ('Programmation', 'CNC/Software programming (AutoCAD, CAM)', 5, TRUE),
    ('Découpe', 'Cutting operations', 15, TRUE),
    ('Calibrage', 'Calibration and measurement', 55, TRUE),
    ('Gravure', 'Engraving/marking operations', 35, TRUE)
ON CONFLICT (nom) DO NOTHING;  -- Don't duplicate if entries already exist
