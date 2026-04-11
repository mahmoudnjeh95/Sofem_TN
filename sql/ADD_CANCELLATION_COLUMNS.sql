-- ========================================
-- Migration: Add cancellation tracking columns
-- ========================================

-- Add cancellation columns to bons_livraison
ALTER TABLE IF EXISTS bons_livraison
ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

-- Add cancellation columns to demandes_achat
ALTER TABLE IF EXISTS demandes_achat
ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

-- Add cancellation columns to bons_commande
ALTER TABLE IF EXISTS bons_commande
ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

-- Add cancellation columns to planning_production
ALTER TABLE IF EXISTS planning_production
ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

-- Log migration
SELECT 'Cancellation tracking columns added' as migration_result;
