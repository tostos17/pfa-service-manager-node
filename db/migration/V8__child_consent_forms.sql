-- =============================================================================
-- V8: Child Registration Consent Forms
-- Persists consent forms generated automatically when a parent registers a
-- child via the parent portal. Accessible to Directors and Admins for viewing
-- and hardcopy printing with a parent signature block.
-- =============================================================================

CREATE TABLE IF NOT EXISTS child_consent_forms (
    id                BIGSERIAL PRIMARY KEY,
    reference_number  VARCHAR(50) NOT NULL UNIQUE,
    player_id         BIGINT NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
    parent_id         BIGINT NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
    centre_id         BIGINT REFERENCES centres(id) ON DELETE SET NULL,
    consent_statement TEXT NOT NULL,
    media_consent     BOOLEAN,
    generated_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_child_consent_forms_parent
    ON child_consent_forms (parent_id, generated_at DESC);

CREATE INDEX IF NOT EXISTS idx_child_consent_forms_centre
    ON child_consent_forms (centre_id, generated_at DESC);

CREATE INDEX IF NOT EXISTS idx_child_consent_forms_generated_at
    ON child_consent_forms (generated_at DESC);
