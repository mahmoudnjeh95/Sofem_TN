-- rollback: DROP TABLE auth_state (workers then fall back to the per-process cache expiry).
-- One shared counter that says "some account's role / status / operator link changed" (backend/auth.py).
-- Every web worker caches each account for a few seconds; changing an account bumps this number, and each
-- worker reads it at most once a second, dropping its cache when it moved: a deactivation or role change
-- reaches every worker in about a second instead of after the cache's full lifetime.
CREATE TABLE IF NOT EXISTS auth_state (
    id    INTEGER PRIMARY KEY CHECK (id = 1),
    epoch BIGINT  NOT NULL DEFAULT 0
);
INSERT INTO auth_state (id, epoch) VALUES (1, 0) ON CONFLICT (id) DO NOTHING;
