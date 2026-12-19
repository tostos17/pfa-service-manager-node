-- V2: Add corner kick taker support and match attacking/chance action events
-- Supports: CORNER taker_id, MISSED_PENALTY, MISSED_CHANCE, SHOT_ON_TARGET

ALTER TABLE events_corner
    ADD COLUMN IF NOT EXISTS taker_id BIGINT REFERENCES players(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS events_action (
    id          BIGINT PRIMARY KEY REFERENCES match_events(id) ON DELETE CASCADE,
    action_type VARCHAR(50) NOT NULL,
    team        VARCHAR(50) NOT NULL,
    player_id   BIGINT REFERENCES players(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_events_corner_taker ON events_corner(taker_id);
CREATE INDEX IF NOT EXISTS idx_events_action_player ON events_action(player_id);
