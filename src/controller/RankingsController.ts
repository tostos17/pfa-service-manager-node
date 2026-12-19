import { Router } from 'express';
import { authenticateJwt, AuthenticatedRequest, requireRoles } from '../middleware/auth';
import { rankingsService } from '../service/RankingsService';

const router = Router();

// Accessible to Admin, Director, Coach, and Player — explicitly restricted from Parents
router.get(
    '/termly',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR', 'COACH', 'PLAYER']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const termId = req.query.termId ? parseInt(String(req.query.termId), 10) : undefined;
            const centreId = req.query.centreId ? parseInt(String(req.query.centreId), 10) : undefined;
            const categoryId = req.query.categoryId ? parseInt(String(req.query.categoryId), 10) : undefined;

            const data = await rankingsService.getTermlyRankings({
                termId: termId !== undefined && !isNaN(termId) ? termId : undefined,
                centreId: centreId !== undefined && !isNaN(centreId) ? centreId : undefined,
                categoryId: categoryId !== undefined && !isNaN(categoryId) ? categoryId : undefined
            });

            return res.json({
                success: true,
                body: data
            });
        } catch (err) {
            next(err);
        }
    }
);

export default router;
