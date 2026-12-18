import { Router } from 'express';
import { trainingService } from '../service/TrainingService';
import { AppDataSource } from '../config/database';
import { Coach } from '../model/Coach';
import { TrainingSession } from '../model/TrainingSession';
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

// Schedule a new training session
router.post('/', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR', 'COACH']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const isCrossCentre = isCrossCentreRole(req.user?.roles);
        const coachCentreId = await resolveCoachCentreId(req);
        const result = await trainingService.createSession(req.body, { isCrossCentre, coachCentreId });
        return res.status(201).json({ success: true, body: result, message: 'Training session scheduled successfully' });
    } catch (err) {
        next(err);
    }
});

// Retrieve training sessions (centre-scoped for coaches, filterable for Admin/Director)
router.get('/', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const coachCentreId = await resolveCoachCentreId(req);
        const centreId = req.query.centreId ? parseInt(req.query.centreId as string) : undefined;
        const scope = req.query.scope as string | undefined;
        const result = await trainingService.getAllSessions({ centreId, scope, coachCentreId });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Retrieve all coaches/officials for attendance marking list selection
router.get('/coaches', authenticateJwt, async (req, res, next) => {
    try {
        const coachRepository = AppDataSource.getRepository(Coach);
        const coaches = await coachRepository.find({ relations: ['centre'] });
        const mapped = coaches.map(c => ({
            id: Number(c.id),
            firstName: c.firstName,
            lastName: c.lastName,
            employeeId: c.employeeId,
            centreId: c.centre ? Number(c.centre.id) : null,
            centreName: c.centre ? c.centre.name : null
        }));
        return res.json({ success: true, body: mapped });
    } catch (err) {
        next(err);
    }
});

// Retrieve a single training session's details and rosters
router.get('/:id', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const coachCentreId = await resolveCoachCentreId(req);
        const result = await trainingService.getSessionById(id, coachCentreId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Submit/update attendance records for a session (incremental check-in or full sheet)
router.post('/:id/attendance', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR', 'COACH']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const sessionRepo = AppDataSource.getRepository(TrainingSession);
        const session = await sessionRepo.findOne({ where: { id }, relations: ['centre'] });

        if (!session) {
            return res.status(404).json({ success: false, error: 'Not Found', message: `Training session not found with ID: ${id}` });
        }

        const coachCentreId = await resolveCoachCentreId(req);
        if (coachCentreId && (session.scope || 'CENTRE') === 'CENTRE' && Number(session.centre?.id) !== coachCentreId) {
            return res.status(403).json({
                success: false,
                error: 'Forbidden',
                message: 'Coaches can only record attendance for their assigned centre or All-Centres special sessions.'
            });
        }

        const isEnded = trainingService.isSessionEnded(session);
        if (isEnded) {
            const isAdminOrDirector = isCrossCentreRole(req.user?.roles);

            if (!isAdminOrDirector) {
                return res.status(403).json({
                    success: false,
                    error: 'Forbidden',
                    message: 'Only administrators and directors can update attendance after the session has ended.'
                });
            }
        }

        const { records, endSession } = req.body;
        const result = await trainingService.submitAttendance(id, records || [], { endSession: Boolean(endSession) });
        return res.json({ success: true, body: result, message: 'Attendance records logged successfully' });
    } catch (err) {
        next(err);
    }
});

// Conclude an active training session
router.post('/:id/end', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR', 'COACH']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const sessionRepo = AppDataSource.getRepository(TrainingSession);
        const session = await sessionRepo.findOne({ where: { id }, relations: ['centre'] });
        if (!session) {
            return res.status(404).json({ success: false, error: 'Not Found', message: `Training session not found with ID: ${id}` });
        }
        const coachCentreId = await resolveCoachCentreId(req);
        if (coachCentreId && (session.scope || 'CENTRE') === 'CENTRE' && Number(session.centre?.id) !== coachCentreId) {
            return res.status(403).json({
                success: false,
                error: 'Forbidden',
                message: 'Coaches can only conclude sessions for their assigned centre.'
            });
        }

        const { markUnrecordedAsAbsent } = req.body;
        const result = await trainingService.endSession(id, { markUnrecordedAsAbsent: Boolean(markUnrecordedAsAbsent) });
        return res.json({ success: true, body: result, message: 'Training session concluded successfully' });
    } catch (err) {
        next(err);
    }
});

export default router;
