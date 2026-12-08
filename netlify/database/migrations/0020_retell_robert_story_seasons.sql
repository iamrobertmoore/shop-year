-- The story is now told not to go through the months one by one. Clear the maker's own story once more
-- so it is written again under that rule.
UPDATE years
SET story = NULL, story_model = NULL, story_at = NULL, story_started_at = NULL
WHERE slug = 'whitstable-2026';
