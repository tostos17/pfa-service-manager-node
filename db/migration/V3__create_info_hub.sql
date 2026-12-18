-- =============================================================================
-- INFORMATION MANAGEMENT SERVICE REGISTRY SCHEMA
-- Focus: Unified Announcement Hub Engine with JSONB Schema Flexibility
-- =============================================================================

CREATE TYPE announcement_type AS ENUM ('UPCOMING_MATCH', 'RESUMPTION', 'SUMMER_CAMP', 'GENERAL_NOTICE');
CREATE TYPE publication_status AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

CREATE TABLE information_hub (
                                 id BIGSERIAL PRIMARY KEY,
                                 title VARCHAR(255) NOT NULL,
                                 summary TEXT,
                                 content TEXT NOT NULL,
                                 info_type announcement_type NOT NULL,
                                 status publication_status NOT NULL DEFAULT 'DRAFT',
                                 cover_image_url VARCHAR(512),
                                 publish_at TIMESTAMP WITH TIME ZONE NOT NULL,
                                 expires_at TIMESTAMP WITH TIME ZONE,
                                 created_by_admin_id BIGINT NOT NULL,
                                 attributes JSONB, -- Dynamic type-safe payload mapping
                                 created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                                 updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Performance Optimization Index Registry for Public Querying Engines
CREATE INDEX idx_info_hub_query ON information_hub(status, info_type, publish_at DESC);
CREATE INDEX idx_info_hub_jsonb ON information_hub USING gin (attributes);
