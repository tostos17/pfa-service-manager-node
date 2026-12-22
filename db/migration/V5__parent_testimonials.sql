-- =============================================================================
-- V5: Parent Testimonials
-- Supports verified parent portal submissions with moderation workflow
-- (PENDING -> APPROVED / REJECTED), admin-curated testimonials, star ratings,
-- featured highlights, display ordering, and one-click visibility toggling.
-- =============================================================================

CREATE TABLE IF NOT EXISTS parent_testimonials (
    id                  BIGSERIAL PRIMARY KEY,
    parent_id           BIGINT REFERENCES parents(id) ON DELETE SET NULL,
    centre_id           BIGINT REFERENCES centres(id) ON DELETE SET NULL,
    author_name         VARCHAR(120) NOT NULL,
    author_role         VARCHAR(120),
    author_avatar_url   VARCHAR(1024),
    player_category     VARCHAR(40),
    headline            VARCHAR(160),
    content             TEXT NOT NULL,
    rating              SMALLINT NOT NULL DEFAULT 5 CHECK (rating >= 1 AND rating <= 5),
    status              VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    is_featured         BOOLEAN NOT NULL DEFAULT FALSE,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    display_order       INT NOT NULL DEFAULT 0,
    consent_given       BOOLEAN NOT NULL DEFAULT TRUE,
    is_verified_parent  BOOLEAN NOT NULL DEFAULT FALSE,
    moderation_note     VARCHAR(500),
    reviewed_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at         TIMESTAMP WITH TIME ZONE,
    created_by_user_id  BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_parent_testimonials_public
    ON parent_testimonials (status, is_active, is_featured DESC, display_order ASC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_parent_testimonials_parent
    ON parent_testimonials (parent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_parent_testimonials_centre
    ON parent_testimonials (centre_id, status, is_active);
