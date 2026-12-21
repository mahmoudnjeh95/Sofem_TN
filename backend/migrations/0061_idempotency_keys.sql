-- rollback: DROP TABLE idempotency_keys (the app then simply stops de-duplicating retries; the middleware tolerates a missing table).
-- Idempotency-Key support for POST /api/* (see backend/idempotency.py).
-- One row per (user, key). state = 'pending' while the first request runs, 'done' once its response is stored.
-- Rows are replayed for the same key + same request, pruned after 48 h by the middleware.
CREATE TABLE IF NOT EXISTS idempotency_keys (
    user_id         INTEGER     NOT NULL,
    idem_key        TEXT        NOT NULL,
    method          TEXT        NOT NULL,
    path            TEXT        NOT NULL,
    request_hash    TEXT        NOT NULL,
    state           TEXT        NOT NULL DEFAULT 'pending',
    response_status INTEGER,
    response_type   TEXT,
    response_body   BYTEA,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, idem_key)
);
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created_at ON idempotency_keys (created_at);
