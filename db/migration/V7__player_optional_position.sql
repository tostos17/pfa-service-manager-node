-- =============================================================================
-- V7: Make player profile position optional
-- Allows registering players without specifying a playing position upfront.
-- Coaches/admins can still assign or update a player's position later.
-- =============================================================================

ALTER TABLE player_profiles
    ALTER COLUMN position DROP NOT NULL;
