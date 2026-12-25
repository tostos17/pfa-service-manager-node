import { Router } from 'express';
import { academyExpenseService } from '../service/AcademyExpenseService';
import { auditLogService } from '../service/AuditLogService';
import { authenticateJwt, requireRoles, AuthenticatedRequest } from '../middleware/auth';

const router = Router();

router.use(authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']));

router.post('/', async (req: AuthenticatedRequest, res, next) => {
    try {
        const currentAuthenticatedAdminId = req.user?.id || 1;
        const result = await academyExpenseService.recordExpense(req.body, currentAuthenticatedAdminId);
        void auditLogService.logFromRequest(req, {
            centreId: req.body?.centreId ? Number(req.body.centreId) : null,
            module: 'EXPENSES',
            action: 'EXPENSE_RECORDED',
            targetType: 'AcademyExpense',
            targetId: result?.id,
            targetLabel: req.body?.title || req.body?.category,
            severity: 'WARNING',
            summary: `Recorded academy expense '${req.body?.title || req.body?.category || ''}' (${req.body?.amount ?? ''})`.trim(),
            metadata: { category: req.body?.category, amount: req.body?.amount, centreId: req.body?.centreId }
        });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.patch('/:id/status', async (req: AuthenticatedRequest, res, next) => {
    try {
        const currentAuthenticatedAdminId = req.user?.id || 1;
        const expenseId = parseInt(req.params.id);
        const status = (req.body.status || req.query.status) as string;
        const result = await academyExpenseService.evaluateExpenseStatus(
            expenseId,
            status,
            currentAuthenticatedAdminId
        );
        void auditLogService.logFromRequest(req, {
            module: 'EXPENSES',
            action: 'EXPENSE_STATUS_UPDATED',
            targetType: 'AcademyExpense',
            targetId: expenseId,
            targetLabel: `Expense #${expenseId}`,
            severity: 'WARNING',
            summary: `Updated expense #${expenseId} status to ${status}`,
            metadata: { status }
        });
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.get('/', async (req, res, next) => {
    try {
        const status = (req.body.status || req.query.status) as string | undefined;
        const category = (req.body.category || req.query.category) as string | undefined;
        const startDate = (req.body.startDate || req.query.startDate) as string | undefined;
        const endDate = (req.body.endDate || req.query.endDate) as string | undefined;
        const centreId = (req.body.centreId ?? req.query.centreId) as string | undefined;

        const result = await academyExpenseService.fetchFilteredLedger(status, category, startDate, endDate, centreId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.get('/audit/terms/:termId', async (req, res, next) => {
    try {
        const centreId = req.query.centreId as string | undefined;
        const result = await academyExpenseService.computeTermFinancialAudit(parseInt(req.params.termId), centreId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

export default router;
