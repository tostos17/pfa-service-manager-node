-- =============================================================================
-- V12: Add optional custom CV photo URL to player_cvs
-- Allows Admins to upload a dedicated football CV portrait/action photo
-- that overrides the player's registration passport photo on their CV.
-- =============================================================================

ALTER TABLE player_cvs
    ADD COLUMN IF NOT EXISTS cv_photo_url VARCHAR(500);
