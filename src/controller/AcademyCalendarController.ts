import { Router } from 'express';
import { academyCalendarService } from '../service/AcademyCalendarService';
import { auditLogService } from '../service/AuditLogService';
import { authenticateJwt, AuthenticatedRequest, requireRoles } from '../middleware/auth';

const router = Router();

router.use(authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']));

router.get('/sessions/active-forward', async (req, res, next) => {
    try {
        const result = await academyCalendarService.fetchSessionsFromCurrentForward();
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.get('/sessions/lastfive', async (req, res, next) => {
    try {
        const result = await academyCalendarService.fetchLastFiveSessions();
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.post('/sessions', async (req: AuthenticatedRequest, res, next) => {
    try {
        const name = (req.body?.name || req.query.name) as string;
        const startDate = (req.body?.startDate || req.query.startDate) as string;
        const endDate = (req.body?.endDate || req.query.endDate) as string;
        const activities = (req.body?.activities || req.query.activities) as string | undefined;
        const savedSession = await academyCalendarService.initializeNewSession(name, startDate, endDate, activities);
        void auditLogService.logFromRequest(req, {
            module: 'CALENDAR',
            action: 'CALENDAR_SESSION_CREATED',
            targetType: 'Session',
            targetId: savedSession.id,
            targetLabel: savedSession.name,
            summary: `Created academic session '${savedSession.name}' (${startDate} to ${endDate})`,
            metadata: { startDate, endDate }
        });
        return res.send(`Session ${savedSession.name} initialized with Foundation, Development, and Championship Phases.`);
    } catch (err) {
        next(err);
    }
});

router.post('/sessions/:id/start', async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        await academyCalendarService.activateSessionFramework(id);
        void auditLogService.logFromRequest(req, {
            module: 'CALENDAR',
            action: 'CALENDAR_SESSION_ACTIVATED',
            targetType: 'Session',
            targetId: id,
            severity: 'WARNING',
            summary: `Activated academic session #${id}`
        });
        return res.send('Session workspace declared active.');
    } catch (err) {
        next(err);
    }
});

router.post('/sessions/:id/stop', async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        await academyCalendarService.deactivateSessionFramework(id);
        void auditLogService.logFromRequest(req, {
            module: 'CALENDAR',
            action: 'CALENDAR_SESSION_DEACTIVATED',
            targetType: 'Session',
            targetId: id,
            severity: 'WARNING',
            summary: `Closed and archived academic session #${id}`
        });
        return res.send('Session workspace closed and archived cleanly.');
    } catch (err) {
        next(err);
    }
});

router.post('/terms/:id/start', async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        await academyCalendarService.activateTermWindow(id);
        void auditLogService.logFromRequest(req, {
            module: 'CALENDAR',
            action: 'CALENDAR_TERM_ACTIVATED',
            targetType: 'Term',
            targetId: id,
            severity: 'WARNING',
            summary: `Activated academic term #${id}`
        });
        return res.send('Term context marked live.');
    } catch (err) {
        next(err);
    }
});

router.post('/terms/:id/stop', async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        await academyCalendarService.deactivateTermWindow(id);
        void auditLogService.logFromRequest(req, {
            module: 'CALENDAR',
            action: 'CALENDAR_TERM_DEACTIVATED',
            targetType: 'Term',
            targetId: id,
            severity: 'WARNING',
            summary: `Closed academic term #${id}`
        });
        return res.send('Term context closed successfully.');
    } catch (err) {
        next(err);
    }
});

router.put('/terms/:id/dates', async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const startDate = (req.body.startDate || req.query.startDate) as string;
        const endDate = (req.body.endDate || req.query.endDate) as string;
        await academyCalendarService.updateTermTimelineBounds(id, startDate, endDate);
        void auditLogService.logFromRequest(req, {
            module: 'CALENDAR',
            action: 'CALENDAR_TERM_DATES_UPDATED',
            targetType: 'Term',
            targetId: id,
            summary: `Updated operating dates for term #${id} (${startDate} to ${endDate})`,
            metadata: { startDate, endDate }
        });
        return res.send('Term operating date envelope modified successfully.');
    } catch (err) {
        next(err);
    }
});

export default router;
