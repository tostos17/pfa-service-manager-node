-- =============================================================================
-- V3: Lightweight Built-in Website & Portal Usage Analytics
-- Privacy-friendly daily visitor keys (no PII) and daily rolled-up counters
-- to track public visitors, portal logins, active roles, devices, and events.
-- =============================================================================

CREATE TABLE IF NOT EXISTS analytics_daily_visitors (
    visit_date       DATE NOT NULL,
    visitor_key      VARCHAR(64) NOT NULL,
    is_authenticated BOOLEAN NOT NULL DEFAULT FALSE,
    user_role        VARCHAR(32),
    device_type      VARCHAR(16) NOT NULL DEFAULT 'DESKTOP',
    referrer_host    VARCHAR(120),
    created_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (visit_date, visitor_key)
);

CREATE TABLE IF NOT EXISTS analytics_daily_metrics (
    stat_date   DATE NOT NULL,
    metric_type VARCHAR(32) NOT NULL,
    metric_key  VARCHAR(160) NOT NULL,
    hit_count   INT NOT NULL DEFAULT 0,
    updated_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (stat_date, metric_type, metric_key)
);

CREATE INDEX IF NOT EXISTS idx_analytics_visitors_date
    ON analytics_daily_visitors (visit_date DESC, is_authenticated);

CREATE INDEX IF NOT EXISTS idx_analytics_metrics_lookup
    ON analytics_daily_metrics (metric_type, stat_date DESC);
