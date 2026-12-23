import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import consentFormRouter from '../ConsentFormController';
import { errorHandler } from '../../middleware/errorHandler';
import { getJwtSecret } from '../../middleware/auth';
import { sessionService } from '../../service/SessionService';
import { consentFormService } from '../../service/ConsentFormService';

describe('ConsentFormController (/api/v1/consent-forms)', () => {
    const createTestApp = () => {
        const app = express();
        app.use(express.json());
        app.use('/api/v1/consent-forms', consentFormRouter);
        app.use(errorHandler);
        return app;
    };

    const createAuthToken = (userId: number, username: string, roles: string[]) => {
        const session = sessionService.createSession(userId, username);
        return jwt.sign({ id: userId, username, roles, sid: session.sid }, getJwtSecret(), {
            expiresIn: '1h'
        });
    };

    const mockDetail: any = {
        id: 17,
        referenceNumber: 'PFA-CF-2026-A1B2C3',
        generatedAt: '2026-12-23T10:30:00.000Z',
        child: {
            id: 501,
            playerId: 'uuid-501',
            fullName: 'Chidi Emeka Okafor'
        },
        parent: {
            id: 201,
            fullName: 'Mrs Ngozi Okafor'
        },
        consent: {
            statement: 'Official statement',
            mediaConsent: null
        },
        signatureSection: {
            parentFullName: 'Mrs Ngozi Okafor',
            parentSignatureLabel: 'Parent / Guardian Signature',
            dateLabel: 'Date'
        }
    };

    beforeEach(() => {
        sessionService.clearAll();
    });

    afterEach(() => {
        jest.restoreAllMocks();
        sessionService.clearAll();
    });

    test('returns 401 when unauthenticated', async () => {
        const res = await request(createTestApp()).get('/api/v1/consent-forms');
        expect(res.status).toBe(401);
    });

    test.each([
        ['ROLE_PARENT'],
        ['ROLE_PLAYER'],
        ['ROLE_COACH']
    ])('rejects %s with 403 Forbidden', async (role) => {
        const token = createAuthToken(99, 'restricted_user', [role]);
        const app = createTestApp();

        const listRes = await request(app)
            .get('/api/v1/consent-forms')
            .set('Authorization', `Bearer ${token}`);
        expect(listRes.status).toBe(403);

        const detailRes = await request(app)
            .get('/api/v1/consent-forms/player/501')
            .set('Authorization', `Bearer ${token}`);
        expect(detailRes.status).toBe(403);

        const printRes = await request(app)
            .get('/api/v1/consent-forms/17/print')
            .set('Authorization', `Bearer ${token}`);
        expect(printRes.status).toBe(403);
    });

    test.each([
        ['ROLE_DIRECTOR'],
        ['ROLE_ADMIN']
    ])('allows %s to list, view, and print child consent forms', async (role) => {
        const token = createAuthToken(10, 'staff_user', [role]);
        jest.spyOn(consentFormService, 'listConsentForms').mockResolvedValue({
            content: [],
            pageable: { pageNumber: 0, pageSize: 20 },
            totalElements: 0,
            totalPages: 0
        });
        jest.spyOn(consentFormService, 'getConsentFormById').mockResolvedValue(mockDetail);
        jest.spyOn(consentFormService, 'getConsentFormByPlayerIdentifier').mockResolvedValue(mockDetail);
        jest.spyOn(consentFormService, 'getPrintableHtmlById').mockResolvedValue('<html><body>Consent Print</body></html>');
        jest.spyOn(consentFormService, 'getPrintableHtmlByPlayerIdentifier').mockResolvedValue('<html><body>Child Consent Print</body></html>');

        const app = createTestApp();

        const listRes = await request(app)
            .get('/api/v1/consent-forms?search=Chidi&centreId=1')
            .set('Authorization', `Bearer ${token}`);
        expect(listRes.status).toBe(200);
        expect(listRes.body.success).toBe(true);

        const byIdRes = await request(app)
            .get('/api/v1/consent-forms/17')
            .set('Authorization', `Bearer ${token}`);
        expect(byIdRes.status).toBe(200);
        expect(byIdRes.body.body.referenceNumber).toBe('PFA-CF-2026-A1B2C3');

        const byPlayerRes = await request(app)
            .get('/api/v1/consent-forms/player/uuid-501')
            .set('Authorization', `Bearer ${token}`);
        expect(byPlayerRes.status).toBe(200);
        expect(byPlayerRes.body.body.child.fullName).toBe('Chidi Emeka Okafor');

        const printByIdRes = await request(app)
            .get(`/api/v1/consent-forms/17/print?token=${encodeURIComponent(token)}`);
        expect(printByIdRes.status).toBe(200);
        expect(printByIdRes.headers['content-type']).toContain('text/html');
        expect(printByIdRes.text).toContain('Consent Print');

        const printByPlayerRes = await request(app)
            .get('/api/v1/consent-forms/player/501/print')
            .set('Authorization', `Bearer ${token}`);
        expect(printByPlayerRes.status).toBe(200);
        expect(printByPlayerRes.headers['content-type']).toContain('text/html');
        expect(printByPlayerRes.text).toContain('Child Consent Print');
    });

    test('returns 400 when :id is not a valid integer', async () => {
        const token = createAuthToken(10, 'admin', ['ROLE_ADMIN']);
        const res = await request(createTestApp())
            .get('/api/v1/consent-forms/not-a-number')
            .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
    });
});
