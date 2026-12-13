-- The story now opens on one moment told as a small scene, gives none of the figures the page already prints,
-- uses at most three dates, and is no longer asked for notes (the chart's notes are worked out from the rows).
-- Clear the three public years' stories so they are written again. The drawn pictures are kept.
UPDATE years
SET story = NULL, story_model = NULL, story_at = NULL, story_started_at = NULL
WHERE slug IN ('whitstable-2026', 'made-up-pottery', 'made-up-candles');
