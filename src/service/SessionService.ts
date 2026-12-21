import { randomUUID } from 'crypto';

export const DEFAULT_SESSION_INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

export interface SessionRecord {
    sid: string;
    userId: number;
    username: string;
    createdAt: number;
    lastActivityAt: number;
    expiresAt: number;
}

export class SessionService {
    private sessions = new Map<string, SessionRecord>();
    private readonly inactivityTimeoutMs: number;
    private cleanupTimer: NodeJS.Timeout | null = null;

    constructor(inactivityTimeoutMs?: number) {
        const envTimeout = process.env.SESSION_INACTIVITY_TIMEOUT_MS
            ? parseInt(process.env.SESSION_INACTIVITY_TIMEOUT_MS, 10)
            : NaN;

        this.inactivityTimeoutMs =
            typeof inactivityTimeoutMs === 'number' && inactivityTimeoutMs > 0
                ? inactivityTimeoutMs
                : !Number.isNaN(envTimeout) && envTimeout > 0
                  ? envTimeout
                  : DEFAULT_SESSION_INACTIVITY_TIMEOUT_MS;

        this.startCleanupTimer();
    }

    getInactivityTimeoutMs(): number {
        return this.inactivityTimeoutMs;
    }

    createSession(userId: number, username: string, now: number = Date.now()): SessionRecord {
        const sid = randomUUID();
        const record: SessionRecord = {
            sid,
            userId,
            username,
            createdAt: now,
            lastActivityAt: now,
            expiresAt: now + this.inactivityTimeoutMs
        };
        this.sessions.set(sid, record);
        return record;
    }

    validateAndTouchSession(sid?: string, now: number = Date.now()): SessionRecord | null {
        if (!sid) {
            return null;
        }

        const record = this.sessions.get(sid);
        if (!record) {
            return null;
        }

        if (now >= record.expiresAt) {
            this.sessions.delete(sid);
            return null;
        }

        record.lastActivityAt = now;
        record.expiresAt = now + this.inactivityTimeoutMs;
        return record;
    }

    getSession(sid?: string, now: number = Date.now()): SessionRecord | null {
        if (!sid) {
            return null;
        }

        const record = this.sessions.get(sid);
        if (!record) {
            return null;
        }

        if (now >= record.expiresAt) {
            this.sessions.delete(sid);
            return null;
        }

        return record;
    }

    revokeSession(sid?: string): boolean {
        if (!sid) {
            return false;
        }
        return this.sessions.delete(sid);
    }

    revokeUserSessions(userId: number): number {
        let removed = 0;
        for (const [sid, record] of this.sessions.entries()) {
            if (record.userId === userId) {
                this.sessions.delete(sid);
                removed++;
            }
        }
        return removed;
    }

    pruneExpiredSessions(now: number = Date.now()): number {
        let removed = 0;
        for (const [sid, record] of this.sessions.entries()) {
            if (now >= record.expiresAt) {
                this.sessions.delete(sid);
                removed++;
            }
        }
        return removed;
    }

    clearAll(): void {
        this.sessions.clear();
    }

    getActiveSessionCount(now: number = Date.now()): number {
        this.pruneExpiredSessions(now);
        return this.sessions.size;
    }

    private startCleanupTimer(): void {
        const intervalMs = Math.min(60 * 1000, Math.max(1000, this.inactivityTimeoutMs));
        this.cleanupTimer = setInterval(() => {
            this.pruneExpiredSessions();
        }, intervalMs);

        // Ensure the timer never prevents graceful process or test runner shutdown
        if (typeof this.cleanupTimer.unref === 'function') {
            this.cleanupTimer.unref();
        }
    }
}

export const sessionService = new SessionService();
