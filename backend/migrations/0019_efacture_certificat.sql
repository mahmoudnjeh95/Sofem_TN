-- E-Facture: the certificate that signs TEIF files (XAdES), imported by an administrator in Paramètres.
-- One row at most. The PKCS#12 file and its password are encrypted (AES-GCM, key derived from the
-- server's SECRET_KEY): neither is ever returned by the API.
CREATE TABLE IF NOT EXISTS efacture_certificat (
    id              INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    p12_chiffre     BYTEA NOT NULL,
    mdp_chiffre     BYTEA NOT NULL,
    role_signataire VARCHAR(100) NOT NULL DEFAULT 'CEO',
    titulaire       VARCHAR(255),
    emetteur        VARCHAR(255),
    numero_serie    VARCHAR(100),
    valide_du       TIMESTAMP,
    valide_au       TIMESTAMP,
    empreinte       VARCHAR(100),
    importe_le      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    importe_par     INTEGER
);
