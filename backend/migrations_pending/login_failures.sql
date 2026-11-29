-- Login brute-force counters shared by all workers (backend/rate_limit.py).
-- rate_limit.py runs the same statements lazily and idempotently on first use; this file
-- is for the migrations folder so the schema is also applied explicitly. Safe to re-run.
CREATE TABLE IF NOT EXISTS login_failures (
    id         bigserial PRIMARY KEY,
    bucket     text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS login_failures_bucket_created_idx
    ON login_failures (bucket, created_at);
