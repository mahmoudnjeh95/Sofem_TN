-- rollback: DROP TABLE jobs once no queued job is wanted (queued e-mails would be lost); stop the worker first with JOBS_WORKER=off.
-- Background job queue (backend/jobs.py). The queue is PostgreSQL itself: workers claim rows with
-- FOR UPDATE SKIP LOCKED, so several workers and instances never run the same job twice at once.
--   queued    waiting for run_at
--   running   claimed; locked_until is the lease: past it, another worker may take the job over
--   done      finished (payload fields listed by the handler as secret/bulky are removed)
--   failed    gave up (attempts exhausted or a permanent error): visible to an administrator, can be retried
--   cancelled stopped by an administrator
CREATE TABLE IF NOT EXISTS jobs (
    id           BIGSERIAL PRIMARY KEY,
    type         TEXT        NOT NULL,
    payload      JSONB       NOT NULL DEFAULT '{}'::jsonb,
    status       TEXT        NOT NULL DEFAULT 'queued',
    attempts     INTEGER     NOT NULL DEFAULT 0,
    max_attempts INTEGER     NOT NULL DEFAULT 5,
    run_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    locked_until TIMESTAMPTZ,
    locked_by    TEXT,
    last_error   TEXT,
    result       JSONB,
    created_by   INTEGER,
    request_id   TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_jobs_claim  ON jobs (status, run_at);
CREATE INDEX IF NOT EXISTS idx_jobs_type   ON jobs (type, status);
