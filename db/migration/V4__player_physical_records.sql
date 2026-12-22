-- =============================================================================
-- V4: Player Physical Development Records (Weight, Height & Speed Tracking)
-- Supports periodic recording of weight (kg), height (cm), and speed (km/h).
-- Measurements are nullable so coaches can record any single metric or
-- combination independently on any date to track development over time.
-- =============================================================================

CREATE TABLE IF NOT EXISTS player_physical_records (
    id                  BIGSERIAL PRIMARY KEY,
    player_id           BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    centre_id           BIGINT NOT NULL REFERENCES centres(id) ON DELETE RESTRICT,
    recorded_date       DATE NOT NULL,
    recorded_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    recorded_by_name    VARCHAR(120),
    weight_kg           NUMERIC(6, 2) CHECK (weight_kg IS NULL OR (weight_kg > 0 AND weight_kg <= 250)),
    height_cm           NUMERIC(6, 2) CHECK (height_cm IS NULL OR (height_cm > 0 AND height_cm <= 260)),
    speed_kmh           NUMERIC(6, 2) CHECK (speed_kmh IS NULL OR (speed_kmh > 0 AND speed_kmh <= 50)),
    notes               TEXT,
    created_at          TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_physical_at_least_one_metric CHECK (
        weight_kg IS NOT NULL OR height_cm IS NOT NULL OR speed_kmh IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS idx_physical_records_player_date
    ON player_physical_records (player_id, recorded_date DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_physical_records_centre_date
    ON player_physical_records (centre_id, recorded_date DESC);

CREATE INDEX IF NOT EXISTS idx_physical_records_date
    ON player_physical_records (recorded_date DESC);
