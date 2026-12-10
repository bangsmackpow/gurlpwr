-- Watch rules need to distinguish girls/boys and high-school/middle-school entries,
-- plus an approximate weight for cases like Lydia at ~170 lb.

ALTER TABLE watch_wrestlers ADD COLUMN gender TEXT;
ALTER TABLE watch_wrestlers ADD COLUMN level TEXT;
ALTER TABLE watch_wrestlers ADD COLUMN weight TEXT;
