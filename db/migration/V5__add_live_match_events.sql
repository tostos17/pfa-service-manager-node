-- V5__add_live_match_events.sql
-- Create CardEvent and CornerEvent tables, and alter FreekickEvent table

CREATE TABLE events_card (
                             id BIGINT PRIMARY KEY REFERENCES match_events(id) ON DELETE CASCADE,
                             player_id BIGINT REFERENCES players(id) ON DELETE SET NULL,
                             card_type VARCHAR(50) NOT NULL,
                             team VARCHAR(50) NOT NULL
);

CREATE TABLE events_corner (
                               id BIGINT PRIMARY KEY REFERENCES match_events(id) ON DELETE CASCADE,
                               team VARCHAR(50) NOT NULL
);

ALTER TABLE events_freekick ADD COLUMN team VARCHAR(50);
