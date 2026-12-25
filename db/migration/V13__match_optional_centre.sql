-- =============================================================================
-- V13: Optional Training Centre Tagging on Matches
-- Allows fixtures to be tagged to a specific training centre (or left NULL for
-- academy-wide / multi-centre fixtures) to power centre-level match analytics.
-- =============================================================================

ALTER TABLE matches
    ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_matches_centre_date
    ON matches (centre_id, date DESC);
