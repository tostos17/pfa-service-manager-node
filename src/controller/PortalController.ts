import { Router } from 'express';
import { portalService } from '../service/PortalService';
import { auditLogService } from '../service/AuditLogService';
import { authenticateJwt, requireRoles } from '../middleware/auth';
import multer from 'multer';

const upload = multer({ storage: multer.memoryStorage() });
const router = Router();

// 1. Player Dashboard Endpoint
router.get('/player/dashboard', authenticateJwt, requireRoles(['PLAYER']), async (req: any, res, next) => {
    try {
        const userId = req.user.id;
        const result = await portalService.getPlayerDashboard(userId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// 2. Parent Dashboard Endpoint
router.get('/parent/dashboard', authenticateJwt, requireRoles(['PARENT']), async (req: any, res, next) => {
    try {
        const userId = req.user.id;
        const result = await portalService.getParentDashboard(userId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// 3. Parent Linked Child Details Endpoint
router.get('/parent/child/:id', authenticateJwt, requireRoles(['PARENT']), async (req: any, res, next) => {
    try {
        const parentUserId = req.user.id;
        const childId = parseInt(req.params.id);
        const result = await portalService.getParentChildDetails(parentUserId, childId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// 4. Parent Register Child/Ward Endpoint
// Registers the child linked to the authenticated parent and automatically generates a child consent form.
router.post(
    '/parent/register-child',
    authenticateJwt,
    requireRoles(['PARENT']),
    upload.single('passportPhoto'),
    async (req: any, res, next) => {
        try {
            const parentUserId = req.user.id;
            const file = req.file;
            const result = await portalService.registerChildByParent(
                parentUserId,
                req.body,
                file
                    ? {
                          buffer: file.buffer,
                          originalname: file.originalname,
                          mimetype: file.mimetype
                      }
                    : undefined
            );
            void auditLogService.logFromRequest(req, {
                centreId: req.body?.centreId ? Number(req.body.centreId) : null,
                module: 'PLAYERS',
                action: 'CHILD_REGISTERED_BY_PARENT',
                targetType: 'Player',
                targetId: result.id,
                targetLabel: `${req.body?.firstName || ''} ${req.body?.lastName || ''}`.trim() || req.body?.username,
                summary: `Parent ${req.user?.username || parentUserId} registered child ${req.body?.firstName || ''} ${req.body?.lastName || ''}`.trim(),
                metadata: {
                    playerId: result.playerId,
                    consentFormId: result.consentFormId,
                    consentFormReference: result.consentFormReference
                }
            });
            return res.status(201).json({
                success: true,
                message: result.message,
                body: {
                    id: result.id,
                    playerId: result.playerId,
                    consentFormId: result.consentFormId,
                    consentFormReference: result.consentFormReference
                }
            });
        } catch (err) {
            next(err);
        }
    }
);

export default router;

