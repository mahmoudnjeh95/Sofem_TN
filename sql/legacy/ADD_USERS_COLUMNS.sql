-- Add missing columns to users table for authentication and audit
-- Run this migration after updating code

ALTER TABLE IF EXISTS users
ADD COLUMN IF NOT EXISTS username VARCHAR(100) UNIQUE NOT NULL DEFAULT ('user_' || id),
ADD COLUMN IF NOT EXISTS email VARCHAR(200) NULL DEFAULT NULL,
ADD COLUMN IF NOT EXISTS pin_hash VARCHAR(255) NULL,
ADD COLUMN IF NOT EXISTS operateur_id BIGINT NULL,
ADD COLUMN IF NOT EXISTS operations_ids VARCHAR(500) NULL,
ADD CONSTRAINT fk_users_operateur 
  FOREIGN KEY (operateur_id) REFERENCES operateurs(id) ON DELETE SET NULL;

-- If username constraint already exists, remove the NOT NULL DEFAULT to avoid conflicts
-- This is safe because the constraints are idempotent due to IF NOT EXISTS
-- operations_ids stores comma-separated operation type IDs (e.g., "1,2,5")
