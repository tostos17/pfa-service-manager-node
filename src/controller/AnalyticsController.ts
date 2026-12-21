import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { analyticsService } from '../service/AnalyticsService';
import { authenticateJwt, requireRoles, getJwtSecret, AuthenticatedUser } from '../middleware/auth';

const router = Router();

// Lightweight in-memory rate limit for the public tracking endpoint (60 hits/min per IP)
const RATE_WINDOW_MS = 60_000;
const MAX_HITS_PER_WINDOW = 60;
const ipHits = new Map<string, { count: number; resetAt: number }>();

const isRateLimited = (ip: string): boolean => {
    const now = Date.now();
    const record = ipHits.get(ip);
    if (!record || now >= record.resetAt) {
        ipHits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
        if (ipHits.size > 5000) {
            for (const [k, v] of ipHits.entries()) {
                if (now >= v.resetAt) ipHits.delete(k);
            }
        }
        return false;
    }
    record.count += 1;
    return record.count > MAX_HITS_PER_WINDOW;
};

// Public non-blocking tracking endpoint (supports sendBeacon + fetch keepalive)
router.post('/public/analytics/track', async (req, res) => {
    try {
        const ip = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
        if (isRateLimited(ip)) {
            return res.sendStatus(204);
        }

        const body = req.body && typeof req.body === 'object' ? req.body : {};

        // Optional authenticated context if a valid Bearer token is provided
        let userId: number | null = null;
        let userRole: string | null = body.userRole || null;
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
            try {
                const decoded = jwt.verify(authHeader.split(' ')[1], getJwtSecret()) as AuthenticatedUser;
                userId = decoded.id ? Number(decoded.id) : null;
                userRole = decoded.roles?.[0] || userRole;
            } catch {
                // Treat invalid/expired tokens as anonymous public traffic
            }
        }

        await analyticsService.recordHit({
            type: body.type === 'EVENT' ? 'EVENT' : 'PAGE_VIEW',
            path: body.path,
            eventName: body.eventName,
            visitorId: body.visitorId,
            referrer: body.referrer,
            userRole,
            userId,
            userAgent: req.headers['user-agent'],
            currentHost: req.headers.host
        });

        return res.sendStatus(204);
    } catch {
        // Never break user browsing because of analytics errors
        return res.sendStatus(204);
    }
});

// Admin & Director Usage Analytics dashboard endpoint
router.get('/admin/analytics/summary', authenticateJwt, requireRoles(['ADMIN', 'DIRECTOR']), async (req, res, next) => {
    try {
        const days = parseInt((req.query.days as string) || '30', 10);
        const summary = await analyticsService.getSummary(days);
        return res.json({ success: true, body: summary });
    } catch (err) {
        next(err);
    }
});

export default router;
