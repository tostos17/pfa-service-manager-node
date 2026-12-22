import express from 'express';
import request from 'supertest';
import portalRouter from '../PortalController';
import testimonialRouter from '../TestimonialController';
import { errorHandler } from '../../middleware/errorHandler';
import { testimonialService } from '../../service/TestimonialService';

describe('TestimonialController Express routing', () => {
    const createTestApp = () => {
        const app = express();
        app.use(express.json());
        // Mirror the exact mount order in src/app.ts
        app.use('/api/v1/portal', portalRouter);
        app.use('/api/v1', testimonialRouter);
        app.use(errorHandler);
        return app;
    };

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('routes GET /api/v1/public/testimonials without returning 404', async () => {
        jest.spyOn(testimonialService, 'getPublicTestimonials').mockResolvedValue({
            items: [],
            summary: { totalApproved: 0, averageRating: 0, centres: [] },
            page: 0,
            size: 12,
            totalElements: 0,
            totalPages: 0
        });

        const res = await request(createTestApp()).get('/api/v1/public/testimonials');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
    });

    test('routes GET and POST /api/v1/portal/parent/testimonials past portalRouter to testimonialRouter (401 without JWT, not 404)', async () => {
        const app = createTestApp();
        const getRes = await request(app).get('/api/v1/portal/parent/testimonials');
        expect(getRes.status).toBe(401);

        const postRes = await request(app)
            .post('/api/v1/portal/parent/testimonials')
            .send({ content: 'Test testimonial content over twenty characters.' });
        expect(postRes.status).toBe(401);
    });

    test('routes GET and POST /api/v1/admin/testimonials (401 without JWT, not 404)', async () => {
        const app = createTestApp();
        const getRes = await request(app).get('/api/v1/admin/testimonials');
        expect(getRes.status).toBe(401);

        const postRes = await request(app)
            .post('/api/v1/admin/testimonials')
            .send({ authorName: 'Parent', content: 'Test testimonial content over twenty characters.' });
        expect(postRes.status).toBe(401);
    });
});
