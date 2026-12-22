import { Router } from 'express';
import multer from 'multer';
import { testimonialService } from '../service/TestimonialService';
import { authenticateJwt, requireRoles, AuthenticatedRequest } from '../middleware/auth';
import { AppError } from '../error/AppError';

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024 // 5MB max avatar image
    }
});

const parseIdParam = (raw: string): number => {
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0) {
        throw new AppError('Invalid testimonial ID.', 400, 'Bad Request');
    }
    return id;
};

const router = Router();

// ─── PUBLIC WEBSITE FEED (No Auth Required) ───────────────────────────────────

router.get('/public/testimonials', async (req, res, next) => {
    try {
        const centreId = req.query.centreId ? Number(req.query.centreId) : undefined;
        const featuredOnly =
            req.query.featured === 'true' || req.query.featuredOnly === 'true';
        const page = req.query.page !== undefined ? Number(req.query.page) : 0;
        const size = req.query.size !== undefined ? Number(req.query.size) : 12;

        const result = await testimonialService.getPublicTestimonials({
            centreId: centreId && !Number.isNaN(centreId) ? centreId : undefined,
            featuredOnly,
            page: Number.isNaN(page) ? 0 : page,
            size: Number.isNaN(size) ? 12 : size
        });

        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// ─── PARENT PORTAL ROUTES (Authenticated Parent) ──────────────────────────────

router.get(
    '/portal/parent/testimonials',
    authenticateJwt,
    requireRoles(['PARENT']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const result = await testimonialService.getParentTestimonials(Number(req.user!.id));
            return res.json({ success: true, body: result });
        } catch (err) {
            next(err);
        }
    }
);

router.post(
    '/portal/parent/testimonials',
    authenticateJwt,
    requireRoles(['PARENT']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const created = await testimonialService.submitParentTestimonial(
                Number(req.user!.id),
                req.body || {}
            );
            return res.status(201).json({
                success: true,
                body: created,
                message:
                    'Thank you for sharing your story! Your testimonial has been submitted for academy review.'
            });
        } catch (err) {
            next(err);
        }
    }
);

router.put(
    '/portal/parent/testimonials/:id',
    authenticateJwt,
    requireRoles(['PARENT']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const id = parseIdParam(req.params.id);
            const updated = await testimonialService.updateParentTestimonial(
                Number(req.user!.id),
                id,
                req.body || {}
            );
            return res.json({
                success: true,
                body: updated,
                message: 'Your testimonial has been updated and submitted for review.'
            });
        } catch (err) {
            next(err);
        }
    }
);

router.delete(
    '/portal/parent/testimonials/:id',
    authenticateJwt,
    requireRoles(['PARENT']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const id = parseIdParam(req.params.id);
            await testimonialService.deleteParentTestimonial(Number(req.user!.id), id);
            return res.json({
                success: true,
                message: 'Your testimonial has been removed.'
            });
        } catch (err) {
            next(err);
        }
    }
);

// ─── ADMIN & DIRECTOR MANAGEMENT ROUTES ───────────────────────────────────────

router.get(
    '/admin/testimonials',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR']),
    async (req, res, next) => {
        try {
            const status = req.query.status as string | undefined;
            const centreId = req.query.centreId ? Number(req.query.centreId) : undefined;
            const featured = req.query.featured === 'true' ? true : undefined;
            const search = req.query.search as string | undefined;

            const result = await testimonialService.getAdminTestimonials({
                status,
                centreId: centreId && !Number.isNaN(centreId) ? centreId : undefined,
                featured,
                search
            });

            return res.json({ success: true, body: result });
        } catch (err) {
            next(err);
        }
    }
);

router.post(
    '/admin/testimonials',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR']),
    upload.single('avatar'),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const created = await testimonialService.adminCreateTestimonial(
                req.body || {},
                req.user?.id ? Number(req.user.id) : undefined,
                req.file
            );
            return res.status(201).json({
                success: true,
                body: created,
                message: 'Parent testimonial created successfully.'
            });
        } catch (err) {
            next(err);
        }
    }
);

// Reorder route must be registered before /:id
router.put(
    '/admin/testimonials/reorder',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR']),
    async (req, res, next) => {
        try {
            const orderedIds = Array.isArray(req.body?.orderedIds)
                ? req.body.orderedIds.map(Number)
                : [];
            const result = await testimonialService.reorderTestimonials(orderedIds);
            return res.json({
                success: true,
                body: result,
                message: 'Testimonial display order updated.'
            });
        } catch (err) {
            next(err);
        }
    }
);

router.put(
    '/admin/testimonials/:id',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR']),
    upload.single('avatar'),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const id = parseIdParam(req.params.id);
            const updated = await testimonialService.adminUpdateTestimonial(
                id,
                req.body || {},
                req.user?.id ? Number(req.user.id) : undefined,
                req.file
            );
            return res.json({
                success: true,
                body: updated,
                message: 'Parent testimonial updated successfully.'
            });
        } catch (err) {
            next(err);
        }
    }
);

router.patch(
    '/admin/testimonials/:id/moderate',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const id = parseIdParam(req.params.id);
            const updated = await testimonialService.moderateTestimonial(
                id,
                req.body || {},
                req.user?.id ? Number(req.user.id) : undefined
            );
            const actionMsg =
                updated.status === 'APPROVED'
                    ? 'Testimonial approved and published.'
                    : updated.status === 'REJECTED'
                      ? 'Testimonial marked as rejected.'
                      : 'Testimonial moved back to pending review.';
            return res.json({
                success: true,
                body: updated,
                message: actionMsg
            });
        } catch (err) {
            next(err);
        }
    }
);

router.patch(
    '/admin/testimonials/:id/status',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR']),
    async (req, res, next) => {
        try {
            const id = parseIdParam(req.params.id);
            const flags: { isActive?: boolean; isFeatured?: boolean } = {};

            if (req.body?.isActive !== undefined) {
                flags.isActive =
                    req.body.isActive === true || String(req.body.isActive).toLowerCase() === 'true';
            }
            if (req.body?.isFeatured !== undefined) {
                flags.isFeatured =
                    req.body.isFeatured === true || String(req.body.isFeatured).toLowerCase() === 'true';
            }

            if (flags.isActive === undefined && flags.isFeatured === undefined) {
                throw new AppError(
                    'Please specify isActive or isFeatured to update.',
                    400,
                    'Bad Request'
                );
            }

            const updated = await testimonialService.updateFlags(id, flags);
            return res.json({
                success: true,
                body: updated,
                message: 'Testimonial display settings updated.'
            });
        } catch (err) {
            next(err);
        }
    }
);

router.delete(
    '/admin/testimonials/:id',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR']),
    async (req, res, next) => {
        try {
            const id = parseIdParam(req.params.id);
            await testimonialService.deleteTestimonial(id);
            return res.json({
                success: true,
                message: 'Parent testimonial deleted.'
            });
        } catch (err) {
            next(err);
        }
    }
);

export default router;
