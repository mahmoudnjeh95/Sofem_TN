-- ════════════════════════════════════════════════════════════════════════
-- 0003 schema that used to be created lazily inside request handlers.
-- Moved from the per-route _migrate()/_run_migrations()/_ensure_table()
-- helpers (backend/routes/*). Those helpers now do nothing, so this file is
-- the only place this DDL lives. All statements are idempotent.
-- ════════════════════════════════════════════════════════════════════════

-- routes/achats/bc.py
ALTER TABLE bons_commande ADD COLUMN IF NOT EXISTS date_livraison_prevue DATE;

-- routes/clients.py
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact TEXT;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS pays VARCHAR(50) DEFAULT 'Tunisie';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS mode_reglement VARCHAR(50);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS parametres_custom JSONB DEFAULT '{}';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS alerte_paiement BOOLEAN DEFAULT FALSE;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS alerte_paiement_motif TEXT;
CREATE TABLE IF NOT EXISTS client_files (
    id            SERIAL PRIMARY KEY,
    client_id     INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    filename      TEXT    NOT NULL,
    content_type  TEXT    NOT NULL DEFAULT 'application/octet-stream',
    file_data     TEXT    NOT NULL,
    file_size     INTEGER DEFAULT 0,
    uploaded_at   TIMESTAMP DEFAULT NOW()
);

-- routes/fournisseurs.py
ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS mode_reglement VARCHAR(50);
ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS parametres_custom JSONB DEFAULT '{}';
CREATE TABLE IF NOT EXISTS fournisseur_files (
    id               SERIAL PRIMARY KEY,
    fournisseur_id   INTEGER NOT NULL REFERENCES fournisseurs(id) ON DELETE CASCADE,
    filename         TEXT    NOT NULL,
    content_type     TEXT    NOT NULL DEFAULT 'application/octet-stream',
    file_data        TEXT    NOT NULL,
    file_size        INTEGER DEFAULT 0,
    uploaded_at      TIMESTAMP DEFAULT NOW()
);

-- routes/produits/produits.py
-- Standardise on 'unite' (French, like materiaux). Older deployments had an
-- English 'unit' column: rename it, otherwise create 'unite'.
ALTER TABLE produits ADD COLUMN IF NOT EXISTS famille VARCHAR(100);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'produits' AND column_name = 'unit')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_name = 'produits' AND column_name = 'unite') THEN
    ALTER TABLE produits RENAME COLUMN unit TO unite;
  END IF;
END $$;
ALTER TABLE produits ADD COLUMN IF NOT EXISTS unite VARCHAR(50) DEFAULT 'pcs';

-- routes/of/of.py (OF supporting documents)
CREATE TABLE IF NOT EXISTS of_documents (
    id           SERIAL PRIMARY KEY,
    of_id        INTEGER NOT NULL REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
    filename     TEXT    NOT NULL,
    content_type TEXT    NOT NULL DEFAULT 'application/octet-stream',
    file_data    TEXT    NOT NULL,
    file_size    INTEGER DEFAULT 0,
    uploaded_by  TEXT,
    uploaded_at  TIMESTAMP DEFAULT NOW()
);

-- routes/planification.py
ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS type VARCHAR(20) DEFAULT 'PRODUCTION';
ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS titre VARCHAR(255);
ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS priorite VARCHAR(10) DEFAULT 'NORMALE';
ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS progression INT DEFAULT 0;
ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS maintenance_id INT;
ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS bl_id INT;
ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS bc_id INT;

-- routes/shifts.py (operator presence)
CREATE TABLE IF NOT EXISTS shifts (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER REFERENCES users(id),
    date        DATE    NOT NULL DEFAULT CURRENT_DATE,
    start_time  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    end_time    TIMESTAMPTZ,
    last_ping   TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, date)
);
