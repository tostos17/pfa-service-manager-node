-- =============================================================================
-- FLYWAY CONSOLIDATED BASELINE MIGRATION SCRIPT
-- File: V1__baseline_academy_schema.sql
-- Platform Target: PostgreSQL 16+
-- Scope: Complete Pioneers Football Academy Enterprise Schema
--        (Consolidated Fresh Deployment Baseline: Core Auth, Multi-Centre,
--         Onboarding, Progression Phases, Billing & Tuition Discounts,
--         Expenses, Match Center, Live Events, Goal Assists & Attacking
--         Actions, Training & Attendance, Player Technical Assessments,
--         and Information Hub)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- SECTION 1: SEQUENCES & CUSTOM ENUM TYPES
-- -----------------------------------------------------------------------------
CREATE SEQUENCE admin_id_seq START WITH 1 INCREMENT BY 1;

CREATE TYPE expense_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE announcement_type AS ENUM ('UPCOMING_MATCH', 'RESUMPTION', 'SUMMER_CAMP', 'GENERAL_NOTICE');
CREATE TYPE publication_status AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- -----------------------------------------------------------------------------
-- SECTION 2: CORE SECURITY, MULTI-CENTRE & IDENTITY DOMAINS
-- -----------------------------------------------------------------------------
CREATE TABLE roles (
    id   BIGSERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL UNIQUE
);

CREATE TABLE centres (
    id                  BIGSERIAL PRIMARY KEY,
    code                VARCHAR(20) NOT NULL UNIQUE,
    name                VARCHAR(100) NOT NULL UNIQUE,
    address             TEXT,
    phone               VARCHAR(30),
    default_tuition_fee NUMERIC(12, 2) NOT NULL DEFAULT 35000.00,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE categories (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(255) NOT NULL UNIQUE,
    description VARCHAR(255)
);

CREATE TABLE users (
    id                      BIGSERIAL PRIMARY KEY,
    username                VARCHAR(255) NOT NULL UNIQUE,
    password                VARCHAR(255) NOT NULL,
    enabled                 BOOLEAN NOT NULL DEFAULT TRUE,
    require_password_change BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE user_roles (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id BIGINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, role_id)
);

CREATE TABLE admins (
    id          BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    first_name  VARCHAR(50) NOT NULL,
    last_name   VARCHAR(50) NOT NULL,
    email       VARCHAR(100) NOT NULL UNIQUE,
    employee_id VARCHAR(30) NOT NULL UNIQUE
);

CREATE TABLE directors (
    id          BIGINT PRIMARY KEY,
    first_name  VARCHAR(50) NOT NULL,
    last_name   VARCHAR(50) NOT NULL,
    email       VARCHAR(100) NOT NULL UNIQUE,
    employee_id VARCHAR(30) NOT NULL UNIQUE,
    CONSTRAINT fk_directors_user FOREIGN KEY (id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE coaches (
    id             BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    first_name     VARCHAR(50) NOT NULL,
    last_name      VARCHAR(50) NOT NULL,
    email          VARCHAR(100) NOT NULL UNIQUE,
    phone          VARCHAR(20) NOT NULL,
    specialization VARCHAR(255),
    employee_id    VARCHAR(30) NOT NULL UNIQUE,
    license_level  VARCHAR(255),
    centre_id      BIGINT NOT NULL REFERENCES centres(id) ON DELETE RESTRICT
);

CREATE TABLE parents (
    id                BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    title             VARCHAR(20),
    first_name        VARCHAR(50) NOT NULL,
    last_name         VARCHAR(50) NOT NULL,
    phone             VARCHAR(20) NOT NULL,
    email             VARCHAR(100) NOT NULL UNIQUE,
    address           TEXT NOT NULL,
    relationship      VARCHAR(50),
    occupation        VARCHAR(100),
    registration_date TIMESTAMP WITHOUT TIME ZONE NOT NULL
);

CREATE TABLE parent_onboarding_tokens (
    id         BIGSERIAL PRIMARY KEY,
    phone      VARCHAR(20) NOT NULL,
    access_key VARCHAR(64) NOT NULL UNIQUE,
    created_by BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    used       BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE players (
    id                BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    player_id         VARCHAR(255) NOT NULL,
    first_name        VARCHAR(50) NOT NULL,
    middle_name       VARCHAR(50) NOT NULL,
    last_name         VARCHAR(50) NOT NULL,
    email             VARCHAR(100) UNIQUE,
    phone_number      VARCHAR(50),
    date_of_birth     DATE NOT NULL,
    address           VARCHAR(100),
    state_of_origin   VARCHAR(255),
    country           VARCHAR(255),
    healthy           BOOLEAN NOT NULL,
    health_concerns   TEXT,
    passport_url      VARCHAR(500),
    parent_id         BIGINT REFERENCES parents(id) ON DELETE SET NULL,
    centre_id         BIGINT NOT NULL REFERENCES centres(id) ON DELETE RESTRICT,
    status            VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
    registration_date DATE NOT NULL
);

CREATE TABLE player_profiles (
    player_id               BIGINT PRIMARY KEY,
    height_cm               DOUBLE PRECISION NOT NULL,
    weight_kg               DOUBLE PRECISION NOT NULL,
    dominant_foot           VARCHAR(15) NOT NULL,
    position                VARCHAR(30) NOT NULL,
    preferred_jersey_number INT,
    biography               TEXT,
    category_id             BIGINT,
    active                  BOOLEAN NOT NULL DEFAULT TRUE,

    CONSTRAINT fk_player_profiles_player   FOREIGN KEY (player_id)   REFERENCES players(id) ON DELETE CASCADE,
    CONSTRAINT fk_player_profiles_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
);

-- -----------------------------------------------------------------------------
-- SECTION 3: ACADEMIC CALENDAR (PROGRESSION PHASES) & FINANCIAL SUBSYSTEMS
-- -----------------------------------------------------------------------------
CREATE TABLE sessions (
    id                     BIGSERIAL PRIMARY KEY,
    name                   VARCHAR(20) NOT NULL UNIQUE,
    start_date             DATE NOT NULL,
    end_date               DATE NOT NULL,
    is_active              BOOLEAN NOT NULL DEFAULT FALSE,
    activities_description TEXT
);

-- Standardized 3 phases per session: Foundation Phase, Development Phase, Championship Phase
CREATE TABLE terms (
    id                      BIGSERIAL PRIMARY KEY,
    session_id              BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    name                    VARCHAR(30) NOT NULL,
    start_date              DATE,
    end_date                DATE,
    is_current_active       BOOLEAN NOT NULL DEFAULT FALSE,
    syllabus_url            VARCHAR(500),
    matches_description     TEXT,
    assessment_description  TEXT,
    results_summary         TEXT,
    opening_account_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    closing_account_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE accounts (
    id               BIGINT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    account_id       VARCHAR(100) NOT NULL UNIQUE,
    status           BOOLEAN NOT NULL DEFAULT TRUE,
    brought_forward  NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    discounted       BOOLEAN NOT NULL DEFAULT FALSE,
    percent_discount DOUBLE PRECISION NOT NULL DEFAULT 0.0
);

CREATE TABLE invoices (
    id                BIGSERIAL PRIMARY KEY,
    account_player_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    term_id           BIGINT NOT NULL REFERENCES terms(id) ON DELETE RESTRICT,
    centre_id         BIGINT NOT NULL REFERENCES centres(id) ON DELETE RESTRICT,
    gross_amount      NUMERIC(12, 2),
    discount_percent  DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    discount_amount   NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    total_amount      NUMERIC(12, 2) NOT NULL,
    amount_due        NUMERIC(12, 2) NOT NULL,
    category          VARCHAR(50) NOT NULL,
    description       TEXT,
    status            VARCHAR(30) NOT NULL DEFAULT 'UNSETTLED',
    created_at        TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE payments (
    id                BIGSERIAL PRIMARY KEY,
    account_player_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    term_id           BIGINT NOT NULL REFERENCES terms(id) ON DELETE RESTRICT,
    centre_id         BIGINT NOT NULL REFERENCES centres(id) ON DELETE RESTRICT,
    amount_paid       NUMERIC(12, 2) NOT NULL,
    reference_number  VARCHAR(100) NOT NULL UNIQUE,
    payment_date      TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE payment_allocations (
    id               BIGSERIAL PRIMARY KEY,
    payment_id       BIGINT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    invoice_id       BIGINT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    amount_allocated NUMERIC(38, 2) NOT NULL,
    allocated_at     TIMESTAMP WITHOUT TIME ZONE NOT NULL
);

CREATE TABLE invoice_payments (
    id          BIGSERIAL PRIMARY KEY,
    payment_id  BIGINT NOT NULL,
    invoice_id  BIGINT NOT NULL,
    amount_paid NUMERIC(12, 2) NOT NULL,
    created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_invoice_payments_payment FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE,
    CONSTRAINT fk_invoice_payments_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
    CONSTRAINT uq_payment_invoice          UNIQUE (payment_id, invoice_id)
);

-- Nullable centre_id represents Academy-Wide / General Program expenses (e.g. Camping)
CREATE TABLE academy_expenses (
    id                   BIGSERIAL PRIMARY KEY,
    title                VARCHAR(150) NOT NULL,
    description          TEXT,
    amount               NUMERIC(12, 2) NOT NULL,
    category             VARCHAR(50) NOT NULL,
    expense_date         DATE NOT NULL,
    status               VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    receipt_url          VARCHAR(500),
    term_id              BIGINT NOT NULL,
    centre_id            BIGINT REFERENCES centres(id) ON DELETE SET NULL,
    recorded_by_admin_id BIGINT NOT NULL,
    approved_by_admin_id BIGINT,
    created_at           TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_expenses_term     FOREIGN KEY (term_id)              REFERENCES terms(id) ON DELETE RESTRICT,
    CONSTRAINT fk_expenses_recorder FOREIGN KEY (recorded_by_admin_id) REFERENCES users(id),
    CONSTRAINT fk_expenses_approver FOREIGN KEY (approved_by_admin_id) REFERENCES users(id)
);

-- -----------------------------------------------------------------------------
-- SECTION 4: MATCH CENTER & POLYMORPHIC LIVE EVENT LAYERS
-- -----------------------------------------------------------------------------
CREATE TABLE matches (
    id                      BIGSERIAL PRIMARY KEY,
    category_id             BIGINT REFERENCES categories(id) ON DELETE SET NULL,
    opponent_name           VARCHAR(255) NOT NULL,
    date                    DATE NOT NULL,
    time                    TIME WITHOUT TIME ZONE NOT NULL,
    venue                   VARCHAR(255) NOT NULL,
    started                 BOOLEAN NOT NULL DEFAULT FALSE,
    is_live                 BOOLEAN NOT NULL DEFAULT FALSE,
    ended                   BOOLEAN NOT NULL DEFAULT FALSE,
    is_home_match           BOOLEAN NOT NULL,
    is_away_match           BOOLEAN NOT NULL,
    home_team_score         INTEGER NOT NULL DEFAULT 0,
    away_team_score         INTEGER NOT NULL DEFAULT 0,
    match_type              VARCHAR(55) NOT NULL,
    half_duration           INTEGER NOT NULL DEFAULT 45,
    is_extra_time           BOOLEAN NOT NULL DEFAULT FALSE,
    is_penalty_shootout     BOOLEAN NOT NULL DEFAULT FALSE,
    home_team_penalty_score INTEGER DEFAULT 0,
    away_team_penalty_score INTEGER DEFAULT 0,
    status                  VARCHAR(50) NOT NULL DEFAULT 'SCHEDULED',
    current_half_start      TIMESTAMP WITH TIME ZONE
);

CREATE TABLE goals (
    id               BIGSERIAL PRIMARY KEY,
    match_id         BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    match_time       VARCHAR(255) NOT NULL,
    scorer_id        BIGINT NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
    assist_player_id BIGINT REFERENCES players(id) ON DELETE SET NULL,
    goal_count       INTEGER,
    is_freekick      BOOLEAN NOT NULL DEFAULT FALSE,
    is_penalty       BOOLEAN NOT NULL DEFAULT FALSE,
    is_own_goal      BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE substitutions (
    id            BIGSERIAL PRIMARY KEY,
    match_id      BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    match_time    VARCHAR(255) NOT NULL,
    player_in_id  BIGINT NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
    player_out_id BIGINT NOT NULL REFERENCES players(id) ON DELETE RESTRICT
);

CREATE TABLE match_events (
    id         BIGSERIAL PRIMARY KEY,
    match_id   BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    match_time VARCHAR(255) NOT NULL,
    event_type VARCHAR(255) NOT NULL
);

CREATE TABLE events_generic (
    id         BIGINT PRIMARY KEY REFERENCES match_events(id) ON DELETE CASCADE,
    state_name VARCHAR(255) NOT NULL
);

CREATE TABLE events_freekick (
    id                 BIGINT PRIMARY KEY REFERENCES match_events(id) ON DELETE CASCADE,
    dangerous_position BOOLEAN NOT NULL,
    taker_id           BIGINT REFERENCES players(id) ON DELETE SET NULL,
    team               VARCHAR(50)
);

CREATE TABLE events_card (
    id        BIGINT PRIMARY KEY REFERENCES match_events(id) ON DELETE CASCADE,
    player_id BIGINT REFERENCES players(id) ON DELETE SET NULL,
    card_type VARCHAR(50) NOT NULL,
    team      VARCHAR(50) NOT NULL
);

CREATE TABLE events_corner (
    id       BIGINT PRIMARY KEY REFERENCES match_events(id) ON DELETE CASCADE,
    team     VARCHAR(50) NOT NULL,
    taker_id BIGINT REFERENCES players(id) ON DELETE SET NULL
);

-- Supports match attacking/defensive actions: MISSED_PENALTY, MISSED_CHANCE, SHOT_ON_TARGET, SAVE
CREATE TABLE events_action (
    id          BIGINT PRIMARY KEY REFERENCES match_events(id) ON DELETE CASCADE,
    action_type VARCHAR(50) NOT NULL,
    team        VARCHAR(50) NOT NULL,
    player_id   BIGINT REFERENCES players(id) ON DELETE SET NULL
);

CREATE TABLE match_starting_lineup (
    match_id  BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    player_id BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    PRIMARY KEY (match_id, player_id)
);

CREATE TABLE match_photos (
    match_id  BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    photo_url VARCHAR(500) NOT NULL
);

CREATE TABLE match_videos (
    match_id  BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    video_url VARCHAR(500) NOT NULL
);

-- -----------------------------------------------------------------------------
-- SECTION 5: TRAINING SESSIONS, ATTENDANCE & PLAYER ASSESSMENTS
-- -----------------------------------------------------------------------------
-- scope: 'CENTRE' (regular centre session) or 'ALL_CENTRES' (joint/special session)
CREATE TABLE training_sessions (
    id           BIGSERIAL PRIMARY KEY,
    theme        VARCHAR(255) NOT NULL,
    session_date DATE NOT NULL,
    start_time   TIME NOT NULL,
    end_time     TIME NOT NULL,
    activities   TEXT,
    status       VARCHAR(30) NOT NULL DEFAULT 'SCHEDULED',
    scope        VARCHAR(20) NOT NULL DEFAULT 'CENTRE',
    centre_id    BIGINT REFERENCES centres(id) ON DELETE SET NULL,
    venue        VARCHAR(255)
);

CREATE TABLE training_attendance (
    id            BIGSERIAL PRIMARY KEY,
    session_id    BIGINT NOT NULL REFERENCES training_sessions(id) ON DELETE CASCADE,
    player_id     BIGINT REFERENCES players(id) ON DELETE CASCADE,
    coach_id      BIGINT REFERENCES coaches(id) ON DELETE CASCADE,
    attendee_type VARCHAR(20) NOT NULL,
    status        VARCHAR(20) NOT NULL,
    remarks       VARCHAR(255),

    CONSTRAINT chk_attendee_type CHECK (attendee_type IN ('PLAYER', 'COACH')),
    CONSTRAINT chk_status        CHECK (status IN ('PRESENT', 'ABSENT', 'EXCUSED', 'INJURED')),
    CONSTRAINT chk_attendee_exclusivity CHECK (
        (player_id IS NOT NULL AND coach_id IS NULL AND attendee_type = 'PLAYER') OR
        (player_id IS NULL AND coach_id IS NOT NULL AND attendee_type = 'COACH')
    )
);

CREATE TABLE attendance_events (
    id          BIGSERIAL PRIMARY KEY,
    event_date  DATE NOT NULL,
    event_type  VARCHAR(30) NOT NULL,
    description VARCHAR(255)
);

CREATE TABLE player_attendance_lines (
    id        BIGSERIAL PRIMARY KEY,
    event_id  BIGINT NOT NULL REFERENCES attendance_events(id) ON DELETE CASCADE,
    player_id BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    status    VARCHAR(20) NOT NULL,
    remarks   VARCHAR(255)
);

-- Official Performance Score Sheet (Technique, Insight, Speed — 1 to 5 Scale)
CREATE TABLE player_assessments (
    id               BIGSERIAL PRIMARY KEY,
    player_id        BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    centre_id        BIGINT NOT NULL REFERENCES centres(id) ON DELETE RESTRICT,
    term_id          BIGINT NOT NULL REFERENCES terms(id) ON DELETE RESTRICT,
    category_name    VARCHAR(100),
    assessment_date  DATE NOT NULL,
    assessor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    assessor_name    VARCHAR(120),
    ball_control     SMALLINT NOT NULL CHECK (ball_control BETWEEN 1 AND 5),
    passing          SMALLINT NOT NULL CHECK (passing BETWEEN 1 AND 5),
    scanning         SMALLINT NOT NULL CHECK (scanning BETWEEN 1 AND 5),
    decision         SMALLINT NOT NULL CHECK (decision BETWEEN 1 AND 5),
    positional_play  SMALLINT NOT NULL CHECK (positional_play BETWEEN 1 AND 5),
    sprint           SMALLINT NOT NULL CHECK (sprint BETWEEN 1 AND 5),
    agility          SMALLINT NOT NULL CHECK (agility BETWEEN 1 AND 5),
    total_score      SMALLINT NOT NULL,
    overall_average  NUMERIC(4, 2) NOT NULL,
    remarks          TEXT,
    created_at       TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- SECTION 6: INFORMATION HUB
-- -----------------------------------------------------------------------------
CREATE TABLE information_hub (
    id                  BIGSERIAL PRIMARY KEY,
    title               VARCHAR(255) NOT NULL,
    summary             TEXT,
    content             TEXT NOT NULL,
    info_type           announcement_type NOT NULL,
    status              publication_status NOT NULL DEFAULT 'DRAFT',
    cover_image_url     VARCHAR(512),
    publish_at          TIMESTAMP WITH TIME ZONE NOT NULL,
    expires_at          TIMESTAMP WITH TIME ZONE,
    created_by_admin_id BIGINT NOT NULL,
    attributes          JSONB,
    created_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- SECTION 7: PERFORMANCE INDEX REGISTRY
-- -----------------------------------------------------------------------------
CREATE INDEX idx_parents_email             ON parents(email);
CREATE INDEX idx_pot_phone_key             ON parent_onboarding_tokens(phone, access_key);
CREATE INDEX idx_players_parent            ON players(parent_id);
CREATE INDEX idx_players_centre            ON players(centre_id);
CREATE INDEX idx_coaches_centre            ON coaches(centre_id);
CREATE INDEX idx_terms_session             ON terms(session_id);
CREATE INDEX idx_invoices_account          ON invoices(account_player_id);
CREATE INDEX idx_invoices_centre_term      ON invoices(centre_id, term_id);
CREATE INDEX idx_payments_reference        ON payments(reference_number);
CREATE INDEX idx_payments_centre_term      ON payments(centre_id, term_id);
CREATE INDEX idx_allocations_payment       ON payment_allocations(payment_id);
CREATE INDEX idx_allocations_invoice       ON payment_allocations(invoice_id);
CREATE INDEX idx_invoice_payments_payment  ON invoice_payments(payment_id);
CREATE INDEX idx_invoice_payments_invoice  ON invoice_payments(invoice_id);
CREATE INDEX idx_expenses_term             ON academy_expenses(term_id);
CREATE INDEX idx_expenses_status           ON academy_expenses(status);
CREATE INDEX idx_expenses_date             ON academy_expenses(expense_date);
CREATE INDEX idx_expenses_centre_term      ON academy_expenses(centre_id, term_id);
CREATE INDEX idx_goals_assist_player       ON goals(assist_player_id);
CREATE INDEX idx_substitutions_match       ON substitutions(match_id);
CREATE INDEX idx_match_events_root         ON match_events(match_id);
CREATE INDEX idx_events_corner_taker       ON events_corner(taker_id);
CREATE INDEX idx_events_action_player      ON events_action(player_id);
CREATE INDEX idx_attendance_lines_event    ON player_attendance_lines(event_id);
CREATE INDEX idx_training_sessions_centre  ON training_sessions(centre_id);
CREATE INDEX idx_training_sessions_scope   ON training_sessions(scope);
CREATE INDEX idx_assessments_centre_term   ON player_assessments(centre_id, term_id);
CREATE INDEX idx_assessments_player_term   ON player_assessments(player_id, term_id);
CREATE INDEX idx_assessments_date          ON player_assessments(assessment_date DESC);
CREATE INDEX idx_info_hub_query            ON information_hub(status, info_type, publish_at DESC);
CREATE INDEX idx_info_hub_jsonb            ON information_hub USING gin (attributes);

-- -----------------------------------------------------------------------------
-- SECTION 8: REFERENCE SEED DATA
-- -----------------------------------------------------------------------------
INSERT INTO roles (name)
VALUES ('ROLE_ADMIN'),
       ('ROLE_DIRECTOR'),
       ('ROLE_COACH'),
       ('ROLE_PARENT'),
       ('ROLE_PLAYER')
ON CONFLICT (name) DO NOTHING;

INSERT INTO centres (code, name, default_tuition_fee, is_active)
VALUES ('OWU', 'Owutu Centre', 35000.00, TRUE),
       ('AGB', 'Agbede Centre', 20000.00, TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO categories (name, description)
VALUES ('U10', 'Under 10 Category'),
       ('U13', 'Under 13 Category'),
       ('U15', 'Under 15 Category')
ON CONFLICT (name) DO NOTHING;
