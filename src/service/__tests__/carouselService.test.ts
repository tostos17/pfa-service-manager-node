import { getSlideScheduleStatus, isSlideCurrentlyVisible, isValidImageUrl, parseOptionalDate } from '../CarouselService';

describe('CarouselService helpers', () => {
    const now = new Date('2026-12-25T12:00:00.000Z');

    test('validates http and https image URLs', () => {
        expect(isValidImageUrl('https://cdn.example.com/banner.jpg')).toBe(true);
        expect(isValidImageUrl('http://example.com/photo.png')).toBe(true);
        expect(isValidImageUrl('javascript:alert(1)')).toBe(false);
        expect(isValidImageUrl('')).toBe(false);
        expect(isValidImageUrl(null)).toBe(false);
    });

    test('computes schedule status for live, hidden, scheduled, and expired slides', () => {
        expect(getSlideScheduleStatus({ isActive: true, startAt: null, endAt: null }, now)).toBe('LIVE');
        expect(isSlideCurrentlyVisible({ isActive: true, startAt: null, endAt: null }, now)).toBe(true);

        expect(getSlideScheduleStatus({ isActive: false, startAt: null, endAt: null }, now)).toBe('HIDDEN');
        expect(isSlideCurrentlyVisible({ isActive: false, startAt: null, endAt: null }, now)).toBe(false);

        expect(
            getSlideScheduleStatus(
                { isActive: true, startAt: new Date('2026-12-26T00:00:00.000Z'), endAt: null },
                now
            )
        ).toBe('SCHEDULED');

        expect(
            getSlideScheduleStatus(
                { isActive: true, startAt: null, endAt: new Date('2026-12-24T23:59:59.000Z') },
                now
            )
        ).toBe('EXPIRED');

        expect(
            getSlideScheduleStatus(
                {
                    isActive: true,
                    startAt: new Date('2026-12-20T00:00:00.000Z'),
                    endAt: new Date('2026-12-27T00:00:00.000Z')
                },
                now
            )
        ).toBe('LIVE');
    });

    test('parses optional dates and rejects invalid strings', () => {
        expect(parseOptionalDate(null)).toBeNull();
        expect(parseOptionalDate('')).toBeNull();
        expect(parseOptionalDate('2026-12-31T00:00:00Z')).toBeInstanceOf(Date);
        expect(() => parseOptionalDate('not-a-date')).toThrow();
    });
});
