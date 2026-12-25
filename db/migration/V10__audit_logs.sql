-- =============================================================================
-- V10: Application-Wide Audit Logs
-- Captures key security, administrative, operational, financial, coaching,
-- parent, and player events across all user roles for admin oversight.
-- =============================================================================

CREATE TABLE IF NOT EXISTS audit_logs (
    id              BIGSERIAL PRIMARY KEY,
    actor_user_id   BIGINT REFERENCES users(id) ON DELETE SET NULL,
    actor_username  VARCHAR(120),
    actor_role      VARCHAR(40) NOT NULL DEFAULT 'ANONYMOUS',
    actor_roles     JSONB,
    centre_id       BIGINT REFERENCES centres(id) ON DELETE SET NULL,
    module          VARCHAR(50) NOT NULL,
    action          VARCHAR(80) NOT NULL,
    target_type     VARCHAR(60),
    target_id       VARCHAR(120),
    target_label    VARCHAR(200),
    status          VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
    severity        VARCHAR(20) NOT NULL DEFAULT 'INFO',
    summary         TEXT NOT NULL,
    metadata        JSONB,
    http_method     VARCHAR(12),
    request_path    VARCHAR(300),
    ip_address      VARCHAR(64),
    user_agent      VARCHAR(300),
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
    ON audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_role_created
    ON audit_logs (actor_role, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_module_action_created
    ON audit_logs (module, action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_user_created
    ON audit_logs (actor_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_status_severity_created
    ON audit_logs (status, severity, created_at DESC);
