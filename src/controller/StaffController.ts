import { Router } from 'express';
import { staffService } from '../service/StaffService';
import { auditLogService } from '../service/AuditLogService';
import { authenticateJwt, AuthenticatedRequest, requireRoles } from '../middleware/auth';

const router = Router();

// Restrict all staff management endpoints to Administrator
router.use(authenticateJwt, requireRoles(['ADMIN']));

// Retrieve all staff members
router.get('/', async (req, res, next) => {
    try {
        const { role, search } = req.query;
        const result = await staffService.getAllStaff({
            role: role as string | undefined,
            search: search as string | undefined
        });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Retrieve single staff member details
router.get('/:id', async (req, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const result = await staffService.getStaffById(id);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Create new coach
router.post('/coach', async (req: AuthenticatedRequest, res, next) => {
    try {
        const result = await staffService.createCoach(req.body);
        void auditLogService.logFromRequest(req, {
            centreId: req.body?.centreId ? Number(req.body.centreId) : null,
            module: 'STAFF',
            action: 'STAFF_COACH_CREATED',
            targetType: 'Coach',
            targetId: result?.coach?.id ?? result?.employeeId,
            targetLabel: `${req.body?.firstName || ''} ${req.body?.lastName || ''}`.trim() || req.body?.username,
            summary: `Created coach account ${req.body?.username || ''}`.trim(),
            metadata: { employeeId: result?.employeeId, centreId: req.body?.centreId }
        });
        return res.status(201).json({
            success: true,
            body: result,
            message: 'Coach profile created successfully'
        });
    } catch (err) {
        next(err);
    }
});

// Create new director
router.post('/director', async (req: AuthenticatedRequest, res, next) => {
    try {
        const result = await staffService.createDirector(req.body);
        void auditLogService.logFromRequest(req, {
            module: 'STAFF',
            action: 'STAFF_DIRECTOR_CREATED',
            targetType: 'Director',
            targetId: result?.director?.id ?? result?.employeeId,
            targetLabel: `${req.body?.firstName || ''} ${req.body?.lastName || ''}`.trim() || req.body?.username,
            severity: 'WARNING',
            summary: `Created director account ${req.body?.username || ''}`.trim(),
            metadata: { employeeId: result?.employeeId }
        });
        return res.status(201).json({
            success: true,
            body: result,
            message: 'Director profile created successfully'
        });
    } catch (err) {
        next(err);
    }
});

// Update staff details
router.put('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const result = await staffService.updateStaff(id, req.body);
        void auditLogService.logFromRequest(req, {
            centreId: req.body?.centreId ? Number(req.body.centreId) : null,
            module: 'STAFF',
            action: 'STAFF_UPDATED',
            targetType: 'Staff',
            targetId: id,
            targetLabel: `${req.body?.firstName || ''} ${req.body?.lastName || ''}`.trim() || result?.username,
            summary: `Updated staff member #${id}`,
            metadata: { updatedFields: Object.keys(req.body || {}) }
        });
        return res.json({
            success: true,
            body: result,
            message: 'Staff details updated successfully'
        });
    } catch (err) {
        next(err);
    }
});

// Toggle staff active/enabled status
router.patch('/:id/status', async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const { enabled } = req.body;
        const result = await staffService.toggleStaffStatus(id, enabled);
        void auditLogService.logFromRequest(req, {
            module: 'STAFF',
            action: 'STAFF_STATUS_CHANGED',
            targetType: 'Staff',
            targetId: id,
            targetLabel: `Staff #${id}`,
            severity: 'WARNING',
            summary: `${result.enabled ? 'Activated' : 'Deactivated'} staff account #${id}`,
            metadata: { enabled: result.enabled }
        });
        return res.json({
            success: true,
            body: result,
            message: `Staff account ${result.enabled ? 'activated' : 'deactivated'} successfully`
        });
    } catch (err) {
        next(err);
    }
});

// Deactivate/delete staff member
router.delete('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const result = await staffService.deleteStaff(id);
        void auditLogService.logFromRequest(req, {
            module: 'STAFF',
            action: 'STAFF_DEACTIVATED',
            targetType: 'Staff',
            targetId: id,
            severity: 'CRITICAL',
            summary: `Deactivated/deleted staff account #${id}`
        });
        return res.json({
            success: true,
            body: result,
            message: 'Staff account deactivated successfully'
        });
    } catch (err) {
        next(err);
    }
});

export default router;
