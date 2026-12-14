-- The story is told as a small arc through the year (an early parcel, the furthest, a town that came back, the
-- last parcel) instead of quiet spells between parcels. Clear the three public years' stories so they are written
-- again. The drawn pictures are kept.
UPDATE years
SET story = NULL, story_model = NULL, story_at = NULL, story_started_at = NULL
WHERE slug IN ('whitstable-2026', 'made-up-pottery', 'made-up-candles');
