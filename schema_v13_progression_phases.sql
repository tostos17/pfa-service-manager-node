-- =============================================================================
-- Migration: V13__rename_terms_to_progression_phases.sql
-- Standardizes the three yearly phases to Player Progression Phases:
--   Foundation Phase -> Development Phase -> Championship Phase
-- =============================================================================

UPDATE terms
SET name = 'Foundation Phase'
WHERE UPPER(TRIM(name)) IN ('FIRST', 'FIRST TERM', 'FOUNDATION');

UPDATE terms
SET name = 'Development Phase'
WHERE UPPER(TRIM(name)) IN ('SECOND', 'SECOND TERM', 'DEVELOPMENT');

UPDATE terms
SET name = 'Championship Phase'
WHERE UPPER(TRIM(name)) IN ('THIRD', 'THIRD TERM', 'CHAMPIONSHIP');
