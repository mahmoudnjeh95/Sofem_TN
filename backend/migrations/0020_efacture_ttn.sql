-- E-Facture: direct sending to TTN (El Fatoora web service EfactService: saveEfact / consultEfact).
-- Connection set by an administrator in Paramètres; the password is encrypted (AES-GCM, key from SECRET_KEY).
CREATE TABLE IF NOT EXISTS efacture_ttn (
    id             INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    environnement  VARCHAR(20)  NOT NULL DEFAULT 'TEST',
    url            VARCHAR(300) NOT NULL,
    login          VARCHAR(100) NOT NULL,
    mdp_chiffre    BYTEA        NOT NULL,
    matricule      VARCHAR(20),
    modifie_le     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    modifie_par    INTEGER
);

-- What TTN said about each document sent: DEPOSEE (received, being processed), ACCEPTEE (TTN
-- reference received), REJETEE (TTN's reasons), ERREUR (not received: connection, credentials…).
ALTER TABLE factures ADD COLUMN IF NOT EXISTS efacture_ttn_statut   VARCHAR(20);
ALTER TABLE factures ADD COLUMN IF NOT EXISTS efacture_ttn_message  TEXT;
ALTER TABLE factures ADD COLUMN IF NOT EXISTS efacture_ttn_id       VARCHAR(50);
ALTER TABLE factures ADD COLUMN IF NOT EXISTS efacture_ttn_envoye_at TIMESTAMP;
ALTER TABLE factures ADD COLUMN IF NOT EXISTS efacture_ttn_maj_at   TIMESTAMP;
ALTER TABLE factures ADD COLUMN IF NOT EXISTS efacture_ttn_xml      TEXT;
ALTER TABLE avoirs   ADD COLUMN IF NOT EXISTS efacture_ttn_statut   VARCHAR(20);
ALTER TABLE avoirs   ADD COLUMN IF NOT EXISTS efacture_ttn_message  TEXT;
ALTER TABLE avoirs   ADD COLUMN IF NOT EXISTS efacture_ttn_id       VARCHAR(50);
ALTER TABLE avoirs   ADD COLUMN IF NOT EXISTS efacture_ttn_envoye_at TIMESTAMP;
ALTER TABLE avoirs   ADD COLUMN IF NOT EXISTS efacture_ttn_maj_at   TIMESTAMP;
ALTER TABLE avoirs   ADD COLUMN IF NOT EXISTS efacture_ttn_xml      TEXT;
