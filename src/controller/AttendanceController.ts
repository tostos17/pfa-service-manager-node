import { Router } from 'express';
import { attendanceService } from '../service/AttendanceService';
import { auditLogService } from '../service/AuditLogService';
import { authenticateJwt, AuthenticatedRequest, requireRoles } from '../middleware/auth';

const router = Router();

router.post('/batch', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR', 'COACH']), async (req: AuthenticatedRequest, res, next) => {
    try {
        await attendanceService.submitBatchAttendance(req.body);
        void auditLogService.logFromRequest(req, {
            module: 'ATTENDANCE',
            action: 'BATCH_ATTENDANCE_RECORDED',
            targetType: 'AttendanceEvent',
            summary: 'Submitted batch roster training attendance',
            metadata: {
                eventDate: req.body?.eventDate,
                entriesCount: Array.isArray(req.body?.entries)
                    ? req.body.entries.length
                    : Array.isArray(req.body?.attendanceLines)
                      ? req.body.attendanceLines.length
                      : undefined
            }
        });
        return res.send('Roster training attendance logged successfully.');
    } catch (err) {
        next(err);
    }
});

export default router;
