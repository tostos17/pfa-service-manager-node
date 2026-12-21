-- =============================================================================
-- V2: Website Hero / Highlights Carousel Slides
-- Supports event photos, holiday banners, optional captions/CTAs, ordering,
-- one-click visibility toggle, and optional auto-publish/auto-expire windows.
-- =============================================================================

CREATE TABLE IF NOT EXISTS carousel_slides (
    id                 BIGSERIAL PRIMARY KEY,
    image_url          VARCHAR(1024) NOT NULL,
    title              VARCHAR(180),
    subtitle           VARCHAR(400),
    tag                VARCHAR(50),
    link_url           VARCHAR(512),
    link_label         VARCHAR(80),
    display_order      INT NOT NULL DEFAULT 0,
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    start_at           TIMESTAMP WITH TIME ZONE,
    end_at             TIMESTAMP WITH TIME ZONE,
    created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at         TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_carousel_slides_public
    ON carousel_slides (is_active, display_order ASC, created_at DESC);
