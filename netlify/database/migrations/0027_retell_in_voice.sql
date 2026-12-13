-- The story is shown the voice wanted (with another shop's facts, for tone only), names the home town at most
-- once, and never spends a sentence listing what kinds of thing went out. Clear the three public years' stories
-- so they are written again. The drawn pictures are kept.
UPDATE years
SET story = NULL, story_model = NULL, story_at = NULL, story_started_at = NULL
WHERE slug IN ('whitstable-2026', 'made-up-pottery', 'made-up-candles');
