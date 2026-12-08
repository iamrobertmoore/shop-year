-- The AI's part of a year: the story told in the maker's voice and the drawn card.
-- Safe after 0001 to 0003: every change is IF NOT EXISTS, so a column another migration already added is left alone.

ALTER TABLE years ADD COLUMN IF NOT EXISTS story            JSONB;
ALTER TABLE years ADD COLUMN IF NOT EXISTS story_model      TEXT;
ALTER TABLE years ADD COLUMN IF NOT EXISTS story_at         TIMESTAMPTZ;
-- Set while a story is being written, so two visitors do not pay for the same story twice.
ALTER TABLE years ADD COLUMN IF NOT EXISTS story_started_at TIMESTAMPTZ;

ALTER TABLE years ADD COLUMN IF NOT EXISTS card_key         TEXT;
ALTER TABLE years ADD COLUMN IF NOT EXISTS card_at          TIMESTAMPTZ;
ALTER TABLE years ADD COLUMN IF NOT EXISTS card_started_at  TIMESTAMPTZ;

-- The plain name of what each line is ("curtain pole"), written from the story's names.
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT '';

-- Daily caps on AI calls, counted per kind ('story', 'card').
CREATE TABLE IF NOT EXISTS ai_usage (
  day    DATE    NOT NULL,
  kind   TEXT    NOT NULL,
  count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind)
);
