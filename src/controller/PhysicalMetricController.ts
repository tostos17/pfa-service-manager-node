import { Router } from 'express';
import { physicalMetricService } from '../service/PhysicalMetricService';
import { auditLogService } from '../service/AuditLogService';
import { AppDataSource } from '../config/database';
import { Coach } from '../model/Coach';
import { authenticateJwt, requireRoles, AuthenticatedRequest, isCrossCentreRole } from '../middleware/auth';

const router = Router();

async function resolveCoachCentreId(req: AuthenticatedRequest): Promise<number | null> {
    if (isCrossCentreRole(req.user?.roles)) {
        return null;
    }
    if (req.user?.centreId) {
        return Number(req.user.centreId);
    }
    if (req.user?.id) {
        const coach = await AppDataSource.getRepository(Coach).findOne({
            where: { id: req.user.id },
            relations: ['centre']
        });
        if (coach?.centre) {
            return Number(coach.centre.id);
        }
    }
    return null;
}

// Fetch eligible active players with their latest physical metrics (scoped for coaches)
router.get(
    '/eligible-players',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR', 'COACH']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const coachCentreId = await resolveCoachCentreId(req);
            const centreId = coachCentreId ?? (req.query.centreId ? parseInt(req.query.centreId as string, 10) : undefined);
            const category = req.query.category as string | undefined;

            const result = await physicalMetricService.getEligiblePlayers({ centreId, category });
            return res.json({ success: true, body: result });
        } catch (err) {
            next(err);
        }
    }
);

// Squad-wide player development progress overview
router.get(
    '/overview',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR', 'COACH']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const coachCentreId = await resolveCoachCentreId(req);
            const centreId = coachCentreId ?? (req.query.centreId ? parseInt(req.query.centreId as string, 10) : undefined);
            const category = req.query.category as string | undefined;
            const search = req.query.search as string | undefined;

            const result = await physicalMetricService.getPlayersProgressOverview({
                search,
                centreId,
                category
            });
            return res.json({ success: true, body: result });
        } catch (err) {
            next(err);
        }
    }
);

// List individual physical measurement records with filters
router.get(
    '/',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR', 'COACH']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const coachCentreId = await resolveCoachCentreId(req);
            const centreId = coachCentreId ?? (req.query.centreId ? parseInt(req.query.centreId as string, 10) : undefined);
            const search = req.query.search as string | undefined;
            const category = req.query.category as string | undefined;
            const metricType = req.query.metricType as string | undefined;
            const dateFrom = req.query.dateFrom as string | undefined;
            const dateTo = req.query.dateTo as string | undefined;

            const result = await physicalMetricService.listRecords({
                search,
                centreId,
                category,
                metricType,
                dateFrom,
                dateTo
            });
            return res.json({ success: true, body: result });
        } catch (err) {
            next(err);
        }
    }
);

// Detailed development summary, trend series, and history for a specific player
router.get(
    '/player/:playerId',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR', 'COACH']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const coachCentreId = await resolveCoachCentreId(req);
            const result = await physicalMetricService.getPlayerDevelopment(req.params.playerId, coachCentreId);
            return res.json({ success: true, body: result });
        } catch (err) {
            next(err);
        }
    }
);

// Record a single physical measurement entry (any subset of weight, height, speed)
router.post(
    '/',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR', 'COACH']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const coachCentreId = await resolveCoachCentreId(req);
            const result = await physicalMetricService.createRecord(req.body, {
                userId: req.user?.id,
                coachCentreId
            });
            void auditLogService.logFromRequest(req, {
                centreId: coachCentreId ?? (result?.centreId ? Number(result.centreId) : null),
                module: 'PHYSICAL_METRICS',
                action: 'PHYSICAL_METRIC_CREATED',
                targetType: 'PlayerPhysicalRecord',
                targetId: result?.id,
                targetLabel: result?.playerName || req.body?.playerId,
                summary: `Recorded physical measurement for ${result?.playerName || `player ${req.body?.playerId || ''}`}`.trim(),
                metadata: {
                    recordedDate: req.body?.recordedDate,
                    heightCm: req.body?.heightCm,
                    weightKg: req.body?.weightKg,
                    sprintSpeed: req.body?.sprintSpeed ?? req.body?.speed
                }
            });
            return res.status(201).json({
                success: true,
                body: result,
                message: 'Physical measurement recorded successfully.'
            });
        } catch (err) {
            next(err);
        }
    }
);

// Batch record physical measurements for multiple players (partial metrics per player allowed)
router.post(
    '/batch',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR', 'COACH']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const coachCentreId = await resolveCoachCentreId(req);
            const result = await physicalMetricService.createBatchRecords(req.body, {
                userId: req.user?.id,
                coachCentreId
            });
            void auditLogService.logFromRequest(req, {
                centreId: coachCentreId,
                module: 'PHYSICAL_METRICS',
                action: 'PHYSICAL_METRIC_BATCH_CREATED',
                targetType: 'PlayerPhysicalRecord',
                summary: `Recorded batch physical measurements (${result.length} record${result.length === 1 ? '' : 's'})`,
                metadata: { count: result.length, recordedDate: req.body?.recordedDate }
            });
            return res.status(201).json({
                success: true,
                body: result,
                message: `Recorded ${result.length} physical measurement record(s) successfully.`
            });
        } catch (err) {
            next(err);
        }
    }
);

// Update an existing physical measurement record
router.put(
    '/:id',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR', 'COACH']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const id = parseInt(req.params.id, 10);
            const coachCentreId = await resolveCoachCentreId(req);
            const result = await physicalMetricService.updateRecord(id, req.body, {
                userId: req.user?.id,
                coachCentreId
            });
            void auditLogService.logFromRequest(req, {
                centreId: coachCentreId,
                module: 'PHYSICAL_METRICS',
                action: 'PHYSICAL_METRIC_UPDATED',
                targetType: 'PlayerPhysicalRecord',
                targetId: id,
                targetLabel: result?.playerName || `Physical Record #${id}`,
                summary: `Updated physical measurement record #${id}`
            });
            return res.json({
                success: true,
                body: result,
                message: 'Physical measurement updated successfully.'
            });
        } catch (err) {
            next(err);
        }
    }
);

// Delete a physical measurement record (Admin & Director only)
router.delete(
    '/:id',
    authenticateJwt,
    requireRoles(['ADMIN', 'DIRECTOR']),
    async (req: AuthenticatedRequest, res, next) => {
        try {
            const id = parseInt(req.params.id, 10);
            const result = await physicalMetricService.deleteRecord(id);
            void auditLogService.logFromRequest(req, {
                module: 'PHYSICAL_METRICS',
                action: 'PHYSICAL_METRIC_DELETED',
                targetType: 'PlayerPhysicalRecord',
                targetId: id,
                severity: 'WARNING',
                summary: `Deleted physical measurement record #${id}`
            });
            return res.json({
                success: true,
                body: result,
                message: 'Physical measurement record deleted successfully.'
            });
        } catch (err) {
            next(err);
        }
    }
);

export default router;
