import { Router, Request, Response, NextFunction } from 'express';
import { parentOnboardingService } from '../service/ParentOnboardingService';
import { auditLogService } from '../service/AuditLogService';
import { authenticateJwt, requireRoles, AuthenticatedRequest } from '../middleware/auth';

const router = Router();

/**
 * POST /api/v1/onboarding/parent/generate-key
 * DIRECTOR & ADMIN — Enter a parent's phone number to generate a one-time access key.
 *
 * Body: { phone: string }
 * Returns: { accessKey, phone, expiresAt }
 */
router.post(
    '/parent/generate-key',
    authenticateJwt,
    requireRoles(['DIRECTOR', 'ADMIN']),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
        try {
            const { phone } = req.body;
            if (!phone || !phone.trim()) {
                return res.status(400).json({
                    success: false,
                    message: 'Phone number is required'
                });
            }
            const directorUserId = req.user!.id;
            const result = await parentOnboardingService.generateAccessKey(phone, directorUserId);
            void auditLogService.logFromRequest(req, {
                module: 'ONBOARDING',
                action: 'ONBOARDING_KEY_GENERATED',
                targetType: 'ParentOnboardingToken',
                targetLabel: result.phone,
                summary: `Generated parent onboarding access key for phone ${result.phone}`,
                metadata: { phone: result.phone, expiresAt: result.expiresAt }
            });
            return res.status(201).json({
                success: true,
                message: `Access key generated for ${result.phone}. Share it securely with the parent/guardian.`,
                body: result
            });
        } catch (err) {
            next(err);
        }
    }
);

/**
 * POST /api/v1/onboarding/parent/verify-key
 * PUBLIC — Parent submits their phone number and the access key given by the director.
 * On success, a short-lived (15 min) verification JWT is returned to gate the /register step.
 *
 * Body: { phone: string, accessKey: string }
 * Returns: { verificationToken: string }
 */
router.post('/parent/verify-key', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { phone, accessKey } = req.body;
        if (!phone || !accessKey) {
            return res.status(400).json({
                success: false,
                message: 'Phone number and access key are required'
            });
        }
        const result = await parentOnboardingService.verifyAccessKey(phone, accessKey);
        void auditLogService.logFromRequest(req, {
            actorOverride: { username: phone, roles: ['ANONYMOUS'] },
            module: 'ONBOARDING',
            action: 'ONBOARDING_KEY_VERIFIED',
            targetType: 'ParentOnboardingToken',
            targetLabel: phone,
            summary: `Parent onboarding access key verified for phone ${phone}`
        });
        return res.json({
            success: true,
            message: 'Access key verified. You may now proceed to complete your registration.',
            body: result
        });
    } catch (err: any) {
        void auditLogService.logFromRequest(req, {
            actorOverride: { username: req.body?.phone || null, roles: ['ANONYMOUS'] },
            module: 'ONBOARDING',
            action: 'ONBOARDING_KEY_VERIFY_FAILED',
            targetType: 'ParentOnboardingToken',
            targetLabel: req.body?.phone || null,
            status: 'FAILURE',
            severity: 'WARNING',
            summary: `Failed parent onboarding access key verification for phone ${req.body?.phone || 'unknown'}`,
            metadata: { reason: err?.message }
        });
        next(err);
    }
});

/**
 * POST /api/v1/onboarding/parent/register
 * Semi-public — Protected by the verification JWT from /verify-key (not a full user JWT).
 * Parent submits the full registration form.
 *
 * Headers: Authorization: Bearer <verificationToken>
 * Body: {
 *   title, firstName, lastName, relationship, email?,
 *   address, occupation, username, password
 * }
 * Returns: { message, parentId }
 */
router.post('/parent/register', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({
                success: false,
                message: 'Verification token is required. Please complete the key verification step first.'
            });
        }
        const verificationToken = authHeader.split(' ')[1];

        // Decode & validate the short-lived verification token
        const { tokenId, phone } = parentOnboardingService.decodeVerificationToken(verificationToken);

        const { firstName, lastName, address, username, password } = req.body;

        if (!firstName || !lastName || !address || !username || !password) {
            return res.status(400).json({
                success: false,
                message: 'Missing required fields: firstName, lastName, address, username, password'
            });
        }

        const result = await parentOnboardingService.completeRegistration(tokenId, phone, req.body);
        void auditLogService.logFromRequest(req, {
            actorOverride: {
                id: result.parentId ?? null,
                username,
                roles: ['PARENT']
            },
            module: 'ONBOARDING',
            action: 'ONBOARDING_REGISTRATION_COMPLETED',
            targetType: 'Parent',
            targetId: result.parentId,
            targetLabel: `${firstName} ${lastName}`.trim(),
            summary: `Parent ${firstName} ${lastName} (${username}) completed self-onboarding registration`,
            metadata: { phone, email: req.body?.email ?? null }
        });
        return res.status(201).json({
            success: true,
            message: result.message,
            body: { parentId: result.parentId }
        });
    } catch (err) {
        next(err);
    }
});

export default router;
