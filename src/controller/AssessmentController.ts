import { Router } from 'express';
import { assessmentService } from '../service/AssessmentService';
import { academyCalendarService } from '../service/AcademyCalendarService';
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

// Fetch recent sessions & terms for assessment filters/forms (accessible to Coaches too)
router.get('/sessions', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR', 'COACH']), async (req, res, next) => {
    try {
        const result = await academyCalendarService.fetchLastFiveSessions();
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Fetch eligible active players for score entry (scoped for coaches)
router.get('/eligible-players', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR', 'COACH']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const coachCentreId = await resolveCoachCentreId(req);
        const centreId = coachCentreId ?? (req.query.centreId ? parseInt(req.query.centreId as string) : undefined);
        const category = req.query.category as string | undefined;

        const result = await assessmentService.getEligiblePlayers({ centreId, category });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// List assessments with multi-parameter filters
router.get('/', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR', 'COACH']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const coachCentreId = await resolveCoachCentreId(req);
        const centreId = coachCentreId ?? (req.query.centreId ? parseInt(req.query.centreId as string) : undefined);
        const termId = req.query.termId ? parseInt(req.query.termId as string) : undefined;
        const sessionId = req.query.sessionId ? parseInt(req.query.sessionId as string) : undefined;
        const search = req.query.search as string | undefined;
        const category = req.query.category as string | undefined;
        const dateFrom = req.query.dateFrom as string | undefined;
        const dateTo = req.query.dateTo as string | undefined;

        const result = await assessmentService.listAssessments({
            search,
            centreId,
            termId,
            sessionId,
            category,
            dateFrom,
            dateTo
        });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Get assessment history for a specific player
router.get('/player/:playerId', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR', 'COACH']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const coachCentreId = await resolveCoachCentreId(req);
        const result = await assessmentService.getAssessmentsByPlayer(req.params.playerId, coachCentreId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Record a single player assessment
router.post('/', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR', 'COACH']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const coachCentreId = await resolveCoachCentreId(req);
        const result = await assessmentService.createAssessment(req.body, {
            userId: req.user?.id,
            coachCentreId
        });
        void auditLogService.logFromRequest(req, {
            centreId: coachCentreId ?? (result?.centreId ? Number(result.centreId) : null),
            module: 'ASSESSMENTS',
            action: 'ASSESSMENT_CREATED',
            targetType: 'PlayerAssessment',
            targetId: result?.id,
            targetLabel: result?.playerName || req.body?.playerId,
            summary: `Recorded player assessment for ${result?.playerName || `player ${req.body?.playerId || ''}`}`.trim(),
            metadata: { termId: req.body?.termId, totalScore: result?.totalScore }
        });
        return res.status(201).json({
            success: true,
            body: result,
            message: 'Assessment score recorded successfully.'
        });
    } catch (err) {
        next(err);
    }
});

// Record batch player assessments (Official Score Sheet submission)
router.post('/batch', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR', 'COACH']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const coachCentreId = await resolveCoachCentreId(req);
        const result = await assessmentService.createBatchAssessments(req.body, {
            userId: req.user?.id,
            coachCentreId
        });
        void auditLogService.logFromRequest(req, {
            centreId: coachCentreId,
            module: 'ASSESSMENTS',
            action: 'ASSESSMENT_BATCH_CREATED',
            targetType: 'PlayerAssessment',
            summary: `Submitted batch assessment score sheet (${result.length} player record${result.length === 1 ? '' : 's'})`,
            metadata: { count: result.length, termId: req.body?.termId }
        });
        return res.status(201).json({
            success: true,
            body: result,
            message: `Recorded ${result.length} player assessment(s) successfully.`
        });
    } catch (err) {
        next(err);
    }
});

// Update an existing assessment record
router.put('/:id', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR', 'COACH']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const coachCentreId = await resolveCoachCentreId(req);
        const result = await assessmentService.updateAssessment(id, req.body, {
            userId: req.user?.id,
            coachCentreId
        });
        void auditLogService.logFromRequest(req, {
            centreId: coachCentreId,
            module: 'ASSESSMENTS',
            action: 'ASSESSMENT_UPDATED',
            targetType: 'PlayerAssessment',
            targetId: id,
            targetLabel: result?.playerName || `Assessment #${id}`,
            summary: `Updated player assessment #${id}`,
            metadata: { totalScore: result?.totalScore }
        });
        return res.json({
            success: true,
            body: result,
            message: 'Assessment record updated successfully.'
        });
    } catch (err) {
        next(err);
    }
});

// Delete an assessment record (Admin & Director only)
router.delete('/:id', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const result = await assessmentService.deleteAssessment(id);
        void auditLogService.logFromRequest(req, {
            module: 'ASSESSMENTS',
            action: 'ASSESSMENT_DELETED',
            targetType: 'PlayerAssessment',
            targetId: id,
            severity: 'WARNING',
            summary: `Deleted player assessment record #${id}`
        });
        return res.json({
            success: true,
            body: result,
            message: 'Assessment record deleted successfully.'
        });
    } catch (err) {
        next(err);
    }
});

export default router;
