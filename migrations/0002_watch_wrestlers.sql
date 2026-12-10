-- Watch a wrestler before they appear in a released event entry list.
-- Favorites stay event-specific; watch_wrestlers are name/team rules for discovery.

CREATE TABLE IF NOT EXISTS watch_wrestlers (
  key_hash TEXT NOT NULL,
  person_key TEXT NOT NULL,
  name TEXT NOT NULL,
  team TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (key_hash, person_key)
);
