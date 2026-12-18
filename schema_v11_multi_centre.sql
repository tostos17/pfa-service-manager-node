-- =============================================================================
-- Migration: V11__multi_centre_support.sql
-- Adds first-class multi-centre support for Owutu Centre & Agbede Centre
-- =============================================================================

CREATE TABLE IF NOT EXISTS centres (
    id                  BIGSERIAL PRIMARY KEY,
    code                VARCHAR(20) NOT NULL UNIQUE,
    name                VARCHAR(100) NOT NULL UNIQUE,
    address             TEXT,
    phone               VARCHAR(30),
    default_tuition_fee NUMERIC(12, 2) NOT NULL DEFAULT 35000.00,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Seed Owutu Centre (35,000) and Agbede Centre (20,000)
INSERT INTO centres (code, name, default_tuition_fee, is_active)
VALUES ('OWU', 'Owutu Centre', 35000.00, TRUE),
       ('AGB', 'Agbede Centre', 20000.00, TRUE)
ON CONFLICT (code) DO NOTHING;

-- Players, Coaches, Invoices, Payments -> centre_id (NOT NULL after backfill)
ALTER TABLE players ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE RESTRICT;
ALTER TABLE coaches ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE RESTRICT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE RESTRICT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE RESTRICT;

-- Backfill existing players, coaches, invoices, payments to Owutu Centre
UPDATE players SET centre_id = (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1) WHERE centre_id IS NULL;
UPDATE coaches SET centre_id = (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1) WHERE centre_id IS NULL;
UPDATE invoices inv
SET centre_id = COALESCE(
    (SELECT p.centre_id FROM players p WHERE p.id = inv.account_player_id),
    (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1)
)
WHERE inv.centre_id IS NULL;
UPDATE payments pay
SET centre_id = COALESCE(
    (SELECT p.centre_id FROM players p WHERE p.id = pay.account_player_id),
    (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1)
)
WHERE pay.centre_id IS NULL;

ALTER TABLE players ALTER COLUMN centre_id SET NOT NULL;
ALTER TABLE coaches ALTER COLUMN centre_id SET NOT NULL;
ALTER TABLE invoices ALTER COLUMN centre_id SET NOT NULL;
ALTER TABLE payments ALTER COLUMN centre_id SET NOT NULL;

-- Academy expenses: nullable centre_id (NULL = Academy-Wide / General Program)
-- Only backfill pre-existing rows the first time the column is added
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'academy_expenses' AND column_name = 'centre_id'
    ) THEN
        ALTER TABLE academy_expenses ADD COLUMN centre_id BIGINT REFERENCES centres(id) ON DELETE SET NULL;
        UPDATE academy_expenses SET centre_id = (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1);
    END IF;
END $$;

-- Training sessions: scope ('CENTRE' | 'ALL_CENTRES'), nullable host centre_id, optional neutral venue
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS scope VARCHAR(20) NOT NULL DEFAULT 'CENTRE';
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE SET NULL;
ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS venue VARCHAR(255);

UPDATE training_sessions
SET centre_id = (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1)
WHERE scope = 'CENTRE' AND centre_id IS NULL;

-- Indexes
CREATE INDEX IF NOT EXISTS idx_players_centre ON players(centre_id);
CREATE INDEX IF NOT EXISTS idx_coaches_centre ON coaches(centre_id);
CREATE INDEX IF NOT EXISTS idx_invoices_centre_term ON invoices(centre_id, term_id);
CREATE INDEX IF NOT EXISTS idx_payments_centre_term ON payments(centre_id, term_id);
CREATE INDEX IF NOT EXISTS idx_expenses_centre_term ON academy_expenses(centre_id, term_id);
CREATE INDEX IF NOT EXISTS idx_training_sessions_centre ON training_sessions(centre_id);
CREATE INDEX IF NOT EXISTS idx_training_sessions_scope ON training_sessions(scope);
