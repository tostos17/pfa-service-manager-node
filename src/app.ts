import 'reflect-metadata';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { AppDataSource } from './config/database';
import { Term } from './model/Term';
import { financialAuditService } from './service/FinancialAuditService';
import authRouter from './controller/AuthController';
import playerProfileRouter from './controller/PlayerProfileController';
import parentProfileRouter from './controller/ParentProfileController';
import billingRouter from './controller/BillingController';
import calendarRouter from './controller/AcademyCalendarController';
import expenseRouter from './controller/AcademyExpenseController';
import matchRouter from './controller/MatchController';
import attendanceRouter from './controller/AttendanceController';
import playerDataRouter from './controller/PlayerDataController';
import infoHubRouter from './controller/InformationHubController';
import categoryRouter from './controller/CategoryController';
import trainingRouter from './controller/TrainingController';
import portalRouter from './controller/PortalController';
import staffRouter from './controller/StaffController';
import parentOnboardingRouter from './controller/ParentOnboardingController';
import centreRouter from './controller/CentreController';
import assessmentRouter from './controller/AssessmentController';
import { errorHandler } from './middleware/errorHandler';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 8080;

app.use(cors());
app.use(express.json());

// Handle JSON body parsing errors (e.g. sending literal 'null' or malformed JSON) gracefully
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err && err.status === 400 && 'body' in err) {
        req.body = {};
        return next();
    }
    next(err);
});

app.use(express.urlencoded({ extended: true }));

// Route Mappings matching Java controller paths
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/players/profile', playerProfileRouter);
app.use('/api/v1/parents', parentProfileRouter);
app.use('/api/v1/finance', billingRouter);
app.use('/api/v1/admin/calendar', calendarRouter);
app.use('/api/v1/finance/expenses', expenseRouter);
app.use('/api/v1/matches', matchRouter);
app.use('/api/v1/attendance', attendanceRouter);
app.use('/api/v1/players', playerDataRouter);
app.use('/api/v1/categories', categoryRouter);
app.use('/api/v1/trainings', trainingRouter);
app.use('/api/v1/portal', portalRouter);
app.use('/api/v1/admin/staff', staffRouter);
app.use('/api/v1/onboarding', parentOnboardingRouter);
app.use('/api/v1/centres', centreRouter);
app.use('/api/v1/assessments', assessmentRouter);
app.use('/api/v1', infoHubRouter);

// Global Error Handler
app.use(errorHandler);

// ─── V10 Migration: parent onboarding tokens + parent column extensions ───────
async function applyV10Migration(): Promise<void> {
    try {
        await AppDataSource.query(`
            CREATE TABLE IF NOT EXISTS parent_onboarding_tokens (
                id          BIGSERIAL PRIMARY KEY,
                phone       VARCHAR(20)  NOT NULL,
                access_key  VARCHAR(64)  NOT NULL UNIQUE,
                created_by  BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                used        BOOLEAN      NOT NULL DEFAULT FALSE,
                expires_at  TIMESTAMP WITHOUT TIME ZONE NOT NULL,
                created_at  TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_pot_phone_key
            ON parent_onboarding_tokens(phone, access_key)
        `);
        await AppDataSource.query(`
            ALTER TABLE parents ADD COLUMN IF NOT EXISTS relationship VARCHAR(50)
        `);
        await AppDataSource.query(`
            ALTER TABLE parents ADD COLUMN IF NOT EXISTS occupation VARCHAR(100)
        `);
        console.log('V10 migration applied successfully.');
    } catch (err: any) {
        console.error('V10 migration failed:', err.message);
        throw err;
    }
}

// ─── V11 Migration: Multi-Centre support (Owutu Centre & Agbede Centre) ───────
async function applyV11Migration(): Promise<void> {
    try {
        await AppDataSource.query(`
            CREATE TABLE IF NOT EXISTS centres (
                id                  BIGSERIAL PRIMARY KEY,
                code                VARCHAR(20) NOT NULL UNIQUE,
                name                VARCHAR(100) NOT NULL UNIQUE,
                address             TEXT,
                phone               VARCHAR(30),
                default_tuition_fee NUMERIC(12, 2) NOT NULL DEFAULT 35000.00,
                is_active           BOOLEAN NOT NULL DEFAULT TRUE,
                created_at          TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await AppDataSource.query(`
            INSERT INTO centres (code, name, default_tuition_fee, is_active)
            VALUES ('OWU', 'Owutu Centre', 35000.00, TRUE),
                   ('AGB', 'Agbede Centre', 20000.00, TRUE)
            ON CONFLICT (code) DO NOTHING
        `);
        await AppDataSource.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE RESTRICT`);
        await AppDataSource.query(`ALTER TABLE coaches ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE RESTRICT`);
        await AppDataSource.query(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE RESTRICT`);
        await AppDataSource.query(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE RESTRICT`);

        await AppDataSource.query(`UPDATE players SET centre_id = (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1) WHERE centre_id IS NULL`);
        await AppDataSource.query(`UPDATE coaches SET centre_id = (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1) WHERE centre_id IS NULL`);
        await AppDataSource.query(`
            UPDATE invoices inv
            SET centre_id = COALESCE(
                (SELECT p.centre_id FROM players p WHERE p.id = inv.account_player_id),
                (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1)
            )
            WHERE inv.centre_id IS NULL
        `);
        await AppDataSource.query(`
            UPDATE payments pay
            SET centre_id = COALESCE(
                (SELECT p.centre_id FROM players p WHERE p.id = pay.account_player_id),
                (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1)
            )
            WHERE pay.centre_id IS NULL
        `);

        await AppDataSource.query(`ALTER TABLE players ALTER COLUMN centre_id SET NOT NULL`);
        await AppDataSource.query(`ALTER TABLE coaches ALTER COLUMN centre_id SET NOT NULL`);
        await AppDataSource.query(`ALTER TABLE invoices ALTER COLUMN centre_id SET NOT NULL`);
        await AppDataSource.query(`ALTER TABLE payments ALTER COLUMN centre_id SET NOT NULL`);

        // Add nullable centre_id to academy_expenses and backfill pre-existing rows once
        await AppDataSource.query(`
            DO $$
            BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_name = 'academy_expenses' AND column_name = 'centre_id'
                ) THEN
                    ALTER TABLE academy_expenses ADD COLUMN centre_id BIGINT REFERENCES centres(id) ON DELETE SET NULL;
                    UPDATE academy_expenses SET centre_id = (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1);
                END IF;
            END $$
        `);

        // Training sessions: scope ('CENTRE' | 'ALL_CENTRES'), nullable host centre_id, optional neutral venue
        await AppDataSource.query(`ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS scope VARCHAR(20) NOT NULL DEFAULT 'CENTRE'`);
        await AppDataSource.query(`ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE SET NULL`);
        await AppDataSource.query(`ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS venue VARCHAR(255)`);
        await AppDataSource.query(`
            UPDATE training_sessions
            SET centre_id = (SELECT id FROM centres WHERE code = 'OWU' LIMIT 1)
            WHERE scope = 'CENTRE' AND centre_id IS NULL
        `);

        await AppDataSource.query(`CREATE INDEX IF NOT EXISTS idx_players_centre ON players(centre_id)`);
        await AppDataSource.query(`CREATE INDEX IF NOT EXISTS idx_coaches_centre ON coaches(centre_id)`);
        await AppDataSource.query(`CREATE INDEX IF NOT EXISTS idx_invoices_centre_term ON invoices(centre_id, term_id)`);
        await AppDataSource.query(`CREATE INDEX IF NOT EXISTS idx_payments_centre_term ON payments(centre_id, term_id)`);
        await AppDataSource.query(`CREATE INDEX IF NOT EXISTS idx_expenses_centre_term ON academy_expenses(centre_id, term_id)`);
        await AppDataSource.query(`CREATE INDEX IF NOT EXISTS idx_training_sessions_centre ON training_sessions(centre_id)`);
        await AppDataSource.query(`CREATE INDEX IF NOT EXISTS idx_training_sessions_scope ON training_sessions(scope)`);
        console.log('V11 multi-centre migration applied successfully.');
    } catch (err: any) {
        console.error('V11 migration failed:', err.message);
        throw err;
    }
}

// ─── V12 Migration: Player Assessments (Official Score Sheet) ─────────────────
async function applyV12Migration(): Promise<void> {
    try {
        await AppDataSource.query(`
            CREATE TABLE IF NOT EXISTS player_assessments (
                id                  BIGSERIAL PRIMARY KEY,
                player_id           BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
                centre_id           BIGINT NOT NULL REFERENCES centres(id) ON DELETE RESTRICT,
                term_id             BIGINT NOT NULL REFERENCES terms(id) ON DELETE RESTRICT,
                category_name       VARCHAR(100),
                assessment_date     DATE NOT NULL,
                assessor_user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
                assessor_name       VARCHAR(120),
                ball_control        SMALLINT NOT NULL CHECK (ball_control BETWEEN 1 AND 5),
                passing             SMALLINT NOT NULL CHECK (passing BETWEEN 1 AND 5),
                scanning            SMALLINT NOT NULL CHECK (scanning BETWEEN 1 AND 5),
                decision            SMALLINT NOT NULL CHECK (decision BETWEEN 1 AND 5),
                positional_play     SMALLINT NOT NULL CHECK (positional_play BETWEEN 1 AND 5),
                sprint              SMALLINT NOT NULL CHECK (sprint BETWEEN 1 AND 5),
                agility             SMALLINT NOT NULL CHECK (agility BETWEEN 1 AND 5),
                total_score         SMALLINT NOT NULL,
                overall_average     NUMERIC(4, 2) NOT NULL,
                remarks             TEXT,
                created_at          TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at          TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await AppDataSource.query(`CREATE INDEX IF NOT EXISTS idx_assessments_centre_term ON player_assessments(centre_id, term_id)`);
        await AppDataSource.query(`CREATE INDEX IF NOT EXISTS idx_assessments_player_term ON player_assessments(player_id, term_id)`);
        await AppDataSource.query(`CREATE INDEX IF NOT EXISTS idx_assessments_date ON player_assessments(assessment_date DESC)`);
        console.log('V12 player assessments migration applied successfully.');
    } catch (err: any) {
        console.error('V12 migration failed:', err.message);
        throw err;
    }
}

// ─── V13 Migration: Standardize terms to Player Progression Phases ────────────
async function applyV13Migration(): Promise<void> {
    try {
        await AppDataSource.query(`
            UPDATE terms
            SET name = 'Foundation Phase'
            WHERE UPPER(TRIM(name)) IN ('FIRST', 'FIRST TERM', 'FOUNDATION')
        `);
        await AppDataSource.query(`
            UPDATE terms
            SET name = 'Development Phase'
            WHERE UPPER(TRIM(name)) IN ('SECOND', 'SECOND TERM', 'DEVELOPMENT')
        `);
        await AppDataSource.query(`
            UPDATE terms
            SET name = 'Championship Phase'
            WHERE UPPER(TRIM(name)) IN ('THIRD', 'THIRD TERM', 'CHAMPIONSHIP')
        `);
        console.log('V13 progression phases migration applied successfully.');
    } catch (err: any) {
        console.error('V13 migration failed:', err.message);
        throw err;
    }
}

// ─── V14 Migration: Invoice discount metadata & reconciliation ────────────────
async function applyV14Migration(): Promise<void> {
    try {
        await AppDataSource.query(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS gross_amount NUMERIC(12, 2)`);
        await AppDataSource.query(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_percent DOUBLE PRECISION NOT NULL DEFAULT 0.0`);
        await AppDataSource.query(`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00`);
        await AppDataSource.query(`UPDATE invoices SET gross_amount = total_amount WHERE gross_amount IS NULL`);

        // Reconcile any unsettled TUITION invoices on discounted accounts that were billed full centre tuition without discount
        await AppDataSource.query(`
            UPDATE invoices i
            SET
                gross_amount = i.total_amount,
                discount_percent = a.percent_discount,
                discount_amount = ROUND((i.total_amount * (a.percent_discount / 100.0))::numeric, 2),
                total_amount = ROUND((i.total_amount - (i.total_amount * (a.percent_discount / 100.0)))::numeric, 2),
                amount_due = ROUND((i.total_amount - (i.total_amount * (a.percent_discount / 100.0)))::numeric, 2)
            FROM accounts a, centres c
            WHERE i.account_player_id = a.id
              AND c.id = i.centre_id
              AND UPPER(i.category) = 'TUITION'
              AND i.status = 'UNSETTLED'
              AND a.discounted = TRUE
              AND a.percent_discount > 0
              AND i.discount_percent = 0
              AND ABS(i.total_amount - c.default_tuition_fee) < 0.01
        `);

        // Populate gross/discount metadata on already-discounted TUITION invoices
        await AppDataSource.query(`
            UPDATE invoices i
            SET
                gross_amount = c.default_tuition_fee,
                discount_percent = a.percent_discount,
                discount_amount = ROUND((c.default_tuition_fee - i.total_amount)::numeric, 2)
            FROM accounts a, centres c
            WHERE i.account_player_id = a.id
              AND c.id = i.centre_id
              AND UPPER(i.category) = 'TUITION'
              AND a.discounted = TRUE
              AND a.percent_discount > 0
              AND i.discount_percent = 0
              AND i.total_amount < c.default_tuition_fee
        `);

        console.log('V14 invoice discount migration applied successfully.');
    } catch (err: any) {
        console.error('V14 migration failed:', err.message);
        throw err;
    }
}

// ─── V15 Migration: Backfill missing active-term tuition invoices for mid-term registrations ───
async function applyV15Migration(): Promise<void> {
    try {
        const activeTerm = await AppDataSource.getRepository(Term).findOne({
            where: { isCurrentActive: true }
        });
        if (activeTerm) {
            await financialAuditService.generateTuitionInvoicesForTerm(activeTerm);
        }
        console.log('V15 active-term tuition backfill migration applied successfully.');
    } catch (err: any) {
        console.error('V15 migration failed:', err.message);
        throw err;
    }
}

// Database initialization & server bootup
AppDataSource.initialize()
    .then(async () => {
        console.log('PostgreSQL database connection initialized successfully.');
        await applyV10Migration();
        await applyV11Migration();
        await applyV12Migration();
        await applyV13Migration();
        await applyV14Migration();
        await applyV15Migration();
        app.listen(PORT, () => {
            console.log(`Node.js pfa-service-manager running on port ${PORT}`);
        });
    })
    .catch((err) => {
        console.error('Error during PostgreSQL database initialization:', err);
        process.exit(1);
    });

export default app;
