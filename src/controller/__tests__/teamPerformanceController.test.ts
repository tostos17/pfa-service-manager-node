import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import teamPerformanceRouter from '../TeamPerformanceController';
import { errorHandler } from '../../middleware/errorHandler';
import { getJwtSecret } from '../../middleware/auth';
import { sessionService } from '../../service/SessionService';
import { teamPerformanceService } from '../../service/TeamPerformanceService';
import { auditLogService } from '../../service/AuditLogService';

describe('TeamPerformanceController (/api/v1/admin/performance)', () => {
    const createTestApp = () => {
        const app = express();
        app.use(express.json());
        app.use('/api/v1/admin/performance', teamPerformanceRouter);
        app.use(errorHandler);
        return app;
    };

    const createAuthToken = (userId: number, username: string, roles: string[]) => {
        const session = sessionService.createSession(userId, username);
        return jwt.sign({ id: userId, username, roles, sid: session.sid }, getJwtSecret(), {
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

    test('returns 401 when unauthenticated', async () => {
        const app = createTestApp();
        expect((await request(app).get('/api/v1/admin/performance/overview')).status).toBe(401);
    });

    test.each([['ROLE_COACH'], ['ROLE_PARENT'], ['ROLE_PLAYER']])(
        'rejects %s with 403 Forbidden',
        async (role) => {
            jest.spyOn(auditLogService, 'logFromRequest').mockResolvedValue(null);
            const token = createAuthToken(77, 'restricted_user', [role]);
            const app = createTestApp();

            const res = await request(app)
                .get('/api/v1/admin/performance/overview')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(403);
        }
    );

    test.each([['ROLE_ADMIN'], ['ROLE_DIRECTOR']])(
        'allows %s and forwards filter query params cleanly',
        async (role) => {
            const token = createAuthToken(10, 'mgmt_user', [role]);
            const app = createTestApp();

            const spy = jest.spyOn(teamPerformanceService, 'getOverview').mockResolvedValue({
                meta: { scopeLabel: 'All Time' }
            } as any);

            const res = await request(app)
                .get('/api/v1/admin/performance/overview?termId=3&centreId=2&categoryId=1&matchType=COMPETITIVE')
                .set('Authorization', `Bearer ${token}`);

            expect(res.status).toBe(200);
            expect(spy).toHaveBeenCalledWith(
                expect.objectContaining({
                    termId: 3,
                    centreId: 2,
                    categoryId: 1,
                    matchType: 'COMPETITIVE',
                    allTime: false
                })
            );
        }
    );
});
