import { Response, Router } from 'express';
import { authService } from '../service/AuthService';
import { sessionService } from '../service/SessionService';
import { auditLogService } from '../service/AuditLogService';
import { parseInitialTuitionAdjustmentFromRequest } from '../service/InvoiceAdjustmentUtils';
import { AppError } from '../error/AppError';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import {
    authenticateJwt,
    AuthenticatedRequest,
    AuthenticatedUser,
    extractTokenFromRequest,
    getJwtSecret,
    isCrossCentreRole
} from '../middleware/auth';

const upload = multer({ storage: multer.memoryStorage() });
const router = Router();

const extractOptionalAuthenticatedUser = (req: AuthenticatedRequest): AuthenticatedUser | null => {
    const token = extractTokenFromRequest(req);
    if (!token) return null;
    try {
        return jwt.verify(token, getJwtSecret(), { ignoreExpiration: true }) as AuthenticatedUser;
    } catch {
        return null;
    }
};

router.post('/login', async (req, res, next) => {
    try {
        const result = await authService.login(req.body);
        const decoded = result?.token
            ? (jwt.decode(result.token) as AuthenticatedUser | null)
            : null;
        void auditLogService.logFromRequest(req, {
            actorOverride: {
                id: decoded?.id ?? null,
                username: result.username,
                roles: result.roles,
                centreId: result.centreId ?? null
            },
            module: 'AUTH',
            action: 'AUTH_LOGIN',
            targetType: 'User',
            targetId: decoded?.id ?? result.username,
            targetLabel: result.username,
            summary: `User ${result.username} signed in`,
            metadata: {
                requirePasswordChange: result.requirePasswordChange,
                centreName: result.centreName ?? null
            }
        });
        return res.json({ success: true, body: result, message: 'Login successful' });
    } catch (err: any) {
        const attemptedUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : null;
        void auditLogService.logFromRequest(req, {
            actorOverride: {
                username: attemptedUsername,
                roles: ['ANONYMOUS']
            },
            module: 'AUTH',
            action: 'AUTH_LOGIN_FAILED',
            targetType: 'User',
            targetLabel: attemptedUsername,
            status: 'FAILURE',
            severity: 'WARNING',
            summary: `Failed login attempt${attemptedUsername ? ` for username '${attemptedUsername}'` : ''}`,
            metadata: {
                reason: err?.message || 'Authentication failed'
            }
        });
        next(err);
    }
});

router.post('/logout', (req: AuthenticatedRequest, res, next) => {
    try {
        const token = extractTokenFromRequest(req);
        const decodedUser = extractOptionalAuthenticatedUser(req);
        const result = authService.logout(token);
        if (decodedUser) {
            void auditLogService.logFromRequest(req, {
                actorOverride: {
                    id: decodedUser.id,
                    username: decodedUser.username,
                    roles: decodedUser.roles,
                    centreId: decodedUser.centreId ?? null
                },
                module: 'AUTH',
                action: 'AUTH_LOGOUT',
                targetType: 'User',
                targetId: decodedUser.id,
                targetLabel: decodedUser.username,
                summary: `User ${decodedUser.username} signed out`
            });
        }
        return res.json({ success: true, message: result.message });
    } catch (err) {
        next(err);
    }
});

router.post('/heartbeat', authenticateJwt, (req: AuthenticatedRequest, res: Response) => {
    return res.json({
        success: true,
        body: {
            active: true,
            expiresAt: req.sessionExpiresAt,
            timeoutMs: sessionService.getInactivityTimeoutMs()
        }
    });
});

router.get('/session', authenticateJwt, (req: AuthenticatedRequest, res: Response) => {
    return res.json({
        success: true,
        body: {
            active: true,
            username: req.user?.username,
            roles: req.user?.roles || [],
            expiresAt: req.sessionExpiresAt,
            timeoutMs: sessionService.getInactivityTimeoutMs()
        }
    });
});

router.post('/register', async (req: AuthenticatedRequest, res, next) => {
    try {
        const actor = extractOptionalAuthenticatedUser(req);
        const result = await authService.register(req.body);
        void auditLogService.logFromRequest(req, {
            actorOverride: actor
                ? { id: actor.id, username: actor.username, roles: actor.roles, centreId: actor.centreId ?? null }
                : { username: result.username, roles: req.body?.roles || ['ANONYMOUS'] },
            module: 'AUTH',
            action: 'USER_REGISTERED',
            targetType: 'User',
            targetLabel: result.username,
            summary: `User account ${result.username} registered`,
            metadata: { assignedRoles: req.body?.roles }
        });
        return res.json({ success: true, body: result, message: 'User registered successfully' });
    } catch (err) {
        next(err);
    }
});

router.post('/register/coach', async (req: AuthenticatedRequest, res, next) => {
    try {
        const actor = extractOptionalAuthenticatedUser(req);
        const result = await authService.registerCoach(req.body);
        void auditLogService.logFromRequest(req, {
            actorOverride: actor
                ? { id: actor.id, username: actor.username, roles: actor.roles, centreId: actor.centreId ?? null }
                : { username: result.username, roles: ['COACH'] },
            centreId: req.body?.centreId ? Number(req.body.centreId) : null,
            module: 'AUTH',
            action: 'COACH_REGISTERED',
            targetType: 'Coach',
            targetId: result.employeeId,
            targetLabel: result.username,
            summary: `Coach ${result.username} (${result.employeeId}) registered`,
            metadata: { employeeId: result.employeeId, email: req.body?.email }
        });
        return res.json({ success: true, body: result, message: 'Coach registered successfully' });
    } catch (err) {
        next(err);
    }
});

router.post('/register/player', upload.single('passportPhoto'), async (req: AuthenticatedRequest, res, next) => {
    try {
        const file = req.file;
        const requestedAdjustment = parseInitialTuitionAdjustmentFromRequest(req.body);
        let authorizedActor: { id: number; username: string } | undefined;
        let activeActor: AuthenticatedUser | null = null;

        const token = extractTokenFromRequest(req);
        if (token) {
            try {
                const decoded = jwt.verify(token, getJwtSecret()) as AuthenticatedUser;
                const activeSession = sessionService.validateAndTouchSession(decoded.sid);
                if (activeSession) {
                    activeActor = decoded;
                    if (isCrossCentreRole(decoded.roles)) {
                        authorizedActor = { id: Number(decoded.id), username: decoded.username };
                    }
                }
            } catch {
                // Ignore invalid/expired token unless an admin-only tuition adjustment was requested
            }
        }

        if (requestedAdjustment && !authorizedActor) {
            void auditLogService.logFromRequest(req, {
                actorOverride: activeActor
                    ? { id: activeActor.id, username: activeActor.username, roles: activeActor.roles }
                    : null,
                module: 'SECURITY',
                action: 'UNAUTHORIZED_TUITION_ADJUSTMENT_ATTEMPT',
                status: 'FAILURE',
                severity: 'WARNING',
                summary: `Blocked unauthorized initial tuition adjustment during registration of ${req.body?.username || 'player'}`
            });
            throw new AppError(
                'Only authenticated Admins or Directors may apply an initial tuition adjustment during registration.',
                403,
                'Forbidden'
            );
        }

        const result = await authService.registerPlayer(
            req.body,
            file ? file.buffer : undefined,
            file ? file.originalname : undefined,
            file ? file.mimetype : undefined,
            authorizedActor
                ? { allowInitialTuitionAdjustment: true, actor: authorizedActor }
                : undefined
        );
        void auditLogService.logFromRequest(req, {
            actorOverride: activeActor
                ? {
                      id: activeActor.id,
                      username: activeActor.username,
                      roles: activeActor.roles,
                      centreId: activeActor.centreId ?? null
                  }
                : { id: result.player?.id ?? null, username: req.body?.username, roles: ['PLAYER'] },
            centreId: result.player?.centreId ?? null,
            module: 'PLAYERS',
            action: 'PLAYER_REGISTERED',
            targetType: 'Player',
            targetId: result.player?.id ?? req.body?.username,
            targetLabel: `${req.body?.firstName || ''} ${req.body?.lastName || ''}`.trim() || req.body?.username,
            summary: `Registered player ${req.body?.firstName || ''} ${req.body?.lastName || ''} (${req.body?.username || ''})`.trim(),
            metadata: {
                playerId: result.player?.playerId,
                parentId: result.player?.parentId,
                centreId: result.player?.centreId,
                initialTuitionAdjusted: Boolean(result.initialTuitionInvoice),
                discounted: req.body?.discounted,
                percentDiscount: req.body?.percentDiscount
            }
        });
        return res.status(201).json({
            success: true,
            body: result.initialTuitionInvoice ? { invoice: result.initialTuitionInvoice } : undefined,
            message: result.message
        });
    } catch (err) {
        next(err);
    }
});

router.post('/register/admin', async (req: AuthenticatedRequest, res, next) => {
    try {
        const actor = extractOptionalAuthenticatedUser(req);
        const result = await authService.registerAdmin(req.body);
        void auditLogService.logFromRequest(req, {
            actorOverride: actor
                ? { id: actor.id, username: actor.username, roles: actor.roles }
                : { username: result.username, roles: ['ADMIN'] },
            module: 'AUTH',
            action: 'ADMIN_REGISTERED',
            targetType: 'Admin',
            targetLabel: result.username,
            severity: 'WARNING',
            summary: `Administrator account ${result.username} registered`,
            metadata: { email: req.body?.email }
        });
        return res.json({ success: true, body: result, message: 'Admin registered successfully' });
    } catch (err) {
        next(err);
    }
});

router.post('/register/director', async (req: AuthenticatedRequest, res, next) => {
    try {
        const actor = extractOptionalAuthenticatedUser(req);
        const result = await authService.registerDirector(req.body);
        void auditLogService.logFromRequest(req, {
            actorOverride: actor
                ? { id: actor.id, username: actor.username, roles: actor.roles }
                : { username: result.username, roles: ['DIRECTOR'] },
            module: 'AUTH',
            action: 'DIRECTOR_REGISTERED',
            targetType: 'Director',
            targetId: result.employeeId,
            targetLabel: result.username,
            severity: 'WARNING',
            summary: `Director account ${result.username} (${result.employeeId}) registered`,
            metadata: { employeeId: result.employeeId, email: req.body?.email }
        });
        return res.json({ success: true, message: result.message });
    } catch (err) {
        next(err);
    }
});

router.post('/register/parent', async (req: AuthenticatedRequest, res, next) => {
    try {
        const actor = extractOptionalAuthenticatedUser(req);
        const result = await authService.registerParent(req.body);
        void auditLogService.logFromRequest(req, {
            actorOverride: actor
                ? { id: actor.id, username: actor.username, roles: actor.roles, centreId: actor.centreId ?? null }
                : { username: req.body?.username, roles: ['PARENT'] },
            module: 'PARENTS',
            action: 'PARENT_REGISTERED',
            targetType: 'Parent',
            targetLabel: `${req.body?.firstName || ''} ${req.body?.lastName || ''}`.trim() || req.body?.username,
            summary: `Parent/guardian account ${req.body?.username || ''} registered`,
            metadata: { phone: req.body?.phone, email: req.body?.email }
        });
        return res.json({ success: true, message: result.message });
    } catch (err) {
        next(err);
    }
});

router.put('/parent/:id', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const parentId = parseInt(req.params.id);
        const result = await authService.updateParent(parentId, req.body);
        void auditLogService.logFromRequest(req, {
            module: 'PARENTS',
            action: 'PARENT_PROFILE_UPDATED',
            targetType: 'Parent',
            targetId: parentId,
            targetLabel: `${req.body?.firstName || ''} ${req.body?.lastName || ''}`.trim() || req.body?.username,
            summary: `Updated parent profile #${parentId}`,
            metadata: { username: req.body?.username, phone: req.body?.phone, email: req.body?.email }
        });
        return res.json({ success: true, message: result.message });
    } catch (err) {
        next(err);
    }
});

router.put('/parents/:id', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const parentId = parseInt(req.params.id);
        const result = await authService.updateParent(parentId, req.body);
        void auditLogService.logFromRequest(req, {
            module: 'PARENTS',
            action: 'PARENT_PROFILE_UPDATED',
            targetType: 'Parent',
            targetId: parentId,
            targetLabel: `${req.body?.firstName || ''} ${req.body?.lastName || ''}`.trim() || req.body?.username,
            summary: `Updated parent profile #${parentId}`,
            metadata: { username: req.body?.username, phone: req.body?.phone, email: req.body?.email }
        });
        return res.json({ success: true, message: result.message });
    } catch (err) {
        next(err);
    }
});

router.post('/force-change-password', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const userId = req.user!.id;
        const result = await authService.forceChangePassword(userId, req.body);
        void auditLogService.logFromRequest(req, {
            module: 'AUTH',
            action: 'AUTH_PASSWORD_CHANGED',
            targetType: 'User',
            targetId: userId,
            targetLabel: req.user?.username,
            severity: 'WARNING',
            summary: `User ${req.user?.username || userId} changed their password`
        });
        return res.json({ success: true, body: result, message: 'Password updated successfully' });
    } catch (err: any) {
        void auditLogService.logFromRequest(req, {
            module: 'AUTH',
            action: 'AUTH_PASSWORD_CHANGE_FAILED',
            targetType: 'User',
            targetId: req.user?.id,
            targetLabel: req.user?.username,
            status: 'FAILURE',
            severity: 'WARNING',
            summary: `Password change failed for user ${req.user?.username || req.user?.id}`,
            metadata: { reason: err?.message }
        });
        next(err);
    }
});

export default router;
