-- The chart's numbered notes now carry the furthest parcel, the biggest parcel, the first parcel abroad and a town
-- that ordered again, so the story is told to leave those out, and no longer told the maker works by hand from home.
-- Clear the three public years' stories so they are written again under those rules. The drawn pictures are kept.
UPDATE years
SET story = NULL, story_model = NULL, story_at = NULL, story_started_at = NULL
WHERE slug IN ('whitstable-2026', 'made-up-pottery', 'made-up-candles');
