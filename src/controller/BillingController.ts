import { Router } from 'express';
import { billingService } from '../service/BillingService';
import { authenticateJwt, AuthenticatedRequest, requireRoles } from '../middleware/auth';
import { AppError } from '../error/AppError';

const router = Router();

// 1. Ledger Summary (supports optional ?centreId=)
router.get('/ledger-summary', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const centreId = req.query.centreId ? parseInt(req.query.centreId as string) : undefined;
        const result = await billingService.calculateActiveTermLedgerMatrix(centreId);
        return res.json({ success: true, body: result, message: 'Ledger statement matrix loaded successfully.' });
    } catch (err) {
        next(err);
    }
});

// 1b. Executive Multi-Centre Financial Overview (supports optional ?termId=)
router.get('/overview', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const termId = req.query.termId ? parseInt(req.query.termId as string) : undefined;
        const result = await billingService.getFinancialOverview(termId);
        return res.json({ success: true, body: result, message: 'Executive financial overview computed successfully.' });
    } catch (err) {
        next(err);
    }
});

// 2. Invoice Endpoints
router.get('/invoices', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const status = req.query.status as string | undefined;
        const session = req.query.session as string | undefined;
        const term = req.query.term as string | undefined;
        const centreId = req.query.centreId ? parseInt(req.query.centreId as string) : undefined;

        const result = await billingService.getAllInvoices(status, session, term, centreId);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.post('/invoices', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const result = await billingService.issueInvoiceToPlayer(undefined, req.body);
        return res.json({ success: true, body: result });
    } catch (err) {
        next(err);
    }
});

router.get('/invoices/finance/accounts/:accountId/unsettled-invoices', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const result = await billingService.getUnsettledInvoicesByAccount(req.params.accountId);
        return res.json({ success: true, body: result, message: 'Outstanding unsettled invoices retrieved successfully.' });
    } catch (err) {
        next(err);
    }
});

router.get('/invoices/:invoiceId/part-payments', authenticateJwt, async (req, res, next) => {
    try {
        const result = await billingService.getPartPaymentsByInvoice(parseInt(req.params.invoiceId));
        return res.json({ success: true, body: result, message: 'Part payments retrieved successfully.' });
    } catch (err) {
        next(err);
    }
});

// 2b. Invoice Adjustments & Date-Based Proration (Admin & Director)
router.get('/invoices/:invoiceId/proration-preview', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const invoiceId = parseInt(req.params.invoiceId, 10);
        if (isNaN(invoiceId)) {
            throw new AppError('Invalid invoice ID.', 400, 'Bad Request');
        }
        const effectiveDate = req.query.effectiveDate ? String(req.query.effectiveDate) : undefined;
        const roundingIncrement =
            req.query.roundingIncrement !== undefined && String(req.query.roundingIncrement).trim() !== ''
                ? Number(req.query.roundingIncrement)
                : undefined;

        const result = await billingService.getInvoiceProrationPreview(invoiceId, effectiveDate, roundingIncrement);
        return res.json({
            success: true,
            body: result,
            message: 'Proration preview calculated successfully.'
        });
    } catch (err) {
        next(err);
    }
});

router.get('/invoices/:invoiceId/adjustments', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const invoiceId = parseInt(req.params.invoiceId, 10);
        if (isNaN(invoiceId)) {
            throw new AppError('Invalid invoice ID.', 400, 'Bad Request');
        }
        const result = await billingService.getInvoiceAdjustments(invoiceId);
        return res.json({
            success: true,
            body: result,
            message: 'Invoice adjustments retrieved successfully.'
        });
    } catch (err) {
        next(err);
    }
});

router.post('/invoices/:invoiceId/adjustments', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const invoiceId = parseInt(req.params.invoiceId, 10);
        if (isNaN(invoiceId)) {
            throw new AppError('Invalid invoice ID.', 400, 'Bad Request');
        }
        const result = await billingService.applyInvoiceAdjustment(invoiceId, req.body, {
            id: req.user?.id ?? null,
            username: req.user?.username ?? null
        });
        return res.status(201).json({
            success: true,
            body: result,
            message: 'Invoice adjustment applied successfully.'
        });
    } catch (err) {
        next(err);
    }
});

router.post('/invoices/:invoiceId/adjustments/:adjustmentId/reverse', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const invoiceId = parseInt(req.params.invoiceId, 10);
        const adjustmentId = parseInt(req.params.adjustmentId, 10);
        if (isNaN(invoiceId) || isNaN(adjustmentId)) {
            throw new AppError('Invalid invoice ID or adjustment ID.', 400, 'Bad Request');
        }
        const result = await billingService.reverseInvoiceAdjustment(
            invoiceId,
            adjustmentId,
            req.body?.reason,
            {
                id: req.user?.id ?? null,
                username: req.user?.username ?? null
            }
        );
        return res.status(201).json({
            success: true,
            body: result,
            message: 'Invoice adjustment reversed successfully.'
        });
    } catch (err) {
        next(err);
    }
});

// 3. Payment Processing
router.post('/payments', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const result = await billingService.processPlayerPayment(undefined, req.body);
        return res.json({ success: true, body: result, message: 'Payment applied into active ledger successfully against invoices.' });
    } catch (err) {
        next(err);
    }
});

router.get('/payments/:id/receipt', authenticateJwt, async (req, res, next) => {
    try {
        const receiptHtml = await billingService.getPaymentReceiptHtml(parseInt(req.params.id));
        res.setHeader('Content-Type', 'text/html');
        return res.send(receiptHtml);
    } catch (err) {
        next(err);
    }
});

export default router;
