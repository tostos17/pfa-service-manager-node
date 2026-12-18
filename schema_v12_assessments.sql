-- =============================================================================
-- Migration: V12__create_player_assessments.sql
-- Official Performance Score Sheet (Technique, Insight, Speed — 1 to 5 Scale)
-- =============================================================================

CREATE TABLE IF NOT EXISTS player_assessments (
    id                  BIGSERIAL PRIMARY KEY,
    player_id           BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    centre_id           BIGINT NOT NULL REFERENCES centres(id) ON DELETE RESTRICT,
    term_id             BIGINT NOT NULL REFERENCES terms(id) ON DELETE RESTRICT,
    category_name       VARCHAR(100),
    assessment_date     DATE NOT NULL,
    assessor_user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
    assessor_name       VARCHAR(120),
    ball_control        SMALLINT NOT NULL CHECK (ball_control BETWEEN 1 AND 5),
    passing             SMALLINT NOT NULL CHECK (passing BETWEEN 1 AND 5),
    scanning            SMALLINT NOT NULL CHECK (scanning BETWEEN 1 AND 5),
    decision            SMALLINT NOT NULL CHECK (decision BETWEEN 1 AND 5),
    positional_play     SMALLINT NOT NULL CHECK (positional_play BETWEEN 1 AND 5),
    sprint              SMALLINT NOT NULL CHECK (sprint BETWEEN 1 AND 5),
    agility             SMALLINT NOT NULL CHECK (agility BETWEEN 1 AND 5),
    total_score         SMALLINT NOT NULL,
    overall_average     NUMERIC(4, 2) NOT NULL,
    remarks             TEXT,
    created_at          TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_assessments_centre_term ON player_assessments(centre_id, term_id);
CREATE INDEX IF NOT EXISTS idx_assessments_player_term ON player_assessments(player_id, term_id);
CREATE INDEX IF NOT EXISTS idx_assessments_date ON player_assessments(assessment_date DESC);
