import { Router } from 'express';
import { academyExpenseService } from '../service/AcademyExpenseService';
import { authenticateJwt, requireRoles, AuthenticatedRequest } from '../middleware/auth';

const router = Router();

router.use(authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']));

router.post('/', async (req: AuthenticatedRequest, res, next) => {
    try {
        const currentAuthenticatedAdminId = req.user?.id || 1;
        const result = await academyExpenseService.recordExpense(req.body, currentAuthenticatedAdminId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.patch('/:id/status', async (req: AuthenticatedRequest, res, next) => {
    try {
        const currentAuthenticatedAdminId = req.user?.id || 1;
        const status = (req.body.status || req.query.status) as string;
        const result = await academyExpenseService.evaluateExpenseStatus(
            parseInt(req.params.id),
            status,
            currentAuthenticatedAdminId
        );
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
