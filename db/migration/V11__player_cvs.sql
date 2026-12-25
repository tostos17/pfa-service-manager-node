-- =============================================================================
-- V11: Player Football CV Builder
-- Stores Admin-curated scouting CV metadata, optional joined-date and legacy
-- stat overrides, and privacy/section toggles per player (1:1 with players).
-- Live stats (caps, goals, assists, cards, physicals, assessments, attendance)
-- are computed dynamically from operational tables.
-- =============================================================================

CREATE TABLE IF NOT EXISTS player_cvs (
    id                      BIGSERIAL PRIMARY KEY,
    player_id               BIGINT NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
    reference_code          VARCHAR(40) NOT NULL UNIQUE,
    joined_date_override    VARCHAR(7),
    headline                VARCHAR(160),
    secondary_positions     JSONB NOT NULL DEFAULT '[]'::jsonb,
    playing_style           TEXT,
    coach_endorsement       TEXT,
    key_strengths           JSONB NOT NULL DEFAULT '[]'::jsonb,
    achievements            JSONB NOT NULL DEFAULT '[]'::jsonb,
    previous_clubs          JSONB NOT NULL DEFAULT '[]'::jsonb,
    education               JSONB NOT NULL DEFAULT '[]'::jsonb,
    highlight_videos        JSONB NOT NULL DEFAULT '[]'::jsonb,
    legacy_caps             INTEGER NOT NULL DEFAULT 0,
    legacy_goals            INTEGER NOT NULL DEFAULT 0,
    legacy_assists          INTEGER NOT NULL DEFAULT 0,
    section_config          JSONB NOT NULL DEFAULT '{}'::jsonb,
    template_theme          VARCHAR(30) NOT NULL DEFAULT 'CLASSIC_NAVY',
    updated_by_user_id      BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_player_cvs_updated_at
    ON player_cvs (updated_at DESC);
