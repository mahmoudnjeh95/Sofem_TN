-- Last number handed out per document series (prefix + year).
-- temp_numero() used MAX(existing)+1, so deleting the last quote or order gave its
-- number again to the next one (a number the customer may already hold). The counter
-- only moves forward; MAX(existing) is still read so existing data stays consistent.
CREATE TABLE IF NOT EXISTS doc_sequences (
    prefix   VARCHAR(20) NOT NULL,
    annee    INTEGER     NOT NULL,
    dernier  INTEGER     NOT NULL DEFAULT 0,
    PRIMARY KEY (prefix, annee)
);
