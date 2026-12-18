-- Create training sessions table
CREATE TABLE training_sessions (
    id BIGSERIAL PRIMARY KEY,
    theme VARCHAR(255) NOT NULL,
    session_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    activities TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'SCHEDULED'
);

-- Create training attendance mapping table
CREATE TABLE training_attendance (
    id BIGSERIAL PRIMARY KEY,
    session_id BIGINT NOT NULL REFERENCES training_sessions(id) ON DELETE CASCADE,
    player_id BIGINT REFERENCES players(id) ON DELETE CASCADE,
    coach_id BIGINT REFERENCES coaches(id) ON DELETE CASCADE,
    attendee_type VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL,
    remarks VARCHAR(255),
    CONSTRAINT chk_attendee_type CHECK (attendee_type IN ('PLAYER', 'COACH')),
    CONSTRAINT chk_status CHECK (status IN ('PRESENT', 'ABSENT', 'EXCUSED', 'INJURED')),
    CONSTRAINT chk_attendee_exclusivity CHECK (
        (player_id IS NOT NULL AND coach_id IS NULL AND attendee_type = 'PLAYER') OR
        (player_id IS NULL AND coach_id IS NOT NULL AND attendee_type = 'COACH')
    )
);
