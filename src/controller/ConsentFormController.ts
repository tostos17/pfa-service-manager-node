import { Router, Response, NextFunction } from 'express';
import { consentFormService } from '../service/ConsentFormService';
import { auditLogService } from '../service/AuditLogService';
import { authenticateJwt, requireRoles, AuthenticatedRequest } from '../middleware/auth';

const router = Router();

const directorAndAdminGuard = [authenticateJwt, requireRoles(['DIRECTOR', 'ADMIN'])];

/**
 * GET /api/v1/consent-forms
 * DIRECTOR & ADMIN — List generated child consent forms (paginated, searchable, filterable by centre).
 */
router.get(
    '/',
    ...directorAndAdminGuard,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
        try {
            const search = typeof req.query.search === 'string' ? req.query.search : undefined;
            const centreId =
                req.query.centreId !== undefined && String(req.query.centreId).trim() !== ''
                    ? parseInt(String(req.query.centreId), 10)
                    : undefined;
            const page = req.query.page !== undefined ? parseInt(String(req.query.page), 10) : 0;
            const size = req.query.size !== undefined ? parseInt(String(req.query.size), 10) : 20;

            const result = await consentFormService.listConsentForms({
                search,
                centreId: centreId !== undefined && !isNaN(centreId) ? centreId : undefined,
                page: !isNaN(page) ? page : 0,
                size: !isNaN(size) ? size : 20
            });
            return res.json({ success: true, body: result });
        } catch (err) {
            next(err);
        }
    }
);

/**
 * GET /api/v1/consent-forms/player/:playerId/print
 * DIRECTOR & ADMIN — Render a print-ready A4 HTML consent form for a registered child (numeric DB id or UUID playerId).
 */
router.get(
    '/player/:playerId/print',
    ...directorAndAdminGuard,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
        try {
            const html = await consentFormService.getPrintableHtmlByPlayerIdentifier(req.params.playerId);
            void auditLogService.logFromRequest(req, {
                module: 'CONSENT_FORMS',
                action: 'CONSENT_FORM_PRINTED',
                targetType: 'ChildConsentForm',
                targetId: req.params.playerId,
                summary: `Generated printable consent form for player ${req.params.playerId}`
            });
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.send(html);
        } catch (err) {
            next(err);
        }
    }
);

/**
 * GET /api/v1/consent-forms/player/:playerId
 * DIRECTOR & ADMIN — Retrieve structured consent form data for a registered child (numeric DB id or UUID playerId).
 */
router.get(
    '/player/:playerId',
    ...directorAndAdminGuard,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
        try {
            const result = await consentFormService.getConsentFormByPlayerIdentifier(req.params.playerId);
            return res.json({ success: true, body: result });
        } catch (err) {
            next(err);
        }
    }
);

/**
 * GET /api/v1/consent-forms/:id/print
 * DIRECTOR & ADMIN — Render a print-ready A4 HTML consent form by consent form ID.
 */
router.get(
    '/:id/print',
    ...directorAndAdminGuard,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
        try {
            if (!/^\d+$/.test(req.params.id)) {
                return res.status(400).json({ success: false, message: 'Invalid consent form ID' });
            }
            const formId = parseInt(req.params.id, 10);
            const html = await consentFormService.getPrintableHtmlById(formId);
            void auditLogService.logFromRequest(req, {
                module: 'CONSENT_FORMS',
                action: 'CONSENT_FORM_PRINTED',
                targetType: 'ChildConsentForm',
                targetId: formId,
                summary: `Generated printable consent form #${formId}`
            });
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.send(html);
        } catch (err) {
            next(err);
        }
    }
);

/**
 * GET /api/v1/consent-forms/:id
 * DIRECTOR & ADMIN — Retrieve structured consent form data by consent form ID.
 */
router.get(
    '/:id',
    ...directorAndAdminGuard,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
        try {
            if (!/^\d+$/.test(req.params.id)) {
                return res.status(400).json({ success: false, message: 'Invalid consent form ID' });
            }
            const formId = parseInt(req.params.id, 10);
            const result = await consentFormService.getConsentFormById(formId);
            return res.json({ success: true, body: result });
        } catch (err) {
            next(err);
        }
    }
);

export default router;
