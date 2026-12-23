import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import billingRouter from '../BillingController';
import authRouter from '../AuthController';
import { errorHandler } from '../../middleware/errorHandler';
import { getJwtSecret } from '../../middleware/auth';
import { sessionService } from '../../service/SessionService';
import { billingService } from '../../service/BillingService';
import { authService } from '../../service/AuthService';

describe('Billing invoice adjustments & proration endpoints', () => {
    const createTestApp = () => {
        const app = express();
        app.use(express.json());
        app.use('/api/v1/finance', billingRouter);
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

    test('returns 401 when unauthenticated on adjustment and proration routes', async () => {
        const app = createTestApp();
        expect((await request(app).get('/api/v1/finance/invoices/42/proration-preview')).status).toBe(401);
        expect((await request(app).get('/api/v1/finance/invoices/42/adjustments')).status).toBe(401);
        expect((await request(app).post('/api/v1/finance/invoices/42/adjustments').send({})).status).toBe(401);
        expect((await request(app).post('/api/v1/finance/invoices/42/adjustments/7/reverse').send({})).status).toBe(401);
    });

    test.each([['ROLE_PARENT'], ['ROLE_PLAYER'], ['ROLE_COACH']])(
        'rejects %s with 403 Forbidden on adjustment and proration routes',
        async (role) => {
            const token = createAuthToken(99, 'restricted_user', [role]);
            const app = createTestApp();

            expect(
                (
                    await request(app)
                        .get('/api/v1/finance/invoices/42/proration-preview')
                        .set('Authorization', `Bearer ${token}`)
                ).status
            ).toBe(403);

            expect(
                (
                    await request(app)
                        .get('/api/v1/finance/invoices/42/adjustments')
                        .set('Authorization', `Bearer ${token}`)
                ).status
            ).toBe(403);

            expect(
                (
                    await request(app)
                        .post('/api/v1/finance/invoices/42/adjustments')
                        .set('Authorization', `Bearer ${token}`)
                        .send({ type: 'LATE_ENROLLMENT', targetAmount: 20000, reason: 'Late joiner' })
                ).status
            ).toBe(403);

            expect(
                (
                    await request(app)
                        .post('/api/v1/finance/invoices/42/adjustments/7/reverse')
                        .set('Authorization', `Bearer ${token}`)
                        .send({ reason: 'Mistake' })
                ).status
            ).toBe(403);
        }
    );

    test.each([['ROLE_ADMIN'], ['ROLE_DIRECTOR']])(
        'allows %s to preview proration, list, apply, and reverse invoice adjustments',
        async (role) => {
            const token = createAuthToken(7, 'finance_officer', [role]);
            const app = createTestApp();

            const previewSpy = jest
                .spyOn(billingService, 'getInvoiceProrationPreview')
                .mockResolvedValue({
                    invoiceId: 42,
                    suggestedTargetAmount: 17500,
                    suggestedAdjustmentAmount: 17500,
                    resultingStatus: 'UNSETTLED'
                } as any);

            const listSpy = jest.spyOn(billingService, 'getInvoiceAdjustments').mockResolvedValue([
                { id: 1, type: 'LATE_ENROLLMENT', amount: 17500, reason: 'Joined mid-term', reversed: false }
            ] as any);

            const applySpy = jest.spyOn(billingService, 'applyInvoiceAdjustment').mockResolvedValue({
                adjustment: { id: 1, type: 'FULL_WAIVER', amount: 35000, reason: 'Trial waiver' },
                invoice: { invoiceId: 42, status: 'WAIVED', totalAmount: 0, amountDue: 0, adjustmentAmount: 35000 }
            } as any);

            const reverseSpy = jest.spyOn(billingService, 'reverseInvoiceAdjustment').mockResolvedValue({
                reversal: { id: 2, type: 'REVERSAL', amount: -35000, reversedAdjustmentId: 1 },
                invoice: { invoiceId: 42, status: 'UNSETTLED', totalAmount: 35000, amountDue: 35000, adjustmentAmount: 0 }
            } as any);

            const previewRes = await request(app)
                .get('/api/v1/finance/invoices/42/proration-preview?effectiveDate=2026-02-20&roundingIncrement=1000')
                .set('Authorization', `Bearer ${token}`);
            expect(previewRes.status).toBe(200);
            expect(previewSpy).toHaveBeenCalledWith(42, '2026-02-20', 1000);

            const listRes = await request(app)
                .get('/api/v1/finance/invoices/42/adjustments')
                .set('Authorization', `Bearer ${token}`);
            expect(listRes.status).toBe(200);
            expect(listSpy).toHaveBeenCalledWith(42);

            const applyRes = await request(app)
                .post('/api/v1/finance/invoices/42/adjustments')
                .set('Authorization', `Bearer ${token}`)
                .send({ waiveFull: true, reason: 'Trial waiver' });
            expect(applyRes.status).toBe(201);
            expect(applyRes.body.body.invoice.status).toBe('WAIVED');
            expect(applySpy).toHaveBeenCalledWith(
                42,
                { waiveFull: true, reason: 'Trial waiver' },
                { id: 7, username: 'finance_officer' }
            );

            const reverseRes = await request(app)
                .post('/api/v1/finance/invoices/42/adjustments/1/reverse')
                .set('Authorization', `Bearer ${token}`)
                .send({ reason: 'Applied to wrong invoice' });
            expect(reverseRes.status).toBe(201);
            expect(reverseRes.body.body.invoice.status).toBe('UNSETTLED');
            expect(reverseSpy).toHaveBeenCalledWith(
                42,
                1,
                'Applied to wrong invoice',
                { id: 7, username: 'finance_officer' }
            );
        }
    );

    test('blocks unauthenticated or non-admin initialTuitionAdjustment on /api/v1/auth/register/player', async () => {
        const app = createTestApp();
        const registerSpy = jest.spyOn(authService, 'registerPlayer');

        const unauthRes = await request(app)
            .post('/api/v1/auth/register/player')
            .send({
                username: 'newplayer',
                firstName: 'Ada',
                lastName: 'Obi',
                waiveCurrentTermTuition: true
            });
        expect(unauthRes.status).toBe(403);
        expect(registerSpy).not.toHaveBeenCalled();

        const parentToken = createAuthToken(50, 'parent_user', ['ROLE_PARENT']);
        const parentRes = await request(app)
            .post('/api/v1/auth/register/player')
            .set('Authorization', `Bearer ${parentToken}`)
            .send({
                username: 'newplayer',
                firstName: 'Ada',
                lastName: 'Obi',
                initialTuitionAdjustment: { type: 'LATE_ENROLLMENT', targetAmount: 15000, reason: 'Self discount' }
            });
        expect(parentRes.status).toBe(403);
        expect(registerSpy).not.toHaveBeenCalled();
    });

    test('allows authenticated Admin/Director initialTuitionAdjustment on /api/v1/auth/register/player', async () => {
        const app = createTestApp();
        const adminToken = createAuthToken(10, 'academy_admin', ['ROLE_ADMIN']);
        const registerSpy = jest.spyOn(authService, 'registerPlayer').mockResolvedValue({
            message: 'User newplayer successfully registered',
            player: { id: 101, playerId: 'uuid-101', parentId: null, centreId: 1 },
            initialTuitionInvoice: {
                invoiceId: 88,
                grossAmount: 35000,
                adjustmentAmount: 15000,
                totalAmount: 20000,
                amountDue: 20000,
                status: 'UNSETTLED'
            }
        });

        const res = await request(app)
            .post('/api/v1/auth/register/player')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
                username: 'newplayer',
                firstName: 'Ada',
                lastName: 'Obi',
                initialTuitionAdjustment: {
                    type: 'LATE_ENROLLMENT',
                    targetAmount: 20000,
                    reason: 'Enrolled mid-term'
                }
            });

        expect(res.status).toBe(201);
        expect(res.body.body.invoice.totalAmount).toBe(20000);
        expect(registerSpy).toHaveBeenCalledWith(
            expect.objectContaining({ username: 'newplayer' }),
            undefined,
            undefined,
            undefined,
            {
                allowInitialTuitionAdjustment: true,
                actor: { id: 10, username: 'academy_admin' }
            }
        );
    });
});
