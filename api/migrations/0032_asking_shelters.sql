-- Migration number: 0032 	 2026-12-25
-- Asking each shelter for its yes (docs/aggregator.md). It happens in Instagram's own chat, which no app can start,
-- so the app keeps the message, and what became of it.
ALTER TABLE shelter_feeds ADD COLUMN message TEXT;      -- the first message to the shelter; null: the app's own wording
ALTER TABLE shelter_feeds ADD COLUMN wrote_at TEXT;     -- when an admin opened its chat to send it; null: not yet
ALTER TABLE shelter_feeds ADD COLUMN declined_at TEXT;  -- when it last said no or took its yes back: nobody writes to it again
