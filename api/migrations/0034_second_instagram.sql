-- Migration number: 0034 	 2026-12-25
-- Some shelters offer their animals on a second account of their own, and neither repeats the other.
ALTER TABLE shelter_feeds ADD COLUMN second_handle TEXT COLLATE NOCASE;  -- its username; null: there is only one account
ALTER TABLE feed_posts ADD COLUMN account TEXT;                         -- the account a post came from; null: the shelter's first one
