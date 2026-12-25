import { AppDataSource } from '../../config/database';
import {
    computeBmi,
    computeTenureLabel,
    extractYearMonth,
    formatMonthYear,
    normalizeNonNegativeInt,
    normalizeSafeUrl,
    normalizeYearMonthOverride,
    playerCvService
} from '../PlayerCvService';
import { Player } from '../../model/Player';
import { PlayerCv } from '../../model/PlayerCv';
import { storageService } from '../StorageService';

describe('PlayerCvService helpers & rendering', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('extracts and formats Month & Year joined dates cleanly', () => {
        expect(extractYearMonth('2024-03-15')).toBe('2024-03');
        expect(formatMonthYear('2024-03-15')).toBe('March 2024');
        expect(formatMonthYear('2022-11')).toBe('November 2022');
        expect(formatMonthYear('')).toBe('N/A');
    });

    test('validates optional joinedDateOverride in YYYY-MM format', () => {
        expect(normalizeYearMonthOverride(null)).toBeNull();
        expect(normalizeYearMonthOverride('   ')).toBeNull();
        expect(normalizeYearMonthOverride('2023-09')).toBe('2023-09');
        expect(() => normalizeYearMonthOverride('2023-13')).toThrow();
        expect(() => normalizeYearMonthOverride('09/2023')).toThrow();
    });

    test('computes human-readable academy tenure label', () => {
        const ref = new Date('2026-12-25T00:00:00Z');
        expect(computeTenureLabel('2024-03', ref)).toBe('2 yrs 9 mos');
        expect(computeTenureLabel('2026-06', ref)).toBe('6 months');
        expect(computeTenureLabel('2026-12', ref)).toBe('< 1 month');
    });

    test('validates non-negative integer overrides, URLs, and BMI', () => {
        expect(normalizeNonNegativeInt(undefined, 'Legacy caps')).toBe(0);
        expect(normalizeNonNegativeInt('12', 'Legacy caps')).toBe(12);
        expect(() => normalizeNonNegativeInt(-1, 'Legacy caps')).toThrow();
        expect(() => normalizeNonNegativeInt(2.5, 'Legacy caps')).toThrow();

        expect(normalizeSafeUrl('https://youtube.com/watch?v=abc', 'Video')).toBe('https://youtube.com/watch?v=abc');
        expect(() => normalizeSafeUrl('javascript:alert(1)', 'Video')).toThrow();

        expect(computeBmi(175, 68)).toBe(22.2);
        expect(computeBmi(0, 68)).toBeNull();
    });

    test('aggregates live stats with optional overrides and safeguards personal contact by default', async () => {
        const mockPlayer: any = {
            id: 42,
            playerId: 'uuid-player-42',
            firstName: 'Samuel',
            middleName: 'Chidi',
            lastName: 'Eze',
            dateOfBirth: '2011-05-10',
            stateOfOrigin: 'Lagos',
            country: 'Nigeria',
            passportUrl: 'https://cdn.example.com/samuel.jpg',
            status: 'ACTIVE',
            email: 'samuel@private.example',
            phone: '08011112222',
            address: '12 Private Rd',
            registrationDate: '2024-09-12',
            parent: {
                title: 'Mr',
                firstName: 'Emeka',
                lastName: 'Eze',
                phone: '08099998888',
                email: 'emeka@private.example'
            },
            centre: {
                id: 1,
                code: 'HQ',
                name: 'Lagos Main Centre',
                address: 'Surulere Stadium',
                phone: '08000001111'
            },
            playerProfile: {
                position: 'MIDFIELDER',
                dominantFoot: 'LEFT',
                preferredJerseyNumber: 8,
                heightCm: 164,
                weightKg: 54,
                biography: 'Creative left-footed midfielder.',
                category: { name: 'U15' }
            }
        };

        const mockCv: any = {
            id: 5,
            playerDbId: 42,
            referenceCode: 'PFA-CV-2026-0042-AB12',
            joinedDateOverride: '2023-02',
            headline: 'Left-Footed Box-to-Box Playmaker',
            secondaryPositions: ['WINGER'],
            playingStyle: 'Controls tempo and breaks lines with passes.',
            coachEndorsement: 'Outstanding tactical intelligence.',
            keyStrengths: ['Vision', 'Set Pieces'],
            achievements: [{ title: 'U15 Cup MVP', year: '2025', competition: 'Lagos Youth Cup' }],
            previousClubs: [],
            education: [{ institution: 'King’s College', level: 'Secondary', period: '2022–Present' }],
            highlightVideos: [{ title: '2025 Highlights', url: 'https://youtube.com/watch?v=test' }],
            legacyCaps: 5,
            legacyGoals: 3,
            legacyAssists: 2,
            sectionConfig: { showPersonalContact: false },
            templateTheme: 'CLASSIC_NAVY',
            updatedAt: new Date('2026-12-20T00:00:00Z')
        };

        jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
            if (entity === Player) {
                return { findOne: jest.fn().mockResolvedValue(mockPlayer) } as any;
            }
            if (entity === PlayerCv) {
                return { findOne: jest.fn().mockResolvedValue(mockCv) } as any;
            }
            return {} as any;
        });

        jest.spyOn(AppDataSource, 'query')
            .mockResolvedValueOnce([{ totalCaps: 14, starts: 11, subAppearances: 3, competitiveCaps: 9, friendlyCaps: 5 }])
            .mockResolvedValueOnce([{ liveGoals: 7, penaltyGoals: 2, freekickGoals: 1, liveAssists: 6 }])
            .mockResolvedValueOnce([{ yellowCards: 2, redCards: 0 }])
            .mockResolvedValueOnce([{ latestHeight: 166, latestWeight: 56, latestSpeed: 28.4, peakSpeed: 29.1, lastMeasuredDate: '2026-11-15' }])
            .mockResolvedValueOnce([
                {
                    assessmentDate: '2026-11-20',
                    assessorName: 'Coach Musa',
                    ballControl: 5,
                    passing: 4,
                    scanning: 5,
                    decision: 4,
                    positionalPlay: 4,
                    sprint: 4,
                    agility: 5,
                    totalScore: 31,
                    overallAverage: 4.43,
                    remarks: 'Ready for U17 promotion.'
                }
            ])
            .mockResolvedValueOnce([{ count: 3, careerAvg: 4.25 }])
            .mockResolvedValueOnce([{ totalSessions: 40, presentCount: 38, absentCount: 1, excusedCount: 1, injuredCount: 0 }]);

        const cv = await playerCvService.getPlayerCv(42);

        expect(cv.tenure.joinedMonthYear).toBe('February 2023');
        expect(cv.tenure.isOverridden).toBe(true);
        expect(cv.stats.totalCaps).toBe(19); // 14 live + 5 legacy
        expect(cv.stats.totalGoals).toBe(10); // 7 live + 3 legacy
        expect(cv.stats.totalAssists).toBe(8); // 6 live + 2 legacy
        expect(cv.physical.heightCm).toBe(166);
        expect(cv.physical.peakSpeedKmh).toBe(29.1);
        expect(cv.training.attendanceRate).toBe(95);
        expect(cv.editorial.sectionConfig.showPersonalContact).toBe(false);

        // Printable HTML hides personal contact when showPersonalContact is false
        const htmlHidden = playerCvService.buildPrintableCvHtml(cv);
        expect(htmlHidden).toContain('February 2023');
        expect(htmlHidden).toContain('19');
        expect(htmlHidden).toContain('10');
        expect(htmlHidden).toContain('PFA-CV-2026-0042-AB12');
        expect(htmlHidden).not.toContain('08011112222');
        expect(htmlHidden).not.toContain('08099998888');
        expect(htmlHidden).toContain('safeguarded');

        // Printable HTML reveals personal contact when explicitly toggled on
        cv.editorial.sectionConfig.showPersonalContact = true;
        const htmlVisible = playerCvService.buildPrintableCvHtml(cv);
        expect(htmlVisible).toContain('08011112222');
        expect(htmlVisible).toContain('08099998888');
        expect(htmlVisible).toContain('Pioneers Football Academy');

        // Custom CV photo takes precedence over passportUrl and respects showPhoto toggle
        cv.editorial.effectivePhotoUrl = 'https://cdn.example.com/custom-cv-photo.jpg';
        const htmlCustomPhoto = playerCvService.buildPrintableCvHtml(cv);
        expect(htmlCustomPhoto).toContain('https://cdn.example.com/custom-cv-photo.jpg');

        cv.editorial.sectionConfig.showPhoto = false;
        const htmlNoPhoto = playerCvService.buildPrintableCvHtml(cv);
        expect(htmlNoPhoto).not.toContain('https://cdn.example.com/custom-cv-photo.jpg');
    });

    test('validates CV photo uploads and rejects unsupported MIME types', async () => {
        await expect(
            playerCvService.uploadCvPhoto(
                42,
                { buffer: Buffer.from('not-an-image'), originalname: 'doc.pdf', mimetype: 'application/pdf', size: 12 },
                1
            )
        ).rejects.toThrow(/Invalid image format/i);

        const uploadSpy = jest.spyOn(storageService, 'uploadFile').mockResolvedValue('https://s3.example.com/cv-photos/42.jpg');
        const saveSpy = jest.fn(async (entity) => entity);
        jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
            if (entity === Player) {
                return { findOne: jest.fn().mockResolvedValue({ id: 42, playerId: 'uuid-42' }) } as any;
            }
            if (entity === PlayerCv) {
                return {
                    findOne: jest.fn().mockResolvedValue({ id: 5, playerDbId: 42, referenceCode: 'PFA-CV-2026-0042' }),
                    save: saveSpy
                } as any;
            }
            return {} as any;
        });
        jest.spyOn(playerCvService, 'getPlayerCv').mockResolvedValue({
            editorial: { cvPhotoUrl: 'https://s3.example.com/cv-photos/42.jpg', isCustomPhoto: true }
        } as any);

        const updated = await playerCvService.uploadCvPhoto(
            42,
            { buffer: Buffer.from([1, 2, 3]), originalname: 'kit.jpg', mimetype: 'image/jpeg', size: 3 },
            1
        );

        expect(uploadSpy).toHaveBeenCalledWith(expect.any(Buffer), 'kit.jpg', 'image/jpeg', 'cv-photos');
        expect(saveSpy).toHaveBeenCalledWith(expect.objectContaining({ cvPhotoUrl: 'https://s3.example.com/cv-photos/42.jpg' }));
        expect(updated.editorial.isCustomPhoto).toBe(true);
    });
});
