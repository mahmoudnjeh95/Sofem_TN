-- ── TRÉSORERIE TABLES ──────────────────────────────────

-- 1. CHEQUES TABLE
CREATE TABLE IF NOT EXISTS cheques (
    id SERIAL PRIMARY KEY,
    numero VARCHAR(50) NOT NULL UNIQUE,
    banque VARCHAR(255),
    montant DECIMAL(15, 3) NOT NULL,
    devise VARCHAR(10) DEFAULT 'TND',
    client_id INTEGER REFERENCES clients(id),
    account_number VARCHAR(50),
    date_recu DATE NOT NULL,
    date_soumis DATE,
    date_encaisse DATE,
    reference_banque VARCHAR(50),
    statut VARCHAR(50) DEFAULT 'RECU', -- RECU, A_SOUMETTRE, SOUMIS, ENCAISSE, REFUSE, ANNULE
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. LETTRES DE CHANGE TABLE (Bills of Exchange)
CREATE TABLE IF NOT EXISTS lettres_change (
    id SERIAL PRIMARY KEY,
    numero VARCHAR(50) NOT NULL UNIQUE,
    order_numero VARCHAR(50),
    montant DECIMAL(15, 3) NOT NULL,
    devise VARCHAR(10) DEFAULT 'TND',
    banque VARCHAR(255),
    fournisseur_id INTEGER REFERENCES fournisseurs(id),
    client_id INTEGER REFERENCES clients(id),
    destination_type VARCHAR(20) DEFAULT 'BANK', -- BANK or SUPPLIER
    destination_name VARCHAR(255), -- Supplier name when destination_type = SUPPLIER
    date_recu DATE NOT NULL,
    date_soumis DATE,
    date_encaisse DATE,
    reference_banque VARCHAR(50),
    statut VARCHAR(50) DEFAULT 'RECU', -- RECU, A_SOUMETTRE, SOUMIS, ENCAISSE, REFUSE, ANNULE
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. BATCH SOUMISSION TABLE (Submission batches to bank)
CREATE TABLE IF NOT EXISTS batch_soumissions (
    id SERIAL PRIMARY KEY,
    numero VARCHAR(50) NOT NULL UNIQUE,
    date_soumis DATE NOT NULL,
    montant_total DECIMAL(15, 3) NOT NULL,
    devise VARCHAR(10) DEFAULT 'TND',
    statut VARCHAR(50) DEFAULT 'PLANIFIE', -- PLANIFIE, SOUMIS, CONFIRME, ENCAISSE
    reference_banque VARCHAR(50),
    notes TEXT,
    created_by INTEGER REFERENCES users(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. BATCH ITEMS TABLE (Cheques and Bills in batch)
CREATE TABLE IF NOT EXISTS batch_items (
    id SERIAL PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES batch_soumissions(id) ON DELETE CASCADE,
    item_type VARCHAR(50), -- 'CHEQUE' or 'LETTRE_CHANGE'
    cheque_id INTEGER REFERENCES cheques(id) ON DELETE SET NULL,
    lettre_id INTEGER REFERENCES lettres_change(id) ON DELETE SET NULL,
    montant DECIMAL(15, 3),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 5. TRESORERIE CONFIGURATION TABLE
CREATE TABLE IF NOT EXISTS tresorerie_config (
    id SERIAL PRIMARY KEY,
    jours_avant_soumission INTEGER DEFAULT 3,
    jours_avant_encaissement INTEGER DEFAULT 7,
    email_notification BOOLEAN DEFAULT true,
    app_notification BOOLEAN DEFAULT true,
    notification_roles VARCHAR(255) DEFAULT 'FINANCE,ADMIN', -- comma-separated
    devise_principale VARCHAR(10) DEFAULT 'TND',
    date_rappel_jour INTEGER DEFAULT 5, -- Day of week for reminder (1=Monday, 7=Sunday)
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 6. NOTIFICATIONS TABLE
CREATE TABLE IF NOT EXISTS tresorerie_notifications (
    id SERIAL PRIMARY KEY,
    type VARCHAR(50), -- RAPPEL_SOUMISSION, RAPPEL_ENCAISSEMENT, BATCH_SOUMIS, etc.
    titre VARCHAR(255),
    message TEXT,
    user_id INTEGER REFERENCES users(id),
    cheque_id INTEGER REFERENCES cheques(id),
    lettre_id INTEGER REFERENCES lettres_change(id),
    batch_id INTEGER REFERENCES batch_soumissions(id),
    lu BOOLEAN DEFAULT false,
    date_envoi TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    date_lecture TIMESTAMP
);

-- 7. DOCUMENT ATTACHMENTS TABLE (for cheque/bill scans)
CREATE TABLE IF NOT EXISTS tresorerie_documents (
    id SERIAL PRIMARY KEY,
    item_type VARCHAR(50), -- 'CHEQUE' or 'LETTRE_CHANGE'
    item_id INTEGER, -- cheque_id or lettre_id
    file_path VARCHAR(500),
    file_name VARCHAR(255),
    file_type VARCHAR(50),
    extracted_data JSONB, -- Extracted OCR data (numero, montant, date, etc.)
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create indexes for performance
CREATE INDEX idx_cheques_statut ON cheques(statut);
CREATE INDEX idx_cheques_date_recu ON cheques(date_recu);
CREATE INDEX idx_cheques_date_soumis ON cheques(date_soumis);
CREATE INDEX idx_cheques_client_id ON cheques(client_id);

CREATE INDEX idx_lettres_statut ON lettres_change(statut);
CREATE INDEX idx_lettres_date_recu ON lettres_change(date_recu);
CREATE INDEX idx_lettres_fournisseur_id ON lettres_change(fournisseur_id);

CREATE INDEX idx_batch_statut ON batch_soumissions(statut);
CREATE INDEX idx_batch_date ON batch_soumissions(date_soumis);

CREATE INDEX idx_notifications_user ON tresorerie_notifications(user_id);
CREATE INDEX idx_notifications_lu ON tresorerie_notifications(lu);

-- Insert default config
INSERT INTO tresorerie_config (id, jours_avant_soumission, jours_avant_encaissement, email_notification, app_notification, notification_roles)
VALUES (1, 3, 7, true, true, 'FINANCE,ADMIN')
ON CONFLICT DO NOTHING;
