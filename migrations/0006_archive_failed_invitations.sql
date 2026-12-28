-- Hidden attempts still count toward the send budget and block duplicate mail.
ALTER TABLE invitations ADD COLUMN archived_at INTEGER
  CHECK (archived_at IS NULL OR (delivery_status IS 'failed' AND state IN ('sent','check')));
