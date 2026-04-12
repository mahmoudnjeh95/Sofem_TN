-- ============================================================
-- SOFEM MES v13.0 — BR Quantité Commandée Tracking
-- Track expected quantity vs actual received for partial receptions
-- PostgreSQL 14 syntax
-- SMARTMOVE · Mahmoud Njeh
-- ============================================================

-- ── BR_LIGNES: Add quantite_commandee column ────────────────────
-- Tracks the originally ordered/expected quantity for each BR line
-- Enables proper tracking of partial receptions
-- When Quantité reçue < Quantité commandée, a new BR is created for remainder
-- with quantite_commandee = remaining_quantity, quantite_recue = 0 (awaiting receipt)

ALTER TABLE br_lignes 
ADD COLUMN IF NOT EXISTS quantite_commandee DECIMAL(10,2) 
  COMMENT 'Original ordered quantity for this BR line (expected to receive)';

-- ── BACKFILL: Set quantite_commandee from bc_lignes for existing BR lines ────
-- For existing BRs, the quantite_commandee should match what was ordered
UPDATE br_lignes brl
SET quantite_commandee = (
    SELECT bcl.quantite 
    FROM bc_lignes bcl
    WHERE bcl.id = brl.bc_ligne_id
)
WHERE brl.quantite_commandee IS NULL;

-- ── CONSTRAINT: Ensure quantite_commandee is never null ────────────
ALTER TABLE br_lignes 
MODIFY COLUMN quantite_commandee DECIMAL(10,2) NOT NULL 
  COMMENT 'Original ordered quantity for this BR line (expected to receive)';

-- ── INDEX: Speed up partial reception queries ────────────
ALTER TABLE br_lignes 
ADD INDEX IF NOT EXISTS idx_br_quantities (br_id, quantite_commandee, quantite_recue);

-- ============================================================
-- REFERENCE: Partial Reception Logic
-- ============================================================
-- When confirming reception:
-- 1. If Quantité reçue < Quantité commandée:
--    - Mark current BR status = 'PARTIEL'
--    - Create new BR with status = 'EN_ATTENTE'
--    - New BR line: quantite_commandee = remaining_qty, quantite_recue = 0
--    - BC status = 'RECU_PARTIEL'
--
-- 2. When receiving the remaining quantity:
--    - New BR status = 'COMPLET'
--    - quantite_recue = remaining_qty
--    - BC status = 'RECU'
--    - DA status = 'RECEIVED'
-- ============================================================
