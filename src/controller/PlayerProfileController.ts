import { Router } from 'express';
import { playerProfileService } from '../service/PlayerProfileService';
import { authenticateJwt, requireRoles, AuthenticatedRequest, isCrossCentreRole } from '../middleware/auth';
import { AppDataSource } from '../config/database';
import { Coach } from '../model/Coach';

const router = Router();

// Route mappings aligned with Java player profile endpoints
router.put('/create/:playerId', authenticateJwt, async (req, res, next) => {
    try {
        const result = await playerProfileService.createOrUpdateProfile(req.params.playerId, req.body);
        return res.json({ success: true, body: result, message: 'Profile updated' });
    } catch (err) {
        next(err);
    }
});

router.get('/all', authenticateJwt, requireRoles(['ADMIN', 'COACH', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const search = req.query.search as string | undefined;
        const pageNumber = parseInt(req.query.pageNumber as string || '0');
        const pageSize = parseInt(req.query.pageSize as string || '10');
        let centreId = req.query.centreId ? parseInt(req.query.centreId as string) : undefined;

        // Enforce server-side centre scoping for non-Admin/Director users (e.g., Coaches)
        if (!isCrossCentreRole(req.user?.roles)) {
            if (req.user?.centreId) {
                centreId = Number(req.user.centreId);
            } else if (req.user?.id) {
                const coach = await AppDataSource.getRepository(Coach).findOne({
                    where: { id: req.user.id },
                    relations: ['centre']
                });
                if (coach?.centre) {
                    centreId = Number(coach.centre.id);
                }
            }
        }

        const result = await playerProfileService.getAllPlayerProfiles(search, pageNumber, pageSize, centreId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/squadnumber', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const result = await playerProfileService.updateSquadNumber(req.body);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/height', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const result = await playerProfileService.updatePlayerHeight(req.body);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/weight', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const result = await playerProfileService.updatePlayerWeight(req.body);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/position', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const result = await playerProfileService.updatePlayerPosition(req.body);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/category', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const result = await playerProfileService.updatePlayerCategory(req.body);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/foot', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const result = await playerProfileService.updateDominantFoot(req.body);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.get('/:playerId/stats', authenticateJwt, async (req, res, next) => {
    try {
        const result = await playerProfileService.getPlayerStats(req.params.playerId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.get('/:playerId', authenticateJwt, async (req, res, next) => {
    try {
        const result = await playerProfileService.getProfileByPlayerId(req.params.playerId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

export default router;
