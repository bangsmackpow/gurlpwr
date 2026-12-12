-- Scans used to rebuild the full bundle (results for every weight, brackets,
-- mat assignments) for each tracked event on every run. Remember when an event
-- was last checked so quiet events can be visited less often and live ones keep
-- their current cadence.

CREATE TABLE IF NOT EXISTS event_checks (
  key_hash TEXT NOT NULL,
  event_key TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  PRIMARY KEY (key_hash, event_key)
);

CREATE INDEX IF NOT EXISTS idx_event_checks_checked_at
  ON event_checks (checked_at);
