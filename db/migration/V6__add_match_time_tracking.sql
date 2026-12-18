-- V6__add_match_time_tracking.sql
-- Add status and current_half_start to matches table

ALTER TABLE matches ADD COLUMN status VARCHAR(50) NOT NULL DEFAULT 'SCHEDULED';
ALTER TABLE matches ADD COLUMN current_half_start TIMESTAMP WITH TIME ZONE;
