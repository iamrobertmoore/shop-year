-- Questions asked of a year, remembered so the same question is not sent to the model twice.
-- Only a hash of the question is kept, never its words: just the query shape the model chose.
CREATE TABLE IF NOT EXISTS asks (
  year_id     BIGINT NOT NULL REFERENCES years(id) ON DELETE CASCADE,
  question    TEXT NOT NULL,
  spec        JSONB NOT NULL,
  asked       INTEGER NOT NULL DEFAULT 1,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (year_id, question)
);
