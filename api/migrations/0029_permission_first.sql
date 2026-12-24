-- Migration number: 0029 	 2026-12-24
-- Two rules the owner set on 2026-12-24 (docs/aggregator.md): a shelter's posts are read only after it says yes, and
-- the bank accounts of a shelter claimed with just a code show only once an admin has confirmed them.

-- ---------- Reading needs the shelter's yes ----------
-- SQLite can't change a CHECK or a NOT NULL in place, so the table is rebuilt; nothing points at it.
CREATE TABLE shelter_feeds_new (
  shelter_id TEXT PRIMARY KEY REFERENCES shelters (id) ON DELETE CASCADE,
  handle     TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- the Instagram username, without the @
  -- 'no_permission': we link to the account and don't read it. 'active': the shelter said yes, its posts are read.
  -- 'removed': the shelter asked to leave; the row stays so the account can't be added again.
  status     TEXT NOT NULL DEFAULT 'no_permission' CHECK (status IN ('no_permission', 'active', 'removed')),
  note       TEXT,                                  -- for admins: who said yes, how and when
  checked_at TEXT,                                  -- null: never checked since its reading (last) started
  last_error TEXT,                                  -- why the last check failed; null when it worked
  -- Who turned the reading on: an admin with the shelter's yes, or its owner. Imported animals are listed in their name.
  added_by   TEXT REFERENCES users (id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK (added_by IS NOT NULL OR status IN ('no_permission', 'removed'))
);
-- 'paused' is gone: whoever stops the reading, starting it again takes the shelter's yes.
INSERT INTO shelter_feeds_new (shelter_id, handle, status, note, checked_at, last_error, added_by, created_at)
  SELECT shelter_id, handle, CASE status WHEN 'paused' THEN 'no_permission' ELSE status END, note, checked_at, last_error, added_by, created_at FROM shelter_feeds;
DROP TABLE shelter_feeds;
ALTER TABLE shelter_feeds_new RENAME TO shelter_feeds;
CREATE INDEX shelter_feeds_due ON shelter_feeds (status, checked_at);
-- As in 0028: these change a shelter's public page.
CREATE TRIGGER shelter_feeds_bump_insert AFTER INSERT ON shelter_feeds BEGIN UPDATE catalog_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER shelter_feeds_bump_update AFTER UPDATE OF handle, status ON shelter_feeds BEGIN UPDATE catalog_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER shelter_feeds_bump_delete AFTER DELETE ON shelter_feeds BEGIN UPDATE catalog_version SET v = v + 1 WHERE id = 1; END;

-- ---------- Bank accounts after a claim by code ----------
-- 1: the page was claimed with a code in the Instagram bio, and no admin has confirmed its accounts yet. Whoever gets
-- into an Instagram account for a minute could put a code there, so until then nobody sees where to send money.
ALTER TABLE shelters ADD COLUMN donations_held INTEGER NOT NULL DEFAULT 0 CHECK (donations_held IN (0, 1));
