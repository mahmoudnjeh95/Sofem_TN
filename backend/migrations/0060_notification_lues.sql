-- Server-side "read" state of the derived notifications (was browser localStorage only).
-- notif_key = stable key of the derived alert (type:doc_id:title), scoped per user.
CREATE TABLE IF NOT EXISTS notification_lues (
    user_id   INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    notif_key TEXT        NOT NULL,
    lu_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, notif_key)
);
CREATE INDEX IF NOT EXISTS idx_notification_lues_lu_at ON notification_lues (lu_at);
