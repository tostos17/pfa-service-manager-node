import { Response, Router } from 'express';
import { authService } from '../service/AuthService';
import { sessionService } from '../service/SessionService';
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

router.post('/login', async (req, res, next) => {
    try {
        const result = await authService.login(req.body);
        return res.json({ success: true, body: result, message: 'Login successful' });
    } catch (err) {
        next(err);
    }
});

router.post('/logout', (req, res, next) => {
    try {
        const token = extractTokenFromRequest(req);
        const result = authService.logout(token);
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

router.post('/register', async (req, res, next) => {
    try {
        const result = await authService.register(req.body);
        return res.json({ success: true, body: result, message: 'User registered successfully' });
    } catch (err) {
        next(err);
    }
});

router.post('/register/coach', async (req, res, next) => {
    try {
        const result = await authService.registerCoach(req.body);
        return res.json({ success: true, body: result, message: 'Coach registered successfully' });
    } catch (err) {
        next(err);
    }
});

router.post('/register/player', upload.single('passportPhoto'), async (req, res, next) => {
    try {
        const file = req.file;
        const requestedAdjustment = parseInitialTuitionAdjustmentFromRequest(req.body);
        let authorizedActor: { id: number; username: string } | undefined;

        const token = extractTokenFromRequest(req);
        if (token) {
            try {
                const decoded = jwt.verify(token, getJwtSecret()) as AuthenticatedUser;
                const activeSession = sessionService.validateAndTouchSession(decoded.sid);
                if (activeSession && isCrossCentreRole(decoded.roles)) {
                    authorizedActor = { id: Number(decoded.id), username: decoded.username };
                }
            } catch {
                // Ignore invalid/expired token unless an admin-only tuition adjustment was requested
            }
        }

        if (requestedAdjustment && !authorizedActor) {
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
        return res.status(201).json({
            success: true,
            body: result.initialTuitionInvoice ? { invoice: result.initialTuitionInvoice } : undefined,
            message: result.message
        });
    } catch (err) {
        next(err);
    }
});

router.post('/register/admin', async (req, res, next) => {
    try {
        const result = await authService.registerAdmin(req.body);
        return res.json({ success: true, body: result, message: 'Admin registered successfully' });
    } catch (err) {
        next(err);
    }
});

router.post('/register/director', async (req, res, next) => {
    try {
        const result = await authService.registerDirector(req.body);
        return res.json({ success: true, message: result.message });
    } catch (err) {
        next(err);
    }
});

router.post('/register/parent', async (req, res, next) => {
    try {
        const result = await authService.registerParent(req.body);
        return res.json({ success: true, message: result.message });
    } catch (err) {
        next(err);
    }
});

router.put('/parent/:id', authenticateJwt, async (req, res, next) => {
    try {
        const result = await authService.updateParent(parseInt(req.params.id), req.body);
        return res.json({ success: true, message: result.message });
    } catch (err) {
        next(err);
    }
});

router.put('/parents/:id', authenticateJwt, async (req, res, next) => {
    try {
        const result = await authService.updateParent(parseInt(req.params.id), req.body);
        return res.json({ success: true, message: result.message });
    } catch (err) {
        next(err);
    }
});

router.post('/force-change-password', authenticateJwt, async (req: any, res, next) => {
    try {
        const userId = req.user.id;
        const result = await authService.forceChangePassword(userId, req.body);
        return res.json({ success: true, body: result, message: 'Password updated successfully' });
    } catch (err) {
        next(err);
    }
});

export default router;
