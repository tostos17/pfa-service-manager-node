-- =============================================================================
-- MANUAL MAINTENANCE SCRIPT: DELETE ALL INVOICES
-- File: db/scripts/delete_all_invoices.sql
-- Platform Target: PostgreSQL 16+
--
-- WARNING: DESTRUCTIVE OPERATION. Back up the database before running.
--          Do NOT place this file in db/migration/ (Flyway auto-runs that dir).
--
-- Scope:
--   Deletes all rows from `invoices` and its direct dependent tables:
--     1. `payment_allocations` (FK -> invoices.id)
--     2. `invoice_payments`    (FK -> invoices.id)
--     3. `invoices`
--
-- Notes:
--   - `payments` rows are NOT deleted by default; any existing payments will
--     remain in `payments` without invoice allocations. Uncomment the optional
--     `DELETE FROM payments;` statement below if you also want to clear payments.
--   - If the Node.js API is running, restart it afterward (or invalidate cache)
--     so the in-memory `LEDGER_SUMMARY` cache reflects the cleared invoices.
-- =============================================================================

BEGIN;

-- 1. Remove invoice-linked allocation and join records explicitly
--    (safe even if ON DELETE CASCADE is missing on a live database)
DELETE FROM payment_allocations;
DELETE FROM invoice_payments;

-- 2. Remove all invoices
DELETE FROM invoices;

-- Optional: Also delete all payment records (uncomment if desired)
-- DELETE FROM payments;

-- Optional: Reset BIGSERIAL primary key sequences back to 1 (uncomment if desired)
-- ALTER SEQUENCE payment_allocations_id_seq RESTART WITH 1;
-- ALTER SEQUENCE invoice_payments_id_seq    RESTART WITH 1;
-- ALTER SEQUENCE invoices_id_seq            RESTART WITH 1;
-- ALTER SEQUENCE payments_id_seq            RESTART WITH 1;

COMMIT;
