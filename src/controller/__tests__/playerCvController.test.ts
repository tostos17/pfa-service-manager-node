import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import playerCvRouter from '../PlayerCvController';
import { errorHandler } from '../../middleware/errorHandler';
import { getJwtSecret } from '../../middleware/auth';
import { sessionService } from '../../service/SessionService';
import { playerCvService } from '../../service/PlayerCvService';
import { auditLogService } from '../../service/AuditLogService';

describe('PlayerCvController (/api/v1/admin/player-cvs)', () => {
    const createTestApp = () => {
        const app = express();
        app.use(express.json());
        app.use('/api/v1/admin/player-cvs', playerCvRouter);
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
        expect((await request(app).get('/api/v1/admin/player-cvs')).status).toBe(401);
        expect((await request(app).get('/api/v1/admin/player-cvs/42')).status).toBe(401);
        expect((await request(app).put('/api/v1/admin/player-cvs/42').send({})).status).toBe(401);
        expect((await request(app).get('/api/v1/admin/player-cvs/42/print')).status).toBe(401);
    });

    test.each([['ROLE_DIRECTOR'], ['ROLE_COACH'], ['ROLE_PARENT'], ['ROLE_PLAYER']])(
        'rejects %s with 403 Forbidden',
        async (role) => {
            jest.spyOn(auditLogService, 'logFromRequest').mockResolvedValue(null);
            const token = createAuthToken(80, 'non_admin', [role]);
            const app = createTestApp();

            expect(
                (await request(app).get('/api/v1/admin/player-cvs').set('Authorization', `Bearer ${token}`)).status
            ).toBe(403);
            expect(
                (await request(app).get('/api/v1/admin/player-cvs/42').set('Authorization', `Bearer ${token}`)).status
            ).toBe(403);
            expect(
                (
                    await request(app)
                        .put('/api/v1/admin/player-cvs/42')
                        .set('Authorization', `Bearer ${token}`)
                        .send({ headline: 'Test' })
                ).status
            ).toBe(403);
            expect(
                (await request(app).get('/api/v1/admin/player-cvs/42/print').set('Authorization', `Bearer ${token}`))
                    .status
            ).toBe(403);
        }
    );

    test('allows ROLE_ADMIN to list, retrieve, update, and print player CVs with audit logging', async () => {
        const token = createAuthToken(1, 'academy_admin', ['ROLE_ADMIN']);
        const app = createTestApp();

        const listSpy = jest.spyOn(playerCvService, 'listCvRoster').mockResolvedValue({
            content: [{ id: 42, fullName: 'Samuel Eze', joinedMonthYear: 'February 2023', totalCaps: 19, totalGoals: 10 } as any],
            page: 0,
            size: 20,
            totalElements: 1,
            totalPages: 1
        });

        const fakeCv: any = {
            player: { id: 42, fullName: 'Samuel Eze', centre: { id: 1, name: 'HQ' } },
            tenure: { joinedMonthYear: 'February 2023', isOverridden: true },
            stats: { totalCaps: 19, totalGoals: 10, totalAssists: 8 },
            editorial: {
                referenceCode: 'PFA-CV-2026-0042-AB12',
                sectionConfig: { showPersonalContact: false },
                templateTheme: 'CLASSIC_NAVY'
            }
        };

        const getSpy = jest.spyOn(playerCvService, 'getPlayerCv').mockResolvedValue(fakeCv);
        const upsertSpy = jest.spyOn(playerCvService, 'upsertPlayerCv').mockResolvedValue(fakeCv);
        const printSpy = jest.spyOn(playerCvService, 'renderPrintableCvHtml').mockResolvedValue('<html>CV</html>');
        const logSpy = jest.spyOn(auditLogService, 'logFromRequest').mockResolvedValue(null);

        const listRes = await request(app)
            .get('/api/v1/admin/player-cvs?search=Samuel&centreId=1')
            .set('Authorization', `Bearer ${token}`);
        expect(listRes.status).toBe(200);
        expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ search: 'Samuel', centreId: 1 }));

        const getRes = await request(app)
            .get('/api/v1/admin/player-cvs/42')
            .set('Authorization', `Bearer ${token}`);
        expect(getRes.status).toBe(200);
        expect(getSpy).toHaveBeenCalledWith('42');

        const putRes = await request(app)
            .put('/api/v1/admin/player-cvs/42')
            .set('Authorization', `Bearer ${token}`)
            .send({ headline: 'Playmaker', joinedDateOverride: '2023-02' });
        expect(putRes.status).toBe(200);
        expect(upsertSpy).toHaveBeenCalledWith('42', { headline: 'Playmaker', joinedDateOverride: '2023-02' }, 1);
        expect(logSpy).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ module: 'PLAYER_CV', action: 'PLAYER_CV_UPDATED' })
        );

        const printRes = await request(app)
            .get('/api/v1/admin/player-cvs/42/print')
            .set('Authorization', `Bearer ${token}`);
        expect(printRes.status).toBe(200);
        expect(printRes.headers['content-type']).toContain('text/html');
        expect(printSpy).toHaveBeenCalledWith('42');
        expect(logSpy).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ module: 'PLAYER_CV', action: 'PLAYER_CV_PRINTED' })
        );

        const uploadPhotoSpy = jest.spyOn(playerCvService, 'uploadCvPhoto').mockResolvedValue(fakeCv);
        const clearPhotoSpy = jest.spyOn(playerCvService, 'clearCvPhoto').mockResolvedValue(fakeCv);

        const uploadRes = await request(app)
            .post('/api/v1/admin/player-cvs/42/photo')
            .set('Authorization', `Bearer ${token}`)
            .attach('photo', Buffer.from([0xff, 0xd8, 0xff]), { filename: 'action.jpg', contentType: 'image/jpeg' });
        expect(uploadRes.status).toBe(200);
        expect(uploadPhotoSpy).toHaveBeenCalledWith(
            '42',
            expect.objectContaining({ originalname: 'action.jpg', mimetype: 'image/jpeg' }),
            1
        );
        expect(logSpy).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ module: 'PLAYER_CV', action: 'PLAYER_CV_PHOTO_UPLOADED' })
        );

        const deletePhotoRes = await request(app)
            .delete('/api/v1/admin/player-cvs/42/photo')
            .set('Authorization', `Bearer ${token}`);
        expect(deletePhotoRes.status).toBe(200);
        expect(clearPhotoSpy).toHaveBeenCalledWith('42', 1);
        expect(logSpy).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ module: 'PLAYER_CV', action: 'PLAYER_CV_PHOTO_REMOVED' })
        );
    });
});
