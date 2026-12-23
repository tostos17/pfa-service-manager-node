-- =============================================================================
-- V9: Invoice Adjustments & Term-Specific Tuition Waivers / Proration
-- Separates one-off / term-scoped invoice reductions (e.g. late mid-term
-- enrollment proration, partial/full waivers, hardship credits, corrections)
-- from standing account-level discounts.
-- =============================================================================

ALTER TABLE invoices
    ADD COLUMN IF NOT EXISTS adjustment_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00;

CREATE TABLE IF NOT EXISTS invoice_adjustments (
    id                      BIGSERIAL PRIMARY KEY,
    invoice_id              BIGINT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    adjustment_type         VARCHAR(40) NOT NULL,
    calculation_mode        VARCHAR(30) NOT NULL,
    amount                  NUMERIC(12, 2) NOT NULL,
    reason                  TEXT NOT NULL,
    metadata                JSONB,
    reversed_adjustment_id  BIGINT REFERENCES invoice_adjustments(id) ON DELETE SET NULL,
    applied_by_user_id      BIGINT REFERENCES users(id) ON DELETE SET NULL,
    applied_by_username     VARCHAR(100),
    created_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_invoice_adjustments_invoice_created
    ON invoice_adjustments (invoice_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_adjustments_reversed_id
    ON invoice_adjustments (reversed_adjustment_id)
    WHERE reversed_adjustment_id IS NOT NULL;
