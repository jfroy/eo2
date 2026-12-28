-- Only drafts can be deleted. Retain every attempted address for deduplication
-- and the rolling budget, even if the email provider returned an error.
CREATE TABLE IF NOT EXISTS invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'draft'
    CHECK (state IN ('draft','queued','sending','sent','check')),
  queued_at INTEGER,
  attempted_at INTEGER,
  sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS invitations_queue ON invitations(state,queued_at,id);
CREATE INDEX IF NOT EXISTS invitations_budget ON invitations(attempted_at);
