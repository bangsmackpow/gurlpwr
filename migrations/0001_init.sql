-- gurlpwr server state. Favorites stay local, but watch rules and push subscriptions
-- need to exist where the cron Worker can see them.

CREATE TABLE IF NOT EXISTS households (
  key_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS favorites (
  key_hash TEXT NOT NULL,
  follow_key TEXT NOT NULL,
  person_key TEXT NOT NULL,
  name TEXT NOT NULL,
  team TEXT,
  tournament_type TEXT NOT NULL,
  tournament_id TEXT NOT NULL,
  tournament_name TEXT,
  event_start_date TEXT,
  wrestler_id TEXT,
  weight_class TEXT,
  division TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (key_hash, follow_key)
);

CREATE INDEX IF NOT EXISTS idx_favorites_person
  ON favorites (key_hash, person_key);

CREATE TABLE IF NOT EXISTS watch_teams (
  key_hash TEXT NOT NULL,
  team_key TEXT NOT NULL,
  name TEXT NOT NULL,
  state TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (key_hash, team_key)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_hash TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_household
  ON push_subscriptions (key_hash);

CREATE TABLE IF NOT EXISTS discovered_events (
  key_hash TEXT NOT NULL,
  event_key TEXT NOT NULL,
  tournament_type TEXT NOT NULL,
  tournament_id TEXT NOT NULL,
  name TEXT NOT NULL,
  start_date TEXT,
  end_date TEXT,
  venue_city TEXT,
  venue_state TEXT,
  source TEXT,
  first_seen_at TEXT NOT NULL,
  last_scanned_at TEXT,
  PRIMARY KEY (key_hash, event_key)
);

CREATE TABLE IF NOT EXISTS wrestler_state (
  key_hash TEXT NOT NULL,
  person_key TEXT NOT NULL,
  event_key TEXT NOT NULL,
  next_label TEXT,
  next_status TEXT,
  last_result TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (key_hash, person_key, event_key)
);

CREATE TABLE IF NOT EXISTS notifications (
  key_hash TEXT NOT NULL,
  notification_key TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (key_hash, notification_key)
);
