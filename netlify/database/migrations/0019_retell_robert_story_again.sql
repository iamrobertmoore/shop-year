-- The story prompt now gets the towns reached, the biggest parcel and the average gap between parcels,
-- leaves out small peaks and unplaced parcels, and asks the notes not to repeat the paragraphs.
-- Clear the maker's own story once so the next request writes it under those instructions.
UPDATE years
SET story = NULL, story_model = NULL, story_at = NULL, story_started_at = NULL
WHERE slug = 'whitstable-2026';
