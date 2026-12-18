-- Add status column to players table
ALTER TABLE players ADD COLUMN status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE';
