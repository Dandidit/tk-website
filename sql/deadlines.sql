-- Deadlines on top of events. Run once.
BEGIN;
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_type_check;
ALTER TABLE events ADD CONSTRAINT events_type_check CHECK (type IN ('bookkeeping','appointment','adhoc','reminder','deadline'));
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_repeat_check;
ALTER TABLE events ADD CONSTRAINT events_repeat_check CHECK (repeat IN ('weekly','monthly','bimonthly','yearly'));
ALTER TABLE events ADD COLUMN IF NOT EXISTS service text;
ALTER TABLE events ADD COLUMN IF NOT EXISTS done_at timestamptz;
ALTER TABLE events ADD COLUMN IF NOT EXISTS done_by uuid REFERENCES neon_auth."user"(id);
COMMIT;
