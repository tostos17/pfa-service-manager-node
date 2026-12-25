import { Router, Response, NextFunction } from 'express';
import multer from 'multer';
import { MAX_CV_PHOTO_BYTES, playerCvService } from '../service/PlayerCvService';
import { auditLogService } from '../service/AuditLogService';
import { authenticateJwt, requireRoles, AuthenticatedRequest } from '../middleware/auth';
import { AppError } from '../error/AppError';

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_CV_PHOTO_BYTES }
});

const router = Router();

// Strictly Admin-only access to the Player CV Builder
router.use(authenticateJwt, requireRoles(['ADMIN']));

const parseOptionalInt = (raw: unknown): number | undefined => {
    if (raw === undefined || raw === null || String(raw).trim() === '') return undefined;
    const parsed = parseInt(String(raw), 10);
    return isNaN(parsed) ? undefined : parsed;
};

// Paginated roster directory with live joined date, caps, goals, assists, and CV status
router.get('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
        const search = typeof req.query.search === 'string' ? req.query.search : undefined;
        const centreId = parseOptionalInt(req.query.centreId);
        const category = typeof req.query.category === 'string' ? req.query.category : undefined;
        const rawHasCustom = req.query.hasCustomCv;
        const hasCustomCv =
            rawHasCustom === 'true' ? true : rawHasCustom === 'false' ? false : undefined;
        const page = parseOptionalInt(req.query.page) ?? 0;
        const size = parseOptionalInt(req.query.size) ?? 20;

        const result = await playerCvService.listCvRoster({
            search,
            centreId,
            category,
            hasCustomCv,
            page,
            size
        });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Upload a dedicated CV photo for the player (overrides registration passport photo on the CV)
router.post('/:playerId/photo', upload.single('photo'), async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
        const file = req.file;
        if (!file) {
            throw new AppError('No photo file uploaded.', 400, 'Bad Request');
        }
        const result = await playerCvService.uploadCvPhoto(
            req.params.playerId,
            {
                buffer: file.buffer,
                originalname: file.originalname,
                mimetype: file.mimetype,
                size: file.size
            },
            req.user?.id ?? null
        );
        void auditLogService.logFromRequest(req, {
            centreId: result.player.centre?.id ?? null,
            module: 'PLAYER_CV',
            action: 'PLAYER_CV_PHOTO_UPLOADED',
            targetType: 'PlayerCv',
            targetId: result.player.id,
            targetLabel: result.player.fullName,
            summary: `Uploaded custom CV photo for player ${result.player.fullName}`,
            metadata: { fileName: file.originalname, mimeType: file.mimetype }
        });
        return res.json({
            success: true,
            body: result,
            message: `CV photo updated for ${result.player.fullName}.`
        });
    } catch (err) {
        next(err);
    }
});

// Revert custom CV photo back to the player's registration passport photo
router.delete('/:playerId/photo', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
        const result = await playerCvService.clearCvPhoto(req.params.playerId, req.user?.id ?? null);
        void auditLogService.logFromRequest(req, {
            centreId: result.player.centre?.id ?? null,
            module: 'PLAYER_CV',
            action: 'PLAYER_CV_PHOTO_REMOVED',
            targetType: 'PlayerCv',
            targetId: result.player.id,
            targetLabel: result.player.fullName,
            summary: `Reverted CV photo for player ${result.player.fullName} to registration passport photo`
        });
        return res.json({
            success: true,
            body: result,
            message: `CV photo reverted to registration passport photo for ${result.player.fullName}.`
        });
    } catch (err) {
        next(err);
    }
});

// Printable A4 HTML CV (must be registered before /:playerId)
router.get('/:playerId/print', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
        const html = await playerCvService.renderPrintableCvHtml(req.params.playerId);
        void auditLogService.logFromRequest(req, {
            module: 'PLAYER_CV',
            action: 'PLAYER_CV_PRINTED',
            targetType: 'PlayerCv',
            targetId: req.params.playerId,
            summary: `Generated printable football CV for player ${req.params.playerId}`
        });
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.send(html);
    } catch (err) {
        next(err);
    }
});

// Retrieve full structured CV payload (live stats + editorial fields)
router.get('/:playerId', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
        const result = await playerCvService.getPlayerCv(req.params.playerId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Save or update editorial CV fields, optional overrides, and privacy toggles
router.put('/:playerId', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
        const result = await playerCvService.upsertPlayerCv(
            req.params.playerId,
            req.body || {},
            req.user?.id ?? null
        );
        void auditLogService.logFromRequest(req, {
            centreId: result.player.centre?.id ?? null,
            module: 'PLAYER_CV',
            action: 'PLAYER_CV_UPDATED',
            targetType: 'PlayerCv',
            targetId: result.player.id,
            targetLabel: result.player.fullName,
            summary: `Saved football CV for player ${result.player.fullName} (Ref: ${result.editorial.referenceCode})`,
            metadata: {
                referenceCode: result.editorial.referenceCode,
                joinedMonthYear: result.tenure.joinedMonthYear,
                isJoinedDateOverridden: result.tenure.isOverridden,
                totalCaps: result.stats.totalCaps,
                totalGoals: result.stats.totalGoals,
                totalAssists: result.stats.totalAssists,
                showPersonalContact: result.editorial.sectionConfig.showPersonalContact,
                templateTheme: result.editorial.templateTheme
            }
        });
        return res.json({
            success: true,
            body: result,
            message: `Football CV saved for ${result.player.fullName}.`
        });
    } catch (err) {
        next(err);
    }
});

export default router;
