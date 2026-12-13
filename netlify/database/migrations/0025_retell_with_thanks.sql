-- The story now says only facts (no remarks about the facts) and ends by thanking the people who ordered.
-- Clear the three public years' stories once more so they are written again. The drawn pictures are kept.
UPDATE years
SET story = NULL, story_model = NULL, story_at = NULL, story_started_at = NULL
WHERE slug IN ('whitstable-2026', 'made-up-pottery', 'made-up-candles');
