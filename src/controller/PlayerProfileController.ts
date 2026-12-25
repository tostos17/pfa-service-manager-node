import { Router } from 'express';
import { playerProfileService } from '../service/PlayerProfileService';
import { auditLogService } from '../service/AuditLogService';
import { authenticateJwt, requireRoles, AuthenticatedRequest, isCrossCentreRole } from '../middleware/auth';
import { AppDataSource } from '../config/database';
import { Coach } from '../model/Coach';

const router = Router();

// Route mappings aligned with Java player profile endpoints
router.put('/create/:playerId', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const result = await playerProfileService.createOrUpdateProfile(req.params.playerId, req.body);
        void auditLogService.logFromRequest(req, {
            module: 'PLAYERS',
            action: 'PLAYER_PROFILE_UPDATED',
            targetType: 'PlayerProfile',
            targetId: req.params.playerId,
            summary: `Updated profile for player ${req.params.playerId}`,
            metadata: { updatedFields: Object.keys(req.body || {}) }
        });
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

router.put('/squadnumber', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const result = await playerProfileService.updateSquadNumber(req.body);
        void auditLogService.logFromRequest(req, {
            module: 'PLAYERS',
            action: 'PLAYER_SQUAD_NUMBER_UPDATED',
            targetType: 'PlayerProfile',
            targetId: req.body?.playerId ?? req.body?.id,
            summary: `Updated squad number for player ${req.body?.playerId ?? req.body?.id ?? ''} to ${req.body?.squadNumber ?? req.body?.preferredJerseyNumber ?? ''}`.trim(),
            metadata: req.body
        });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/height', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const result = await playerProfileService.updatePlayerHeight(req.body);
        void auditLogService.logFromRequest(req, {
            module: 'PLAYERS',
            action: 'PLAYER_HEIGHT_UPDATED',
            targetType: 'PlayerProfile',
            targetId: req.body?.playerId ?? req.body?.id,
            summary: `Updated height for player ${req.body?.playerId ?? req.body?.id ?? ''}`.trim(),
            metadata: req.body
        });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/weight', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const result = await playerProfileService.updatePlayerWeight(req.body);
        void auditLogService.logFromRequest(req, {
            module: 'PLAYERS',
            action: 'PLAYER_WEIGHT_UPDATED',
            targetType: 'PlayerProfile',
            targetId: req.body?.playerId ?? req.body?.id,
            summary: `Updated weight for player ${req.body?.playerId ?? req.body?.id ?? ''}`.trim(),
            metadata: req.body
        });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/position', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const result = await playerProfileService.updatePlayerPosition(req.body);
        void auditLogService.logFromRequest(req, {
            module: 'PLAYERS',
            action: 'PLAYER_POSITION_UPDATED',
            targetType: 'PlayerProfile',
            targetId: req.body?.playerId ?? req.body?.id,
            summary: `Updated position for player ${req.body?.playerId ?? req.body?.id ?? ''} to ${req.body?.position || 'UNASSIGNED'}`.trim(),
            metadata: req.body
        });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/category', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const result = await playerProfileService.updatePlayerCategory(req.body);
        void auditLogService.logFromRequest(req, {
            module: 'PLAYERS',
            action: 'PLAYER_CATEGORY_UPDATED',
            targetType: 'PlayerProfile',
            targetId: req.body?.playerId ?? req.body?.id,
            summary: `Updated category for player ${req.body?.playerId ?? req.body?.id ?? ''}`.trim(),
            metadata: req.body
        });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/foot', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const result = await playerProfileService.updateDominantFoot(req.body);
        void auditLogService.logFromRequest(req, {
            module: 'PLAYERS',
            action: 'PLAYER_DOMINANT_FOOT_UPDATED',
            targetType: 'PlayerProfile',
            targetId: req.body?.playerId ?? req.body?.id,
            summary: `Updated dominant foot for player ${req.body?.playerId ?? req.body?.id ?? ''}`.trim(),
            metadata: req.body
        });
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
