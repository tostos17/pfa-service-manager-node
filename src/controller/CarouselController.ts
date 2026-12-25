import { Router } from 'express';
import multer from 'multer';
import { carouselService } from '../service/CarouselService';
import { auditLogService } from '../service/AuditLogService';
import { authenticateJwt, requireRoles, AuthenticatedRequest } from '../middleware/auth';

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024 // 10MB per image
    }
});

const router = Router();

// Public website carousel feed (no auth required)
router.get('/public/carousel', async (_req, res, next) => {
    try {
        const slides = await carouselService.getPublicSlides();
        return res.json({ success: true, body: slides });
    } catch (err) {
        next(err);
    }
});

// Admin / Director management routes
router.get('/admin/carousel', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (_req, res, next) => {
    try {
        const slides = await carouselService.getAllSlides();
        return res.json({ success: true, body: slides });
    } catch (err) {
        next(err);
    }
});

// Bulk or single drag-and-drop image upload directly into the carousel
router.post(
    '/admin/carousel/upload',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR']),
    upload.array('images', 10),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const files = (req.files as Express.Multer.File[]) || [];
            const slides = await carouselService.uploadAndCreateSlides(files, req.body || {}, req.user?.id);
            void auditLogService.logFromRequest(req, {
                module: 'CAROUSEL',
                action: 'CAROUSEL_SLIDES_UPLOADED',
                targetType: 'CarouselSlide',
                summary: `Uploaded ${slides.length} website carousel slide${slides.length === 1 ? '' : 's'}`,
                metadata: { count: slides.length, slideIds: slides.map((s: any) => s.id) }
            });
            return res.status(201).json({
                success: true,
                body: slides,
                message: `${slides.length} slide${slides.length === 1 ? '' : 's'} added to carousel.`
            });
        } catch (err) {
            next(err);
        }
    }
);

// Create slide from an image URL (e.g., Canva/CDN link)
router.post('/admin/carousel', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const slide = await carouselService.createSlide(req.body || {}, req.user?.id);
        void auditLogService.logFromRequest(req, {
            module: 'CAROUSEL',
            action: 'CAROUSEL_SLIDE_CREATED',
            targetType: 'CarouselSlide',
            targetId: slide?.id,
            targetLabel: slide?.title || req.body?.title,
            summary: `Created website carousel slide '${slide?.title || `#${slide?.id}`}'`
        });
        return res.status(201).json({
            success: true,
            body: slide,
            message: 'Carousel slide added successfully.'
        });
    } catch (err) {
        next(err);
    }
});

// Reorder slides (must come before /:id route)
router.put('/admin/carousel/reorder', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(Number) : [];
        const slides = await carouselService.reorderSlides(orderedIds);
        void auditLogService.logFromRequest(req, {
            module: 'CAROUSEL',
            action: 'CAROUSEL_SLIDES_REORDERED',
            targetType: 'CarouselSlide',
            summary: `Reordered ${orderedIds.length} website carousel slides`,
            metadata: { orderedIds }
        });
        return res.json({
            success: true,
            body: slides,
            message: 'Carousel order updated.'
        });
    } catch (err) {
        next(err);
    }
});

// Update slide metadata and/or swap image file
router.put(
    '/admin/carousel/:id',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR']),
    upload.single('image'),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const id = parseInt(req.params.id, 10);
            const slide = await carouselService.updateSlide(id, req.body || {}, req.file);
            void auditLogService.logFromRequest(req, {
                module: 'CAROUSEL',
                action: 'CAROUSEL_SLIDE_UPDATED',
                targetType: 'CarouselSlide',
                targetId: id,
                targetLabel: slide?.title,
                summary: `Updated website carousel slide #${id}`
            });
            return res.json({
                success: true,
                body: slide,
                message: 'Carousel slide updated.'
            });
        } catch (err) {
            next(err);
        }
    }
);

// One-click show / hide toggle
router.patch('/admin/carousel/:id/status', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        const rawActive = req.body?.isActive ?? req.query?.isActive;
        const isActive = rawActive === true || String(rawActive).toLowerCase() === 'true';
        const slide = await carouselService.toggleSlideActive(id, isActive);
        void auditLogService.logFromRequest(req, {
            module: 'CAROUSEL',
            action: 'CAROUSEL_SLIDE_STATUS_CHANGED',
            targetType: 'CarouselSlide',
            targetId: id,
            targetLabel: slide?.title,
            summary: `${isActive ? 'Published' : 'Hid'} website carousel slide #${id}`,
            metadata: { isActive }
        });
        return res.json({
            success: true,
            body: slide,
            message: isActive ? 'Slide is now visible on the website.' : 'Slide hidden from the website.'
        });
    } catch (err) {
        next(err);
    }
});

router.delete('/admin/carousel/:id', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        await carouselService.deleteSlide(id);
        void auditLogService.logFromRequest(req, {
            module: 'CAROUSEL',
            action: 'CAROUSEL_SLIDE_DELETED',
            targetType: 'CarouselSlide',
            targetId: id,
            severity: 'WARNING',
            summary: `Deleted website carousel slide #${id}`
        });
        return res.json({ success: true, message: 'Carousel slide deleted.' });
    } catch (err) {
        next(err);
    }
});

export default router;
