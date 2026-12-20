import { SessionService, DEFAULT_SESSION_INACTIVITY_TIMEOUT_MS } from '../SessionService';

describe('SessionService 5-minute inactivity timeout', () => {
    test('defaults to 5 minutes (300,000 ms) inactivity timeout', () => {
        const service = new SessionService();
        expect(service.getInactivityTimeoutMs()).toBe(5 * 60 * 1000);
        expect(DEFAULT_SESSION_INACTIVITY_TIMEOUT_MS).toBe(300_000);
    });

    test('expires session after 5 minutes of inactivity', () => {
        const service = new SessionService(5 * 60 * 1000);
        const start = 1_700_000_000_000;
        const session = service.createSession(1, 'admin', start);

        // Still active at 4m 59s
        const stillValid = service.getSession(session.sid, start + 4 * 60 * 1000 + 59 * 1000);
        expect(stillValid).not.toBeNull();

        // Expired at exactly 5m 00s
        const expired = service.validateAndTouchSession(session.sid, start + 5 * 60 * 1000);
        expect(expired).toBeNull();

        // Remains closed on subsequent checks
        expect(service.getSession(session.sid, start + 5 * 60 * 1000 + 1000)).toBeNull();
    });

    test('extends expiration by 5 minutes on activity (sliding window)', () => {
        const service = new SessionService(5 * 60 * 1000);
        const start = 1_700_000_000_000;
        const session = service.createSession(2, 'coach', start);

        // Activity at 4 minutes extends expiry to 9 minutes
        const touched = service.validateAndTouchSession(session.sid, start + 4 * 60 * 1000);
        expect(touched).not.toBeNull();
        expect(touched!.expiresAt).toBe(start + 9 * 60 * 1000);

        // Still active at 8m 59s
        expect(service.validateAndTouchSession(session.sid, start + 8 * 60 * 1000 + 59 * 1000)).not.toBeNull();

        // Idle for 5 full minutes after last touch -> expired
        expect(service.validateAndTouchSession(session.sid, start + 14 * 60 * 1000)).toBeNull();
    });

    test('immediately closes session when revoked (logout)', () => {
        const service = new SessionService(5 * 60 * 1000);
        const start = 1_700_000_000_000;
        const session = service.createSession(3, 'director', start);

        expect(service.revokeSession(session.sid)).toBe(true);
        expect(service.validateAndTouchSession(session.sid, start + 1000)).toBeNull();
    });
});
