-- V3: Add optional assist player column to goals table for termly Top Assists tracking

ALTER TABLE goals
    ADD COLUMN IF NOT EXISTS assist_player_id BIGINT REFERENCES players(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_goals_assist_player ON goals(assist_player_id);
