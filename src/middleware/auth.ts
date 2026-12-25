import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { sessionService } from '../service/SessionService';
import { auditLogService } from '../service/AuditLogService';

export interface AuthenticatedUser {
    id: number;
    username: string;
    roles: string[];
    centreId?: number | null;
    centreName?: string | null;
    sid?: string;
}

export interface AuthenticatedRequest extends Request {
    user?: AuthenticatedUser;
    sessionExpiresAt?: number;
}

export const getJwtSecret = (): string => {
    return process.env.JWT_SECRET || 'supersecretkeyformigratedpfaapp';
};

export const extractTokenFromRequest = (req: Request): string => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        return authHeader.split(' ')[1];
    }
    if (req.query.token && typeof req.query.token === 'string') {
        return req.query.token;
    }
    if (req.body && typeof req.body.token === 'string') {
        return req.body.token;
    }
    return '';
};

export const isCrossCentreRole = (roles?: string[]): boolean => {
    if (!roles || roles.length === 0) return false;
    const normalized = roles.map((r) => r.toUpperCase());
    return (
        normalized.includes('ADMIN') ||
        normalized.includes('ROLE_ADMIN') ||
        normalized.includes('DIRECTOR') ||
        normalized.includes('ROLE_DIRECTOR')
    );
};

export const authenticateJwt = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    let token = '';
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.split(' ')[1];
    } else if (req.query.token) {
        token = req.query.token as string;
    }

    if (!token) {
        return res.status(401).json({ success: false, error: 'Unauthorized', message: 'Missing token' });
    }

    try {
        const decoded = jwt.verify(token, getJwtSecret()) as AuthenticatedUser;

        const activeSession = sessionService.validateAndTouchSession(decoded.sid);
        if (!activeSession) {
            return res.status(401).json({
                success: false,
                error: 'Unauthorized',
                message: 'Session expired due to inactivity. Please log in again.'
            });
        }

        req.user = decoded;
        req.sessionExpiresAt = activeSession.expiresAt;
        return next();
    } catch (error) {
        return res.status(401).json({ success: false, error: 'Unauthorized', message: 'Invalid or expired token' });
    }
};

export const requireRoles = (allowedRoles: string[]) => {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
        if (!req.user) {
            return res.status(401).json({ success: false, error: 'Unauthorized' });
        }

        const normalizedUserRoles = req.user.roles.map((r) => r.toUpperCase());
        const hasRole = allowedRoles.some((role) => {
            const normalized = role.toUpperCase();
            return (
                normalizedUserRoles.includes(normalized) ||
                normalizedUserRoles.includes(`ROLE_${normalized}`) ||
                normalizedUserRoles.includes(normalized.replace('ROLE_', ''))
            );
        });

        if (!hasRole) {
            void auditLogService.logFromRequest(req, {
                module: 'SECURITY',
                action: 'ACCESS_DENIED',
                status: 'FAILURE',
                severity: 'WARNING',
                summary: `Access denied for ${req.user.username} on ${req.method} ${req.originalUrl || req.url}`,
                metadata: {
                    requiredRoles: allowedRoles,
                    userRoles: req.user.roles
                }
            });
            return res.status(403).json({ success: false, error: 'Forbidden', message: 'Insufficient permissions' });
        }

        return next();
    };
};
