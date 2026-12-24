-- The bank movement that paid a filed monthly return or a CNSS quarter, so that nobody pays or records it twice.
-- rollback: none, additive (the previous release ignores the table)
CREATE TABLE IF NOT EXISTS paiements_fiscaux (
    id           SERIAL PRIMARY KEY,
    code         VARCHAR(20) NOT NULL,        -- DECLARATION (periode 2026-11) or CNSS (periode 2026-T4)
    periode      VARCHAR(7) NOT NULL,
    mouvement_id BIGINT NOT NULL,             -- mouvements_tresorerie; a reversed movement no longer counts as a payment
    created_by   BIGINT,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_paiements_fiscaux_periode ON paiements_fiscaux(code, periode);
