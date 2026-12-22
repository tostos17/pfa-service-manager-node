-- =============================================================================
-- V6: Make guardian/parent email optional
-- Allows registering guardians without an email address. PostgreSQL UNIQUE
-- constraints permit multiple NULL values while continuing to enforce
-- uniqueness for all provided email addresses.
-- =============================================================================

ALTER TABLE parents
    ALTER COLUMN email DROP NOT NULL;
