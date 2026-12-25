import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import auditLogRouter from '../AuditLogController';
import authRouter from '../AuthController';
import staffRouter from '../StaffController';
import portalRouter from '../PortalController';
import assessmentRouter from '../AssessmentController';
import { errorHandler } from '../../middleware/errorHandler';
import { getJwtSecret } from '../../middleware/auth';
import { sessionService } from '../../service/SessionService';
import { auditLogService } from '../../service/AuditLogService';
import { authService } from '../../service/AuthService';
import { staffService } from '../../service/StaffService';
import { portalService } from '../../service/PortalService';
import { assessmentService } from '../../service/AssessmentService';
import { AppError } from '../../error/AppError';

describe('AuditLogController & cross-role event instrumentation', () => {
    const createTestApp = () => {
        const app = express();
        app.use(express.json());
        app.use('/api/v1/admin/audit-logs', auditLogRouter);
        app.use('/api/v1/auth', authRouter);
        app.use('/api/v1/admin/staff', staffRouter);
        app.use('/api/v1/portal', portalRouter);
        app.use('/api/v1/assessments', assessmentRouter);
        app.use(errorHandler);
        return app;
    };

    const createAuthToken = (userId: number, username: string, roles: string[], centreId?: number) => {
        const session = sessionService.createSession(userId, username);
        return jwt.sign({ id: userId, username, roles, centreId: centreId ?? null, sid: session.sid }, getJwtSecret(), {
            expiresIn: '1h'
        });
    };

    beforeEach(() => {
        sessionService.clearAll();
    });

    afterEach(() => {
        jest.restoreAllMocks();
        sessionService.clearAll();
    });

    test('returns 401 when unauthenticated on admin audit log endpoints', async () => {
        const app = createTestApp();
        expect((await request(app).get('/api/v1/admin/audit-logs')).status).toBe(401);
        expect((await request(app).get('/api/v1/admin/audit-logs/summary')).status).toBe(401);
        expect((await request(app).get('/api/v1/admin/audit-logs/export')).status).toBe(401);
        expect((await request(app).get('/api/v1/admin/audit-logs/1')).status).toBe(401);
    });

    test.each([['ROLE_DIRECTOR'], ['ROLE_COACH'], ['ROLE_PARENT'], ['ROLE_PLAYER']])(
        'rejects %s with 403 Forbidden and logs ACCESS_DENIED',
        async (role) => {
            const logSpy = jest.spyOn(auditLogService, 'logFromRequest').mockResolvedValue(null);
            const token = createAuthToken(55, 'non_admin_user', [role]);
            const app = createTestApp();

            const res = await request(app)
                .get('/api/v1/admin/audit-logs')
                .set('Authorization', `Bearer ${token}`);

            expect(res.status).toBe(403);
            expect(logSpy).toHaveBeenCalledWith(
                expect.anything(),
                expect.objectContaining({
                    module: 'SECURITY',
                    action: 'ACCESS_DENIED',
                    status: 'FAILURE',
                    severity: 'WARNING'
                })
            );
        }
    );

    test('allows ROLE_ADMIN to list, summarize, inspect, and export audit logs', async () => {
        const token = createAuthToken(1, 'superadmin', ['ROLE_ADMIN']);
        const app = createTestApp();

        const listSpy = jest.spyOn(auditLogService, 'listLogs').mockResolvedValue({
            content: [{ id: 1, action: 'AUTH_LOGIN', actorRole: 'ADMIN', summary: 'Signed in' } as any],
            page: 0,
            size: 25,
            totalElements: 1,
            totalPages: 1
        });
        const summarySpy = jest.spyOn(auditLogService, 'getSummary').mockResolvedValue({
            days: 30,
            totals: { totalEvents: 10, successCount: 9, failureCount: 1, alertCount: 2, uniqueActors: 4 },
            byRole: [{ role: 'ADMIN', count: 5 }],
            byModule: [{ module: 'AUTH', count: 4 }],
            bySeverity: [{ severity: 'INFO', count: 8 }],
            availableActions: [{ action: 'AUTH_LOGIN', module: 'AUTH' }]
        });
        const detailSpy = jest.spyOn(auditLogService, 'getLogById').mockResolvedValue({
            id: 7,
            action: 'STAFF_STATUS_CHANGED',
            actorRole: 'ADMIN'
        } as any);
        const exportSpy = jest.spyOn(auditLogService, 'exportCsv').mockResolvedValue('ID,Action\n1,AUTH_LOGIN');
        const logSpy = jest.spyOn(auditLogService, 'logFromRequest').mockResolvedValue(null);

        const listRes = await request(app)
            .get('/api/v1/admin/audit-logs?role=COACH&module=ASSESSMENTS&page=0&size=25')
            .set('Authorization', `Bearer ${token}`);
        expect(listRes.status).toBe(200);
        expect(listSpy).toHaveBeenCalledWith(
            expect.objectContaining({ role: 'COACH', module: 'ASSESSMENTS', page: 0, size: 25 })
        );

        const summaryRes = await request(app)
            .get('/api/v1/admin/audit-logs/summary?days=7')
            .set('Authorization', `Bearer ${token}`);
        expect(summaryRes.status).toBe(200);
        expect(summarySpy).toHaveBeenCalledWith(7);

        const detailRes = await request(app)
            .get('/api/v1/admin/audit-logs/7')
            .set('Authorization', `Bearer ${token}`);
        expect(detailRes.status).toBe(200);
        expect(detailSpy).toHaveBeenCalledWith(7);

        const exportRes = await request(app)
            .get('/api/v1/admin/audit-logs/export?role=ADMIN')
            .set('Authorization', `Bearer ${token}`);
        expect(exportRes.status).toBe(200);
        expect(exportRes.headers['content-type']).toContain('text/csv');
        expect(exportSpy).toHaveBeenCalledWith(expect.objectContaining({ role: 'ADMIN' }));
        expect(logSpy).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ module: 'SECURITY', action: 'AUDIT_LOGS_EXPORTED' })
        );
    });

    test('records audit logs for successful and failed logins', async () => {
        const app = createTestApp();
        const logSpy = jest.spyOn(auditLogService, 'logFromRequest').mockResolvedValue(null);

        const playerToken = createAuthToken(22, 'player_bola', ['ROLE_PLAYER']);
        jest.spyOn(authService, 'login').mockResolvedValueOnce({
            token: playerToken,
            username: 'player_bola',
            requirePasswordChange: false,
            roles: ['ROLE_PLAYER'],
            centreId: null,
            centreName: null,
            sessionTimeoutMs: 300000,
            sessionExpiresAt: Date.now() + 300000
        });

        const okRes = await request(app)
            .post('/api/v1/auth/login')
            .send({ username: 'player_bola', password: 'secret' });
        expect(okRes.status).toBe(200);
        expect(logSpy).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                module: 'AUTH',
                action: 'AUTH_LOGIN',
                actorOverride: expect.objectContaining({ username: 'player_bola', roles: ['ROLE_PLAYER'] })
            })
        );

        jest.spyOn(authService, 'login').mockRejectedValueOnce(new AppError('Bad credentials', 401, 'Unauthorized'));
        const failRes = await request(app)
            .post('/api/v1/auth/login')
            .send({ username: 'unknown_user', password: 'wrong' });
        expect(failRes.status).toBe(401);
        expect(logSpy).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                module: 'AUTH',
                action: 'AUTH_LOGIN_FAILED',
                status: 'FAILURE',
                severity: 'WARNING'
            })
        );
    });

    test('records audit logs for Admin staff toggle, Parent child registration, and Coach assessment', async () => {
        const app = createTestApp();
        const logSpy = jest.spyOn(auditLogService, 'logFromRequest').mockResolvedValue(null);

        // 1. Admin toggles staff status
        const adminToken = createAuthToken(1, 'admin_user', ['ROLE_ADMIN']);
        jest.spyOn(staffService, 'toggleStaffStatus').mockResolvedValue({
            id: 14,
            username: 'coach_sam',
            enabled: false
        } as any);
        const staffRes = await request(app)
            .patch('/api/v1/admin/staff/14/status')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ enabled: false });
        expect(staffRes.status).toBe(200);
        expect(logSpy).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ module: 'STAFF', action: 'STAFF_STATUS_CHANGED', severity: 'WARNING' })
        );

        // 2. Parent registers child
        const parentToken = createAuthToken(30, 'parent_ngozi', ['ROLE_PARENT']);
        jest.spyOn(portalService, 'registerChildByParent').mockResolvedValue({
            id: 90,
            playerId: 'uuid-90',
            message: 'Child registered',
            consentFormId: 12,
            consentFormReference: 'PFA-CF-2026-0012'
        } as any);
        const parentRes = await request(app)
            .post('/api/v1/portal/parent/register-child')
            .set('Authorization', `Bearer ${parentToken}`)
            .send({ firstName: 'Tobi', lastName: 'Ade', username: 'tobi_ade', centreId: 1 });
        expect(parentRes.status).toBe(201);
        expect(logSpy).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ module: 'PLAYERS', action: 'CHILD_REGISTERED_BY_PARENT' })
        );

        // 3. Coach records assessment
        const coachToken = createAuthToken(15, 'coach_tunde', ['ROLE_COACH'], 2);
        jest.spyOn(assessmentService, 'createAssessment').mockResolvedValue({
            id: 77,
            playerName: 'Tobi Ade',
            centreId: 2,
            totalScore: 28
        } as any);
        const coachRes = await request(app)
            .post('/api/v1/assessments')
            .set('Authorization', `Bearer ${coachToken}`)
            .send({ playerId: 90, termId: 3 });
        expect(coachRes.status).toBe(201);
        expect(logSpy).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ module: 'ASSESSMENTS', action: 'ASSESSMENT_CREATED', centreId: 2 })
        );
    });
});
