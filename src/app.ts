import 'reflect-metadata';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { AppDataSource } from './config/database';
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
import carouselRouter from './controller/CarouselController';
import analyticsRouter from './controller/AnalyticsController';
import categoryRouter from './controller/CategoryController';
import trainingRouter from './controller/TrainingController';
import portalRouter from './controller/PortalController';
import staffRouter from './controller/StaffController';
import parentOnboardingRouter from './controller/ParentOnboardingController';
import centreRouter from './controller/CentreController';
import assessmentRouter from './controller/AssessmentController';
import rankingsRouter from './controller/RankingsController';
import physicalMetricRouter from './controller/PhysicalMetricController';
import testimonialRouter from './controller/TestimonialController';
import consentFormRouter from './controller/ConsentFormController';
import auditLogRouter from './controller/AuditLogController';
import playerCvRouter from './controller/PlayerCvController';
import teamPerformanceRouter from './controller/TeamPerformanceController';
import { physicalMetricService } from './service/PhysicalMetricService';
import { testimonialService } from './service/TestimonialService';
import { consentFormService } from './service/ConsentFormService';
import { billingService } from './service/BillingService';
import { auditLogService } from './service/AuditLogService';
import { playerCvService } from './service/PlayerCvService';
import { teamPerformanceService } from './service/TeamPerformanceService';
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
app.use('/api/v1/admin/audit-logs', auditLogRouter);
app.use('/api/v1/admin/player-cvs', playerCvRouter);
app.use('/api/v1/admin/performance', teamPerformanceRouter);
app.use('/api/v1/onboarding', parentOnboardingRouter);
app.use('/api/v1/consent-forms', consentFormRouter);
app.use('/api/v1/centres', centreRouter);
app.use('/api/v1/assessments', assessmentRouter);
app.use('/api/v1/rankings', rankingsRouter);
app.use('/api/v1/physical-metrics', physicalMetricRouter);
app.use('/api/v1', infoHubRouter);
app.use('/api/v1', carouselRouter);
app.use('/api/v1', testimonialRouter);
app.use('/api/v1', analyticsRouter);

// Global Error Handler
app.use(errorHandler);

// Database initialization & server bootup
AppDataSource.initialize()
    .then(async () => {
        console.log('PostgreSQL database connection initialized successfully.');
        try {
            await physicalMetricService.ensureTableExists();
        } catch (err) {
            console.error('Warning: failed to ensure player_physical_records table on startup:', err);
        }
        try {
            await testimonialService.ensureTableExists();
        } catch (err) {
            console.error('Warning: failed to ensure parent_testimonials table on startup:', err);
        }
        try {
            await consentFormService.ensureTableExists();
        } catch (err) {
            console.error('Warning: failed to ensure child_consent_forms table on startup:', err);
        }
        try {
            await billingService.ensureAdjustmentSchemaExists();
        } catch (err) {
            console.error('Warning: failed to ensure invoice_adjustments schema on startup:', err);
        }
        try {
            await auditLogService.ensureTableExists();
        } catch (err) {
            console.error('Warning: failed to ensure audit_logs table on startup:', err);
        }
        try {
            await playerCvService.ensureTableExists();
        } catch (err) {
            console.error('Warning: failed to ensure player_cvs table on startup:', err);
        }
        try {
            await teamPerformanceService.ensureMatchCentreColumnExists();
        } catch (err) {
            console.error('Warning: failed to ensure matches.centre_id column on startup:', err);
        }
        try {
            await AppDataSource.query('ALTER TABLE parents ALTER COLUMN email DROP NOT NULL');
        } catch (err) {
            console.error('Warning: failed to ensure nullable parents.email column on startup:', err);
        }
        try {
            await AppDataSource.query('ALTER TABLE player_profiles ALTER COLUMN position DROP NOT NULL');
        } catch (err) {
            console.error('Warning: failed to ensure nullable player_profiles.position column on startup:', err);
        }
        app.listen(PORT, () => {
            console.log(`Node.js pfa-service-manager running on port ${PORT}`);
        });
    })
    .catch((err) => {
        console.error('Error during PostgreSQL database initialization:', err);
        process.exit(1);
    });

export default app;
