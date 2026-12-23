import express from 'express';
import request from 'supertest';
import parentOnboardingRouter from '../ParentOnboardingController';
import { errorHandler } from '../../middleware/errorHandler';
import { parentOnboardingService } from '../../service/ParentOnboardingService';

describe('ParentOnboardingController POST /api/v1/onboarding/parent/register', () => {
    const createTestApp = () => {
        const app = express();
        app.use(express.json());
        app.use('/api/v1/onboarding', parentOnboardingRouter);
        app.use(errorHandler);
        return app;
    };

    const validPayloadWithoutEmail = {
        title: 'Mr',
        firstName: 'Adebayo',
        lastName: 'Okafor',
        relationship: 'Father',
        address: '12 Victoria Island, Lagos',
        occupation: 'Engineer',
        username: 'adebayo.okafor',
        password: 'SecurePassword123!'
    };

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('allows self-onboarding registration when email is omitted', async () => {
        jest.spyOn(parentOnboardingService, 'decodeVerificationToken').mockReturnValue({
            tokenId: 42,
            phone: '+2348012345678'
        });
        const completeSpy = jest.spyOn(parentOnboardingService, 'completeRegistration').mockResolvedValue({
            message: 'Registration successful. Welcome, Adebayo!',
            parentId: 101
        });

        const res = await request(createTestApp())
            .post('/api/v1/onboarding/parent/register')
            .set('Authorization', 'Bearer valid-verification-token')
            .send(validPayloadWithoutEmail);

        expect(res.status).toBe(201);
        expect(res.body).toEqual({
            success: true,
            message: 'Registration successful. Welcome, Adebayo!',
            body: { parentId: 101 }
        });
        expect(completeSpy).toHaveBeenCalledWith(42, '+2348012345678', validPayloadWithoutEmail);
    });

    test('allows self-onboarding registration when email is blank or null', async () => {
        jest.spyOn(parentOnboardingService, 'decodeVerificationToken').mockReturnValue({
            tokenId: 42,
            phone: '+2348012345678'
        });
        const completeSpy = jest.spyOn(parentOnboardingService, 'completeRegistration').mockResolvedValue({
            message: 'Registration successful. Welcome, Adebayo!',
            parentId: 102
        });

        const app = createTestApp();

        const emptyEmailRes = await request(app)
            .post('/api/v1/onboarding/parent/register')
            .set('Authorization', 'Bearer valid-verification-token')
            .send({ ...validPayloadWithoutEmail, email: '' });

        expect(emptyEmailRes.status).toBe(201);

        const nullEmailRes = await request(app)
            .post('/api/v1/onboarding/parent/register')
            .set('Authorization', 'Bearer valid-verification-token')
            .send({ ...validPayloadWithoutEmail, email: null });

        expect(nullEmailRes.status).toBe(201);
        expect(completeSpy).toHaveBeenCalledTimes(2);
    });

    test('allows self-onboarding registration when email is provided', async () => {
        jest.spyOn(parentOnboardingService, 'decodeVerificationToken').mockReturnValue({
            tokenId: 42,
            phone: '+2348012345678'
        });
        const completeSpy = jest.spyOn(parentOnboardingService, 'completeRegistration').mockResolvedValue({
            message: 'Registration successful. Welcome, Adebayo!',
            parentId: 103
        });

        const payloadWithEmail = { ...validPayloadWithoutEmail, email: 'adebayo@example.com' };
        const res = await request(createTestApp())
            .post('/api/v1/onboarding/parent/register')
            .set('Authorization', 'Bearer valid-verification-token')
            .send(payloadWithEmail);

        expect(res.status).toBe(201);
        expect(completeSpy).toHaveBeenCalledWith(42, '+2348012345678', payloadWithEmail);
    });

    test('returns 400 without listing email when another required field is missing', async () => {
        jest.spyOn(parentOnboardingService, 'decodeVerificationToken').mockReturnValue({
            tokenId: 42,
            phone: '+2348012345678'
        });
        const completeSpy = jest.spyOn(parentOnboardingService, 'completeRegistration');

        const { address, ...missingAddressPayload } = validPayloadWithoutEmail;
        const res = await request(createTestApp())
            .post('/api/v1/onboarding/parent/register')
            .set('Authorization', 'Bearer valid-verification-token')
            .send(missingAddressPayload);

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(res.body.message).toBe('Missing required fields: firstName, lastName, address, username, password');
        expect(completeSpy).not.toHaveBeenCalled();
    });

    test('no longer exposes parent self-onboarding consent form endpoint (returns 404)', async () => {
        const res = await request(createTestApp()).get('/api/v1/onboarding/parent/101/consent-form');
        expect(res.status).toBe(404);
    });
});
