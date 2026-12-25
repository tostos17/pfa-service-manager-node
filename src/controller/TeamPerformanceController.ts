import { Router, Response, NextFunction } from 'express';
import { teamPerformanceService } from '../service/TeamPerformanceService';
import { authenticateJwt, requireRoles, AuthenticatedRequest } from '../middleware/auth';

const router = Router();

// Accessible to Management: Admin and Director
router.use(authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']));

const parseOptionalInt = (raw: unknown): number | undefined => {
    if (raw === undefined || raw === null || String(raw).trim() === '') return undefined;
    const parsed = parseInt(String(raw), 10);
    return isNaN(parsed) ? undefined : parsed;
};

router.get('/overview', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
        const result = await teamPerformanceService.getOverview({
            termId: parseOptionalInt(req.query.termId),
            sessionId: parseOptionalInt(req.query.sessionId),
            centreId: parseOptionalInt(req.query.centreId),
            categoryId: parseOptionalInt(req.query.categoryId),
            matchType: typeof req.query.matchType === 'string' ? req.query.matchType : undefined,
            dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
            dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
            allTime: req.query.allTime === 'true'
        });

        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

export default router;
