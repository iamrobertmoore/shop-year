-- The story moves to a stronger writing model (claude-opus-5-5 through AI Gateway), and may say plainly, at most
-- twice, what a fact meant to the maker. Clear the three public years' stories so they are written again.
-- The drawn pictures are kept.
UPDATE years
SET story = NULL, story_model = NULL, story_at = NULL, story_started_at = NULL
WHERE slug IN ('whitstable-2026', 'made-up-pottery', 'made-up-candles');
