-- Migration number: 0028 	 2026-12-24
-- Animals from shelters' own Instagram posts (docs/aggregator.md). Shelters don't want to post twice, so the
-- app reads what they already publish. A shelter that never signed up gets a page marked 'unclaimed'.

-- ---------- What a caption may not say ----------
-- Sex, size and energy become optional: an imported animal shows what its post says and nothing else. SQLite
-- can't relax a column in place, and rebuilding `pets` would cascade into its photos and requests, so each
-- column is copied to a new one that takes its name.
ALTER TABLE pets ADD COLUMN sex_new TEXT CHECK (sex_new IN ('hembra', 'macho'));
ALTER TABLE pets ADD COLUMN size_new TEXT CHECK (size_new IN ('pequeno', 'mediano', 'grande'));
ALTER TABLE pets ADD COLUMN energy_new TEXT CHECK (energy_new IN ('tranquila', 'media', 'alta'));
UPDATE pets SET sex_new = sex, size_new = size, energy_new = energy;
ALTER TABLE pets DROP COLUMN sex;
ALTER TABLE pets DROP COLUMN size;
ALTER TABLE pets DROP COLUMN energy;
ALTER TABLE pets RENAME COLUMN sex_new TO sex;
ALTER TABLE pets RENAME COLUMN size_new TO size;
ALTER TABLE pets RENAME COLUMN energy_new TO energy;

-- The post an imported animal came from, and its date. Null for animals listed by hand. For an imported one,
-- place_id is where the animal is (its post may name a place), and vaccinated, sterilized or dewormed = 0
-- means the post doesn't mention it.
ALTER TABLE pets ADD COLUMN source_url TEXT;
ALTER TABLE pets ADD COLUMN source_at TEXT;

-- ---------- Unclaimed shelters ----------
-- 'unclaimed': created from its Instagram account, nobody from the shelter has claimed it yet. Its animals
-- show; everything that needs a verified shelter (donations, help cases, lost and found, requests) stays off.
ALTER TABLE shelters ADD COLUMN status_new TEXT NOT NULL DEFAULT 'pending'
  CHECK (status_new IN ('pending', 'verified', 'rejected', 'suspended', 'unclaimed'));
UPDATE shelters SET status_new = status;
ALTER TABLE shelters DROP COLUMN status;
ALTER TABLE shelters RENAME COLUMN status_new TO status;

-- ---------- The accounts we read ----------
CREATE TABLE shelter_feeds (
  shelter_id TEXT PRIMARY KEY REFERENCES shelters (id) ON DELETE CASCADE,
  handle     TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- the Instagram username, without the @
  -- 'paused': stop reading, keep what's published. 'removed': the shelter asked to leave; the row stays so the
  -- account can't be added again.
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'removed')),
  note       TEXT,                                  -- for admins, e.g. who gave permission and when
  checked_at TEXT,                                  -- null: never checked
  last_error TEXT,                                  -- why the last check failed; null when it worked
  added_by   TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX shelter_feeds_due ON shelter_feeds (status, checked_at);

-- ---------- The posts, and what became of each ----------
CREATE TABLE feed_posts (
  id           TEXT PRIMARY KEY,                    -- Instagram's id for the post
  shelter_id   TEXT NOT NULL REFERENCES shelters (id) ON DELETE CASCADE,
  url          TEXT NOT NULL,
  posted_at    TEXT NOT NULL,
  caption      TEXT,                                -- only while the post waits to be read or reviewed
  caption_hash TEXT NOT NULL,                       -- to notice an edit ("ADOPTADA")
  media        TEXT,                                -- JSON array of image links, only until read (they expire)
  -- 'new' waits to be read; 'review' has a draft listing waiting for a person; 'ended' was listed and isn't now.
  state        TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'published', 'review', 'ignored', 'ended')),
  reason       TEXT,                                -- why it needs review or was ignored
  pet_id       TEXT REFERENCES pets (id) ON DELETE SET NULL,
  attempts     INTEGER NOT NULL DEFAULT 0,          -- failed tries at reading it
  read_at      TEXT,                                -- when it was read, for the daily limit
  missing_at   TEXT,                                -- first check that didn't find it in the account; it's gone after two in a row
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX feed_posts_state ON feed_posts (state, created_at);
CREATE INDEX feed_posts_shelter ON feed_posts (shelter_id, posted_at);
CREATE INDEX feed_posts_pet ON feed_posts (pet_id);
CREATE INDEX feed_posts_read ON feed_posts (read_at);

-- ---------- "¿Es tu refugio? Reclámalo" ----------
CREATE TABLE shelter_claims (
  id            TEXT PRIMARY KEY,
  shelter_id    TEXT NOT NULL REFERENCES shelters (id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code          TEXT NOT NULL,                      -- goes in the Instagram bio for a moment, to prove it's theirs
  -- 'open': waiting for the code; 'review': an admin decides instead.
  status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'review', 'approved', 'declined')),
  phone         TEXT,                               -- for a review, E.164
  about         TEXT,
  checks        INTEGER NOT NULL DEFAULT 0,         -- tries at finding the code on checks_day
  checks_day    TEXT,                               -- YYYY-MM-DD, UTC
  decision_note TEXT,                               -- the person reads it
  decided_by    TEXT REFERENCES users (id),         -- null when the code proved it
  decided_at    TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE UNIQUE INDEX shelter_claims_one_open ON shelter_claims (shelter_id, user_id) WHERE status IN ('open', 'review');
CREATE INDEX shelter_claims_user ON shelter_claims (user_id, created_at);
CREATE INDEX shelter_claims_status ON shelter_claims (status, created_at);

-- ---------- Public pages ----------
-- A shelter's page shows its Instagram handle, so adding, pausing or removing a feed clears the cached pages like any
-- change to shelters (0006). Checking a feed (checked_at) changes often and isn't worth that: it isn't listed here.
CREATE TRIGGER shelter_feeds_bump_insert AFTER INSERT ON shelter_feeds BEGIN UPDATE catalog_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER shelter_feeds_bump_update AFTER UPDATE OF handle, status ON shelter_feeds BEGIN UPDATE catalog_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER shelter_feeds_bump_delete AFTER DELETE ON shelter_feeds BEGIN UPDATE catalog_version SET v = v + 1 WHERE id = 1; END;
