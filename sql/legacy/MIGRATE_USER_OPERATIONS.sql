-- Add operations_ids column to users table
-- Stores comma-separated IDs of operation types assigned to operator users
-- Usage: operations_ids = '1,3,5' means user can perform operations with type IDs 1, 3, and 5

ALTER TABLE IF EXISTS users
ADD COLUMN IF NOT EXISTS operations_ids VARCHAR(500) NULL;

-- Optional: Create index for faster queries (if querying by operations)
-- CREATE INDEX IF NOT EXISTS idx_users_operations_ids ON users USING GIN(string_to_array(operations_ids, ','));

-- Example verification query:
-- SELECT id, username, prenom, nom, role, operateur_id, operations_ids 
-- FROM users 
-- WHERE role = 'OPERATOR' AND operateur_id IS NOT NULL;
