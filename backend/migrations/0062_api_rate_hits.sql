-- rollback: DROP TABLE api_rate_hits (heavy-endpoint limits then fail open).
-- Per-user request counters for the heavy endpoints (PDF, OCR, import, analytics, exports):
-- see backend/heavy_limits.py. One row per (bucket, minute); shared by all workers and instances.
CREATE TABLE IF NOT EXISTS api_rate_hits (
    bucket       TEXT        NOT NULL,          -- '<category>:<user id>'
    window_start TIMESTAMPTZ NOT NULL,          -- start of the minute (database clock)
    n            INTEGER     NOT NULL DEFAULT 0,
    PRIMARY KEY (bucket, window_start)
);
CREATE INDEX IF NOT EXISTS idx_api_rate_hits_window ON api_rate_hits (window_start);
