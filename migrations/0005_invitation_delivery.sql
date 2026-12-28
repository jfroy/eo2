-- Provider acceptance and recipient delivery are separate. Keep attempted
-- addresses and timestamps intact for deduplication and the sending budget.
ALTER TABLE invitations ADD COLUMN message_id TEXT;
ALTER TABLE invitations ADD COLUMN delivery_status TEXT
  CHECK (delivery_status IN ('deferred','delivered','failed'));
CREATE UNIQUE INDEX invitations_message ON invitations(message_id)
  WHERE message_id IS NOT NULL;
