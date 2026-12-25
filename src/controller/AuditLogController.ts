import { Router, Response, NextFunction } from 'express';
import { auditLogService, AuditLogQueryFilters } from '../service/AuditLogService';
import { authenticateJwt, requireRoles, AuthenticatedRequest } from '../middleware/auth';
import { AppError } from '../error/AppError';

const router = Router();

// Strictly Admin-only access to the application audit trail
router.use(authenticateJwt, requireRoles(['ADMIN']));

const parseOptionalInt = (raw: unknown): number | undefined => {
    if (raw === undefined || raw === null || String(raw).trim() === '') return undefined;
    const parsed = parseInt(String(raw), 10);
    return isNaN(parsed) ? undefined : parsed;
};

const extractFilters = (query: Record<string, any>): AuditLogQueryFilters => ({
    search: typeof query.search === 'string' ? query.search : undefined,
    role: typeof query.role === 'string' ? query.role : undefined,
    module: typeof query.module === 'string' ? query.module : undefined,
    action: typeof query.action === 'string' ? query.action : undefined,
    status: typeof query.status === 'string' ? query.status : undefined,
    severity: typeof query.severity === 'string' ? query.severity : undefined,
    centreId: parseOptionalInt(query.centreId),
    actorUserId: parseOptionalInt(query.actorUserId),
    dateFrom: typeof query.dateFrom === 'string' ? query.dateFrom : undefined,
    dateTo: typeof query.dateTo === 'string' ? query.dateTo : undefined,
    page: parseOptionalInt(query.page) ?? 0,
    size: parseOptionalInt(query.size) ?? 25
});

// Summary & filter metadata (must be defined before /:id)
router.get('/summary', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
        const days = parseOptionalInt(req.query.days) ?? 30;
        const summary = await auditLogService.getSummary(days);
        return res.json({ success: true, body: summary });
    } catch (err) {
        next(err);
    }
});

// CSV export (must be defined before /:id)
router.get('/export', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
        const filters = extractFilters(req.query as Record<string, any>);
        const csv = await auditLogService.exportCsv(filters);
        const filename = `pfa-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;

        void auditLogService.logFromRequest(req, {
            module: 'SECURITY',
            action: 'AUDIT_LOGS_EXPORTED',
            targetType: 'AuditLog',
            summary: `Admin ${req.user?.username || ''} exported audit logs as CSV`,
            metadata: { filters }
        });

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(csv);
    } catch (err) {
        next(err);
    }
});

// Paginated audit log listing
router.get('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
        const filters = extractFilters(req.query as Record<string, any>);
        const result = await auditLogService.listLogs(filters);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

// Single audit log detail
router.get('/:id', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
        if (!/^\d+$/.test(req.params.id)) {
            throw new AppError('Invalid audit log ID.', 400, 'Bad Request');
        }
        const result = await auditLogService.getLogById(parseInt(req.params.id, 10));
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

export default router;
