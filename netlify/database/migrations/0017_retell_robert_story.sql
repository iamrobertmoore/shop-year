-- The first story for the maker's own year was written before the rule on adding listings of the same kind
-- together. Clear it once so the next request writes it again under the current instructions.
UPDATE years
SET story = NULL, story_model = NULL, story_at = NULL, story_started_at = NULL
WHERE slug = 'whitstable-2026';
