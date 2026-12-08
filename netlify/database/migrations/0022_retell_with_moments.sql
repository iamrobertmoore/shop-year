-- The story is now built from the year's moments (first parcel abroad, a town that came back, a quiet spell)
-- and leaves the ledger's figures to the ledger. Clear the maker's story and the made-up pottery's once more
-- so both are written again under that rule. The drawn pictures are kept.
UPDATE years
SET story = NULL, story_model = NULL, story_at = NULL, story_started_at = NULL
WHERE slug IN ('whitstable-2026', 'made-up-pottery');
