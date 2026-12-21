import {
    isBotUserAgent,
    detectDeviceType,
    normalizePath,
    normalizeRole,
    normalizeEventKey,
    extractReferrerHost,
    buildDateSeries,
    isValidVisitorKey
} from '../AnalyticsService';

describe('AnalyticsService helpers', () => {
    test('detects common bots and crawlers while allowing normal browsers', () => {
        expect(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(true);
        expect(isBotUserAgent('curl/8.4.0')).toBe(true);
        expect(isBotUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15')).toBe(false);
    });

    test('classifies mobile, tablet, and desktop devices', () => {
        expect(detectDeviceType('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('MOBILE');
        expect(detectDeviceType('Mozilla/5.0 (Linux; Android 13; Pixel 7) Mobile')).toBe('MOBILE');
        expect(detectDeviceType('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe('TABLET');
        expect(detectDeviceType('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0')).toBe('DESKTOP');
    });

    test('normalizes route paths and replaces IDs and UUIDs', () => {
        expect(normalizePath('/players/profile/123e4567-e89b-12d3-a456-426614174000?tab=2')).toBe('/players/profile/:id');
        expect(normalizePath('/dashboard/parents/42/')).toBe('/dashboard/parents/:id');
        expect(normalizePath('')).toBe('/');
    });

    test('normalizes user roles with priority', () => {
        expect(normalizeRole(['ROLE_PARENT'])).toBe('PARENT');
        expect(normalizeRole(['ROLE_COACH', 'ROLE_ADMIN'])).toBe('ADMIN');
        expect(normalizeRole([])).toBeNull();
    });

    test('validates event keys and visitor IDs', () => {
        expect(normalizeEventKey('carousel-click')).toBe('CAROUSEL_CLICK');
        expect(normalizeEventKey('a')).toBeNull();
        expect(isValidVisitorKey('v_12345678-abcd')).toBe(true);
        expect(isValidVisitorKey('bad key!')).toBe(false);
    });

    test('extracts external referrer hosts and ignores self-referrals', () => {
        expect(extractReferrerHost('https://www.google.com/search?q=pfa', 'pfaacademy.com')).toBe('google.com');
        expect(extractReferrerHost('https://pfaacademy.com/login', 'pfaacademy.com')).toBeNull();
        expect(extractReferrerHost('http://localhost:5173/', 'localhost:5173')).toBeNull();
        expect(extractReferrerHost('not-a-url', 'pfaacademy.com')).toBeNull();
    });

    test('builds contiguous UTC date series', () => {
        const series = buildDateSeries(3, new Date('2026-12-21T10:00:00Z'));
        expect(series).toEqual(['2026-12-19', '2026-12-20', '2026-12-21']);
    });
});
