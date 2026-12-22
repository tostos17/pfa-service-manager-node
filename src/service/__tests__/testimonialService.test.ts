import { AppDataSource } from '../../config/database';
import {
    TestimonialService,
    validateAuthorName,
    validateTestimonialContent,
    validateRating,
    validateOptionalImageUrl,
    validateTestimonialStatus,
    isTestimonialPubliclyVisible,
    computeTestimonialSummary,
    MAX_TESTIMONIALS_PER_PARENT
} from '../TestimonialService';
import { Parent } from '../../model/Parent';
import { ParentTestimonial } from '../../model/ParentTestimonial';
import { Player } from '../../model/Player';
import { Centre } from '../../model/Centre';

describe('TestimonialService validation & summary helpers', () => {
    test('validates author display name bounds and strips control chars', () => {
        expect(validateAuthorName('  Mrs. Folake Adeyemi  ')).toBe('Mrs. Folake Adeyemi');
        expect(validateAuthorName('Mr.\x00 Ade')).toBe('Mr. Ade');
        expect(() => validateAuthorName('')).toThrow(/between 2 and 120/);
        expect(() => validateAuthorName('A')).toThrow(/between 2 and 120/);
        expect(() => validateAuthorName('A'.repeat(121))).toThrow(/between 2 and 120/);
    });

    test('validates testimonial content length bounds', () => {
        const valid = 'Pioneers Football Academy has transformed our son in discipline and confidence.';
        expect(validateTestimonialContent(`  ${valid}  `)).toBe(valid);
        expect(() => validateTestimonialContent('Too short')).toThrow(/at least 20/);
        expect(() => validateTestimonialContent('x'.repeat(1001))).toThrow(/at most 1000/);
    });

    test('validates ratings strictly as 1-5 integers', () => {
        expect(validateRating(undefined)).toBe(5);
        expect(validateRating(1)).toBe(1);
        expect(validateRating('4')).toBe(4);
        expect(validateRating(5)).toBe(5);
        expect(() => validateRating(0)).toThrow(/between 1 and 5/);
        expect(() => validateRating(6)).toThrow(/between 1 and 5/);
        expect(() => validateRating(4.5)).toThrow(/between 1 and 5/);
        expect(() => validateRating('abc')).toThrow(/between 1 and 5/);
    });

    test('validates optional avatar URLs and rejects unsafe schemes', () => {
        expect(validateOptionalImageUrl(null)).toBeNull();
        expect(validateOptionalImageUrl('   ')).toBeNull();
        expect(validateOptionalImageUrl('https://cdn.example.com/avatar.jpg')).toBe(
            'https://cdn.example.com/avatar.jpg'
        );
        expect(validateOptionalImageUrl('http://example.com/photo.png')).toBe(
            'http://example.com/photo.png'
        );
        expect(() => validateOptionalImageUrl('javascript:alert(1)')).toThrow(/http:\/\/ or https:\/\//);
        expect(() => validateOptionalImageUrl('data:image/png;base64,abc')).toThrow(/http:\/\/ or https:\/\//);
    });

    test('validates moderation statuses', () => {
        expect(validateTestimonialStatus('pending')).toBe('PENDING');
        expect(validateTestimonialStatus('APPROVED')).toBe('APPROVED');
        expect(validateTestimonialStatus(' rejected ')).toBe('REJECTED');
        expect(() => validateTestimonialStatus('PUBLISHED')).toThrow(/Status must be one of/);
    });

    test('determines public visibility and computes summary statistics accurately', () => {
        const sample = [
            { status: 'APPROVED' as const, isActive: true, isFeatured: true, rating: 5 },
            { status: 'APPROVED' as const, isActive: true, isFeatured: false, rating: 4 },
            { status: 'APPROVED' as const, isActive: false, isFeatured: true, rating: 5 },
            { status: 'PENDING' as const, isActive: true, isFeatured: false, rating: 5 },
            { status: 'REJECTED' as const, isActive: true, isFeatured: false, rating: 2 }
        ];

        expect(isTestimonialPubliclyVisible(sample[0])).toBe(true);
        expect(isTestimonialPubliclyVisible(sample[2])).toBe(false);
        expect(isTestimonialPubliclyVisible(sample[3])).toBe(false);

        const summary = computeTestimonialSummary(sample);
        expect(summary).toEqual({
            total: 5,
            live: 2,
            approved: 3,
            pending: 1,
            rejected: 1,
            featured: 1,
            averageRating: 4.5
        });
    });
});

describe('TestimonialService business rules & ownership enforcement', () => {
    let service: TestimonialService;

    beforeEach(() => {
        service = new TestimonialService();
        jest.spyOn(service, 'ensureTableExists').mockResolvedValue();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('rejects parent submission when consent is not given', async () => {
        const parentRepo = {
            findOne: jest.fn().mockResolvedValue({
                id: 10,
                firstName: 'Chidi',
                lastName: 'Okafor'
            })
        };
        jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
            if (entity === Parent) return parentRepo as any;
            return {} as any;
        });

        await expect(
            service.submitParentTestimonial(10, {
                authorName: 'Mr. Chidi Okafor',
                content: 'Amazing coaches and wonderful academy discipline for our children!',
                rating: 5,
                consentGiven: false
            })
        ).rejects.toThrow(/confirm your consent/i);
    });

    test('enforces maximum testimonial submission limit per parent', async () => {
        const parentRepo = {
            findOne: jest.fn().mockResolvedValue({
                id: 10,
                firstName: 'Chidi',
                lastName: 'Okafor'
            })
        };
        const testimonialRepo = {
            count: jest.fn().mockResolvedValue(MAX_TESTIMONIALS_PER_PARENT)
        };
        jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
            if (entity === Parent) return parentRepo as any;
            if (entity === ParentTestimonial) return testimonialRepo as any;
            return {} as any;
        });

        await expect(
            service.submitParentTestimonial(10, {
                authorName: 'Mr. Chidi Okafor',
                content: 'Amazing coaches and wonderful academy discipline for our children!',
                rating: 5,
                consentGiven: true
            })
        ).rejects.toThrow(/maximum of 5 testimonials/i);
    });

    test('creates a verified PENDING parent testimonial with auto-inferred centre', async () => {
        const mockCentre = { id: 1, code: 'OWU', name: 'Owutu Centre' };
        const mockParent = { id: 10, title: 'Mrs.', firstName: 'Amina', lastName: 'Bello' };
        const qb = {
            select: jest.fn().mockReturnThis(),
            getRawOne: jest.fn().mockResolvedValue({ maxOrder: 3 })
        };
        const testimonialRepo = {
            count: jest.fn().mockResolvedValue(0),
            createQueryBuilder: jest.fn().mockReturnValue(qb),
            create: jest.fn((data) => ({ ...data })),
            save: jest.fn(async (entity) => ({
                ...entity,
                id: 42,
                createdAt: new Date('2026-12-22T10:00:00Z'),
                updatedAt: new Date('2026-12-22T10:00:00Z')
            }))
        };
        const playerRepo = {
            findOne: jest.fn().mockResolvedValue({ id: 99, centre: mockCentre })
        };

        jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
            if (entity === Parent) return { findOne: jest.fn().mockResolvedValue(mockParent) } as any;
            if (entity === ParentTestimonial) return testimonialRepo as any;
            if (entity === Player) return playerRepo as any;
            if (entity === Centre) return { findOne: jest.fn().mockResolvedValue(mockCentre) } as any;
            return {} as any;
        });

        const result = await service.submitParentTestimonial(10, {
            content: 'Our daughter loves every single session at Pioneers Football Academy!',
            rating: 5,
            headline: 'Top-notch coaching!',
            consentGiven: true
        });

        expect(result.status).toBe('PENDING');
        expect(result.isVerifiedParent).toBe(true);
        expect(result.isPubliclyVisible).toBe(false);
        expect(result.authorName).toBe('Mrs. Amina Bello');
        expect(result.centreName).toBe('Owutu Centre');
        expect(result.displayOrder).toBe(4);
    });

    test('prevents parent from editing another parent testimonial and resets edited testimonial to PENDING', async () => {
        const existingRecord: any = {
            id: 77,
            parentId: 10,
            authorName: 'Mrs. Amina Bello',
            content: 'Original approved testimonial text that is long enough.',
            rating: 5,
            status: 'APPROVED',
            isActive: true,
            isFeatured: false,
            isVerifiedParent: true,
            consentGiven: true,
            moderationNote: 'Looks great',
            reviewedByUserId: 1,
            reviewedAt: new Date('2026-12-20T10:00:00Z'),
            displayOrder: 0,
            createdAt: new Date('2026-12-19T10:00:00Z'),
            updatedAt: new Date('2026-12-20T10:00:00Z')
        };
        const testimonialRepo = {
            findOne: jest.fn().mockResolvedValue(existingRecord),
            save: jest.fn(async (e) => e)
        };
        jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
            if (entity === ParentTestimonial) return testimonialRepo as any;
            return {} as any;
        });

        // Different parent attempting edit -> Forbidden
        await expect(
            service.updateParentTestimonial(999, 77, {
                content: 'Attempting to hijack another parent testimonial here.'
            })
        ).rejects.toThrow(/only edit your own/i);

        // Owning parent edits -> resets status back to PENDING for re-moderation
        const updated = await service.updateParentTestimonial(10, 77, {
            content: 'Updated testimonial sharing even more progress this term at the academy!'
        });
        expect(updated.status).toBe('PENDING');
        expect(updated.moderationNote).toBeNull();
        expect(updated.reviewedByUserId).toBeNull();
        expect(updated.reviewedAt).toBeNull();
        expect(updated.isPubliclyVisible).toBe(false);
    });

    test('public feed excludes private moderation fields and computes aggregate rating', async () => {
        const liveItems: any[] = [
            {
                id: 1,
                parentId: 10,
                authorName: 'Mr. Tunde Balogun',
                authorRole: 'Father of U13 Player',
                authorAvatarUrl: null,
                playerCategory: 'U13',
                headline: 'Outstanding discipline',
                content: 'The coaches care deeply about character as much as football technique.',
                rating: 5,
                status: 'APPROVED',
                isFeatured: true,
                isActive: true,
                isVerifiedParent: true,
                moderationNote: 'Internal admin note should not leak',
                centre: { id: 1, code: 'OWU', name: 'Owutu Centre' },
                displayOrder: 0,
                createdAt: new Date('2026-12-21T10:00:00Z')
            },
            {
                id: 2,
                parentId: 11,
                authorName: 'Mrs. Grace Eze',
                authorRole: 'Mother of U10 Player',
                authorAvatarUrl: null,
                playerCategory: 'U10',
                headline: null,
                content: 'Agbede centre has been a blessing for our neighborhood and kids.',
                rating: 4,
                status: 'APPROVED',
                isFeatured: false,
                isActive: true,
                isVerifiedParent: true,
                moderationNote: 'Another internal note',
                centre: { id: 2, code: 'AGB', name: 'Agbede Centre' },
                displayOrder: 1,
                createdAt: new Date('2026-12-20T10:00:00Z')
            }
        ];

        jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
            if (entity === ParentTestimonial) {
                return { find: jest.fn().mockResolvedValue(liveItems) } as any;
            }
            return {} as any;
        });

        const res = await service.getPublicTestimonials({ centreId: 1 });
        expect(res.summary.totalApproved).toBe(2);
        expect(res.summary.averageRating).toBe(4.5);
        expect(res.summary.centres).toHaveLength(2);
        expect(res.items).toHaveLength(1);
        expect(res.items[0].authorName).toBe('Mr. Tunde Balogun');
        expect((res.items[0] as any).moderationNote).toBeUndefined();
        expect((res.items[0] as any).parentId).toBeUndefined();
    });

    test('ParentTestimonial TypeORM entity has no duplicate physical column mappings', () => {
        const { getMetadataArgsStorage } = require('typeorm');
        const storage = getMetadataArgsStorage();
        const cols = storage.columns
            .filter((c: any) => c.target === ParentTestimonial)
            .map((c: any) => c.options?.name || c.propertyName);
        const joinCols = storage.joinColumns
            .filter((jc: any) => jc.target === ParentTestimonial)
            .map((jc: any) => jc.name || jc.propertyName);

        // No @Column should duplicate a @ManyToOne @JoinColumn name
        for (const jcName of joinCols) {
            expect(cols).not.toContain(jcName);
        }
        // No duplicate @Column names
        expect(new Set(cols).size).toBe(cols.length);
    });
});
