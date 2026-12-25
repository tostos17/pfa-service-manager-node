import { Router } from 'express';
import { playerDataService } from '../service/PlayerDataService';
import { auditLogService } from '../service/AuditLogService';
import multer from 'multer';
import { authenticateJwt, AuthenticatedRequest, requireRoles } from '../middleware/auth';

const upload = multer({ storage: multer.memoryStorage() });
const router = Router();

router.put('/:playerId/passport', authenticateJwt, upload.single('passportPhoto'), async (req: AuthenticatedRequest, res, next) => {
    try {
        const file = req.file;
        if (!file) {
            throw new Error('No file uploaded.');
        }
        const updatedUrl = await playerDataService.updatePlayerPassport(
            req.params.playerId,
            file.buffer,
            file.originalname,
            file.mimetype
        );
        void auditLogService.logFromRequest(req, {
            module: 'PLAYERS',
            action: 'PLAYER_PASSPORT_UPDATED',
            targetType: 'Player',
            targetId: req.params.playerId,
            summary: `Updated passport photo for player ${req.params.playerId}`,
            metadata: { fileName: file.originalname, mimeType: file.mimetype }
        });
        return res.send(updatedUrl);
    } catch (err) {
        next(err);
    }
});

router.get('/', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const page = parseInt(req.query.page as string || '0');
        const size = parseInt(req.query.size as string || '20');
        const centreId = req.query.centreId ? parseInt(req.query.centreId as string) : undefined;

        const result = await playerDataService.getPlayers(page, size, centreId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.put('/:id/centre', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const { centreId } = req.body;
        const result = await playerDataService.updatePlayerCentre(id, centreId);
        void auditLogService.logFromRequest(req, {
            centreId: centreId ? Number(centreId) : null,
            module: 'PLAYERS',
            action: 'PLAYER_CENTRE_CHANGED',
            targetType: 'Player',
            targetId: id,
            severity: 'WARNING',
            summary: `Reassigned player #${id} to centre #${centreId}`,
            metadata: { centreId }
        });
        return res.json({ success: true, body: result, message: 'Player centre updated successfully' });
    } catch (err) {
        next(err);
    }
});

router.put('/:id/discount', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        const { discounted, percentDiscount, applyToActiveTermInvoice } = req.body;
        const result = await playerDataService.updatePlayerDiscount(id, {
            discounted,
            percentDiscount,
            applyToActiveTermInvoice
        });
        void auditLogService.logFromRequest(req, {
            module: 'FINANCE',
            action: 'PLAYER_DISCOUNT_UPDATED',
            targetType: 'Player',
            targetId: id,
            severity: 'WARNING',
            summary: `Updated tuition discount for player #${id} (${discounted ? `${percentDiscount}%` : 'Disabled'})`,
            metadata: { discounted, percentDiscount, applyToActiveTermInvoice }
        });
        return res.json({ success: true, body: result, message: 'Player discount updated successfully' });
    } catch (err) {
        next(err);
    }
});

router.put('/:id/status', authenticateJwt, requireRoles(['ADMIN']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const { status } = req.body;
        const result = await playerDataService.updatePlayerStatus(id, status);
        void auditLogService.logFromRequest(req, {
            module: 'PLAYERS',
            action: 'PLAYER_STATUS_CHANGED',
            targetType: 'Player',
            targetId: id,
            severity: 'WARNING',
            summary: `Changed status of player #${id} to ${status}`,
            metadata: { status }
        });
        return res.json({ success: true, body: result, message: 'Player status updated successfully' });
    } catch (err) {
        next(err);
    }
});

export default router;
