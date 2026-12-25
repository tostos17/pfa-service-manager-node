import { Router } from 'express';
import { billingService } from '../service/BillingService';
import { auditLogService } from '../service/AuditLogService';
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

router.post('/invoices', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const result: any = await billingService.issueInvoiceToPlayer(undefined, req.body);
        void auditLogService.logFromRequest(req, {
            module: 'FINANCE',
            action: 'INVOICE_ISSUED',
            targetType: 'Invoice',
            targetId: result?.invoiceId ?? result?.id ?? null,
            targetLabel: result?.playerName || req.body?.accountId || req.body?.category,
            severity: 'WARNING',
            summary: `Issued ${req.body?.category || ''} invoice for ${req.body?.amount ?? result?.totalAmount ?? ''}`.trim(),
            metadata: {
                accountId: req.body?.accountId,
                playerId: req.body?.playerId,
                category: req.body?.category,
                amount: req.body?.amount ?? result?.totalAmount
            }
        });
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
        void auditLogService.logFromRequest(req, {
            module: 'FINANCE',
            action: 'INVOICE_ADJUSTMENT_APPLIED',
            targetType: 'Invoice',
            targetId: invoiceId,
            targetLabel: `Invoice #${invoiceId}`,
            severity: 'WARNING',
            summary: `Applied ${result?.adjustment?.type || req.body?.type || 'invoice'} adjustment on invoice #${invoiceId}`,
            metadata: {
                adjustmentId: result?.adjustment?.id,
                adjustmentType: result?.adjustment?.type ?? req.body?.type,
                amount: result?.adjustment?.amount,
                reason: req.body?.reason,
                resultingStatus: result?.invoice?.status,
                resultingAmountDue: result?.invoice?.amountDue
            }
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
        void auditLogService.logFromRequest(req, {
            module: 'FINANCE',
            action: 'INVOICE_ADJUSTMENT_REVERSED',
            targetType: 'InvoiceAdjustment',
            targetId: adjustmentId,
            targetLabel: `Invoice #${invoiceId} / Adjustment #${adjustmentId}`,
            severity: 'WARNING',
            summary: `Reversed adjustment #${adjustmentId} on invoice #${invoiceId}`,
            metadata: {
                invoiceId,
                adjustmentId,
                reason: req.body?.reason,
                resultingStatus: result?.invoice?.status,
                resultingAmountDue: result?.invoice?.amountDue
            }
        });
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
router.post('/payments', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req: AuthenticatedRequest, res, next) => {
    try {
        const result = await billingService.processPlayerPayment(undefined, req.body);
        void auditLogService.logFromRequest(req, {
            module: 'FINANCE',
            action: 'PAYMENT_RECORDED',
            targetType: 'Payment',
            targetId: result?.id,
            targetLabel: result?.referenceNumber || req.body?.referenceNumber || req.body?.accountId,
            severity: 'WARNING',
            summary: `Recorded payment of ${req.body?.amountPaid ?? req.body?.amount ?? ''} for account ${req.body?.accountId || ''}`.trim(),
            metadata: {
                accountId: req.body?.accountId,
                amountPaid: req.body?.amountPaid ?? req.body?.amount,
                paymentMethod: req.body?.paymentMethod,
                referenceNumber: result?.referenceNumber || req.body?.referenceNumber
            }
        });
        return res.json({ success: true, body: result, message: 'Payment applied into active ledger successfully against invoices.' });
    } catch (err) {
        next(err);
    }
});

router.get('/payments/:id/receipt', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const paymentId = parseInt(req.params.id);
        const receiptHtml = await billingService.getPaymentReceiptHtml(paymentId);
        void auditLogService.logFromRequest(req, {
            module: 'FINANCE',
            action: 'PAYMENT_RECEIPT_VIEWED',
            targetType: 'Payment',
            targetId: paymentId,
            targetLabel: `Receipt #${paymentId}`,
            summary: `Viewed/printed payment receipt #${paymentId}`
        });
        res.setHeader('Content-Type', 'text/html');
        return res.send(receiptHtml);
    } catch (err) {
        next(err);
    }
});

export default router;
