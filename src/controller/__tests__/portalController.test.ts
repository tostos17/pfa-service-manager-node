import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import portalRouter from '../PortalController';
import authRouter from '../AuthController';
import { errorHandler } from '../../middleware/errorHandler';
import { getJwtSecret } from '../../middleware/auth';
import { sessionService } from '../../service/SessionService';
import { portalService, PortalService } from '../../service/PortalService';
import { authService } from '../../service/AuthService';
import { consentFormService } from '../../service/ConsentFormService';
import { AppError } from '../../error/AppError';

describe('Child registration consent form trigger', () => {
    const createTestApp = () => {
        const app = express();
        app.use(express.json());
        app.use('/api/v1/portal', portalRouter);
        app.use('/api/v1/auth', authRouter);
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

    test('POST /api/v1/portal/parent/register-child delegates to registerChildByParent and returns consent form details', async () => {
        const parentToken = createAuthToken(201, 'ngozi.okafor', ['ROLE_PARENT']);
        const registerSpy = jest.spyOn(portalService, 'registerChildByParent').mockResolvedValue({
            message: 'User chidi.okafor successfully registered',
            id: 501,
            playerId: 'uuid-501',
            consentFormId: 17,
            consentFormReference: 'PFA-CF-2026-A1B2C3'
        });

        const res = await request(createTestApp())
            .post('/api/v1/portal/parent/register-child')
            .set('Authorization', `Bearer ${parentToken}`)
            .send({
                username: 'chidi.okafor',
                firstName: 'Chidi',
                lastName: 'Okafor',
                dateOfBirth: '2014-06-15',
                healthy: 'true'
            });

        expect(res.status).toBe(201);
        expect(res.body).toEqual({
            success: true,
            message: 'User chidi.okafor successfully registered',
            body: {
                id: 501,
                playerId: 'uuid-501',
                consentFormId: 17,
                consentFormReference: 'PFA-CF-2026-A1B2C3'
            }
        });
        expect(registerSpy).toHaveBeenCalledWith(201, expect.objectContaining({ firstName: 'Chidi' }), undefined);
    });

    test('PortalService.registerChildByParent registers player and generates child consent form', async () => {
        const registerPlayerSpy = jest.spyOn(authService, 'registerPlayer').mockResolvedValue({
            message: 'User chidi.okafor successfully registered',
            player: {
                id: 501,
                playerId: 'uuid-501',
                parentId: 201,
                centreId: 1
            }
        });
        const generateConsentSpy = jest.spyOn(consentFormService, 'generateForChild').mockResolvedValue({
            id: 17,
            referenceNumber: 'PFA-CF-2026-A1B2C3'
        } as any);

        const service = new PortalService();
        const result = await service.registerChildByParent(201, {
            username: 'chidi.okafor',
            firstName: 'Chidi',
            lastName: 'Okafor',
            dateOfBirth: '2014-06-15',
            healthy: true
        });

        expect(registerPlayerSpy).toHaveBeenCalledWith(
            expect.objectContaining({ parentId: '201', firstName: 'Chidi' }),
            undefined,
            undefined,
            undefined
        );
        expect(generateConsentSpy).toHaveBeenCalledWith(501, 201, { mediaConsent: null });
        expect(result.consentFormId).toBe(17);
        expect(result.consentFormReference).toBe('PFA-CF-2026-A1B2C3');
    });

    test('PortalService.registerChildByParent rejects invalid mediaConsent before registering player', async () => {
        const registerPlayerSpy = jest.spyOn(authService, 'registerPlayer');
        const generateConsentSpy = jest.spyOn(consentFormService, 'generateForChild');

        const service = new PortalService();
        await expect(
            service.registerChildByParent(201, {
                username: 'chidi.okafor',
                firstName: 'Chidi',
                lastName: 'Okafor',
                mediaConsent: 'invalid-choice'
            })
        ).rejects.toThrow(AppError);

        expect(registerPlayerSpy).not.toHaveBeenCalled();
        expect(generateConsentSpy).not.toHaveBeenCalled();
    });

    test('POST /api/v1/auth/register/player does not generate a consent form', async () => {
        jest.spyOn(authService, 'registerPlayer').mockResolvedValue({
            message: 'User admin.registered successfully registered',
            player: {
                id: 502,
                playerId: 'uuid-502',
                parentId: 201,
                centreId: 1
            }
        });
        const generateConsentSpy = jest.spyOn(consentFormService, 'generateForChild');

        const res = await request(createTestApp())
            .post('/api/v1/auth/register/player')
            .send({
                username: 'admin.registered',
                firstName: 'Tunde',
                lastName: 'Adeyemi',
                parentId: '201'
            });

        expect(res.status).toBe(201);
        expect(generateConsentSpy).not.toHaveBeenCalled();
    });
});
