-- Why a purchase request was rejected, shown to the person who asked.
-- rollback: ALTER TABLE demandes_achat DROP COLUMN motif_refus;
ALTER TABLE demandes_achat ADD COLUMN IF NOT EXISTS motif_refus TEXT;
