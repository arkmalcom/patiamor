-- Migration number: 0031 	 2026-12-25
-- A help case with no news in 14 days: the morning job emails the shelter to ask how the animal is (digest.ts, owner
-- decision 2026-12-25), so one that nobody closed doesn't keep asking for money. Once per quiet spell: news starts another.
ALTER TABLE cases ADD COLUMN reminded_at TEXT; -- when the shelter was last asked
