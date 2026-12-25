-- Migration number: 0033 	 2026-12-25
-- The Instagram account a shelter registers with. Giving it is its yes to reading what it posts there, and the form
-- says so (docs/aggregator.md). The links in `social` never were: the form asked for them only to verify the shelter.
ALTER TABLE shelter_applications ADD COLUMN instagram TEXT;  -- the username; null: it gave none
