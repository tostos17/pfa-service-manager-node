import { AppDataSource } from '../config/database';
import { ParentTestimonial, TestimonialStatus } from '../model/ParentTestimonial';
import { Parent } from '../model/Parent';
import { Player } from '../model/Player';
import { Centre } from '../model/Centre';
import { AppError } from '../error/AppError';
import { storageService } from './StorageService';

export const MIN_TESTIMONIAL_CONTENT_LENGTH = 20;
export const MAX_TESTIMONIAL_CONTENT_LENGTH = 1000;
export const MAX_HEADLINE_LENGTH = 160;
export const MAX_AUTHOR_NAME_LENGTH = 120;
export const MAX_AUTHOR_ROLE_LENGTH = 120;
export const MAX_PLAYER_CATEGORY_LENGTH = 40;
export const MAX_MODERATION_NOTE_LENGTH = 500;
export const MAX_TESTIMONIALS_PER_PARENT = 5;

export const VALID_TESTIMONIAL_STATUSES: readonly TestimonialStatus[] = [
    'PENDING',
    'APPROVED',
    'REJECTED'
];

export interface UploadedAvatarFile {
    buffer: Buffer;
    originalname: string;
    mimetype: string;
    size: number;
}

export interface ParentTestimonialInput {
    authorName?: string;
    authorRole?: string | null;
    playerCategory?: string | null;
    centreId?: number | string | null;
    headline?: string | null;
    content?: string;
    rating?: number | string;
    consentGiven?: boolean | string;
}

export interface AdminTestimonialInput extends ParentTestimonialInput {
    parentId?: number | string | null;
    authorAvatarUrl?: string | null;
    removeAvatar?: boolean | string;
    status?: TestimonialStatus | string;
    isFeatured?: boolean | string;
    isActive?: boolean | string;
    isVerifiedParent?: boolean | string;
    displayOrder?: number | string;
    moderationNote?: string | null;
    showFirst?: boolean | string;
}

export interface TestimonialModerationInput {
    status: TestimonialStatus | string;
    moderationNote?: string | null;
    isFeatured?: boolean | string;
    isActive?: boolean | string;
}

export interface PublicTestimonialDto {
    id: number;
    authorName: string;
    authorRole: string | null;
    authorAvatarUrl: string | null;
    playerCategory: string | null;
    headline: string | null;
    content: string;
    rating: number;
    isFeatured: boolean;
    isVerifiedParent: boolean;
    centreId: number | null;
    centreCode: string | null;
    centreName: string | null;
    displayOrder: number;
    createdAt: Date;
}

export interface AdminTestimonialDto extends PublicTestimonialDto {
    parentId: number | null;
    parentFullName: string | null;
    status: TestimonialStatus;
    isActive: boolean;
    consentGiven: boolean;
    moderationNote: string | null;
    reviewedByUserId: number | null;
    reviewedAt: Date | null;
    updatedAt: Date;
    isPubliclyVisible: boolean;
}

export interface TestimonialSummaryStats {
    total: number;
    live: number;
    approved: number;
    pending: number;
    rejected: number;
    featured: number;
    averageRating: number;
}

const stripControlChars = (value: string): string =>
    value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

export const cleanOptionalText = (
    value: string | null | undefined,
    maxLength: number,
    fieldLabel: string
): string | null => {
    if (value === undefined || value === null) return null;
    const cleaned = stripControlChars(String(value)).trim();
    if (!cleaned) return null;
    if (cleaned.length > maxLength) {
        throw new AppError(
            `${fieldLabel} must be at most ${maxLength} characters.`,
            400,
            'Bad Request'
        );
    }
    return cleaned;
};

export const validateAuthorName = (value?: string | null): string => {
    const cleaned = value ? stripControlChars(String(value)).trim() : '';
    if (cleaned.length < 2 || cleaned.length > MAX_AUTHOR_NAME_LENGTH) {
        throw new AppError(
            `Display name must be between 2 and ${MAX_AUTHOR_NAME_LENGTH} characters.`,
            400,
            'Bad Request'
        );
    }
    return cleaned;
};

export const validateTestimonialContent = (value?: string | null): string => {
    const cleaned = value ? stripControlChars(String(value)).trim() : '';
    if (cleaned.length < MIN_TESTIMONIAL_CONTENT_LENGTH) {
        throw new AppError(
            `Testimonial message must be at least ${MIN_TESTIMONIAL_CONTENT_LENGTH} characters.`,
            400,
            'Bad Request'
        );
    }
    if (cleaned.length > MAX_TESTIMONIAL_CONTENT_LENGTH) {
        throw new AppError(
            `Testimonial message must be at most ${MAX_TESTIMONIAL_CONTENT_LENGTH} characters.`,
            400,
            'Bad Request'
        );
    }
    return cleaned;
};

export const validateRating = (value?: number | string | null, fallback = 5): number => {
    if (value === undefined || value === null || value === '') return fallback;
    const num = Number(value);
    if (!Number.isInteger(num) || num < 1 || num > 5) {
        throw new AppError('Rating must be a whole number between 1 and 5.', 400, 'Bad Request');
    }
    return num;
};

export const validateOptionalImageUrl = (url?: string | null): string | null => {
    if (url === undefined || url === null) return null;
    const trimmed = String(url).trim();
    if (!trimmed) return null;
    if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://')) {
        throw new AppError('Avatar image URL must start with http:// or https://.', 400, 'Bad Request');
    }
    if (trimmed.length > 1024) {
        throw new AppError('Avatar image URL is too long.', 400, 'Bad Request');
    }
    return trimmed;
};

export const validateTestimonialStatus = (status?: string | null): TestimonialStatus => {
    const normalized = String(status || '').trim().toUpperCase();
    if (!VALID_TESTIMONIAL_STATUSES.includes(normalized as TestimonialStatus)) {
        throw new AppError(
            `Status must be one of: ${VALID_TESTIMONIAL_STATUSES.join(', ')}.`,
            400,
            'Bad Request'
        );
    }
    return normalized as TestimonialStatus;
};

export const parseBoolean = (value: boolean | string | undefined | null, fallback: boolean): boolean => {
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value === 'boolean') return value;
    const normalized = String(value).trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
    return fallback;
};

export const parseOptionalPositiveInt = (value?: number | string | null): number | null => {
    if (value === undefined || value === null) return null;
    if (typeof value === 'string') {
        const trimmed = value.trim().toLowerCase();
        if (trimmed === '' || trimmed === 'null' || trimmed === 'undefined') return null;
    }
    const num = Number(value);
    if (!Number.isInteger(num) || num <= 0) {
        throw new AppError('Identifier must be a positive integer.', 400, 'Bad Request');
    }
    return num;
};

export const isTestimonialPubliclyVisible = (
    item: Pick<ParentTestimonial, 'status' | 'isActive'>
): boolean => item.status === 'APPROVED' && Boolean(item.isActive);

export const computeTestimonialSummary = (
    items: Array<Pick<ParentTestimonial, 'status' | 'isActive' | 'isFeatured' | 'rating'>>
): TestimonialSummaryStats => {
    let live = 0;
    let approved = 0;
    let pending = 0;
    let rejected = 0;
    let featured = 0;
    let liveRatingSum = 0;

    for (const item of items) {
        if (item.status === 'APPROVED') {
            approved++;
            if (item.isActive) {
                live++;
                liveRatingSum += Number(item.rating || 5);
            }
        } else if (item.status === 'PENDING') {
            pending++;
        } else if (item.status === 'REJECTED') {
            rejected++;
        }
        if (item.isFeatured && item.status === 'APPROVED' && item.isActive) {
            featured++;
        }
    }

    const averageRating = live > 0 ? Math.round((liveRatingSum / live) * 10) / 10 : 0;

    return {
        total: items.length,
        live,
        approved,
        pending,
        rejected,
        featured,
        averageRating
    };
};

export class TestimonialService {
    private tableEnsured = false;

    async ensureTableExists(): Promise<void> {
        if (this.tableEnsured || !AppDataSource.isInitialized) return;
        await AppDataSource.query(`
            CREATE TABLE IF NOT EXISTS parent_testimonials (
                id                  BIGSERIAL PRIMARY KEY,
                parent_id           BIGINT REFERENCES parents(id) ON DELETE SET NULL,
                centre_id           BIGINT REFERENCES centres(id) ON DELETE SET NULL,
                author_name         VARCHAR(120) NOT NULL,
                author_role         VARCHAR(120),
                author_avatar_url   VARCHAR(1024),
                player_category     VARCHAR(40),
                headline            VARCHAR(160),
                content             TEXT NOT NULL,
                rating              SMALLINT NOT NULL DEFAULT 5 CHECK (rating >= 1 AND rating <= 5),
                status              VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                                    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
                is_featured         BOOLEAN NOT NULL DEFAULT FALSE,
                is_active           BOOLEAN NOT NULL DEFAULT TRUE,
                display_order       INT NOT NULL DEFAULT 0,
                consent_given       BOOLEAN NOT NULL DEFAULT TRUE,
                is_verified_parent  BOOLEAN NOT NULL DEFAULT FALSE,
                moderation_note     VARCHAR(500),
                reviewed_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
                reviewed_at         TIMESTAMP WITH TIME ZONE,
                created_by_user_id  BIGINT REFERENCES users(id) ON DELETE SET NULL,
                created_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_parent_testimonials_public
                ON parent_testimonials (status, is_active, is_featured DESC, display_order ASC, created_at DESC)
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_parent_testimonials_parent
                ON parent_testimonials (parent_id, created_at DESC)
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_parent_testimonials_centre
                ON parent_testimonials (centre_id, status, is_active)
        `);
        this.tableEnsured = true;
    }

    private formatParentDefaultName(parent: Parent): string {
        const prefix = parent.title ? `${parent.title.trim()} ` : '';
        return `${prefix}${parent.firstName} ${parent.lastName}`.trim();
    }

    private mapToPublicDto(entity: ParentTestimonial): PublicTestimonialDto {
        return {
            id: Number(entity.id),
            authorName: entity.authorName,
            authorRole: entity.authorRole || null,
            authorAvatarUrl: entity.authorAvatarUrl || null,
            playerCategory: entity.playerCategory || null,
            headline: entity.headline || null,
            content: entity.content,
            rating: Number(entity.rating || 5),
            isFeatured: Boolean(entity.isFeatured),
            isVerifiedParent: Boolean(entity.isVerifiedParent),
            centreId: entity.centre ? Number(entity.centre.id) : entity.centreId ? Number(entity.centreId) : null,
            centreCode: entity.centre?.code || null,
            centreName: entity.centre?.name || null,
            displayOrder: Number(entity.displayOrder || 0),
            createdAt: entity.createdAt
        };
    }

    private mapToAdminDto(entity: ParentTestimonial): AdminTestimonialDto {
        return {
            ...this.mapToPublicDto(entity),
            parentId: entity.parent ? Number(entity.parent.id) : entity.parentId ? Number(entity.parentId) : null,
            parentFullName: entity.parent
                ? `${entity.parent.firstName} ${entity.parent.lastName}`.trim()
                : null,
            status: entity.status,
            isActive: Boolean(entity.isActive),
            consentGiven: Boolean(entity.consentGiven),
            moderationNote: entity.moderationNote || null,
            reviewedByUserId: entity.reviewedByUserId ? Number(entity.reviewedByUserId) : null,
            reviewedAt: entity.reviewedAt || null,
            updatedAt: entity.updatedAt,
            isPubliclyVisible: isTestimonialPubliclyVisible(entity)
        };
    }

    private async resolveCentre(centreId: number | null): Promise<Centre | null> {
        if (!centreId) return null;
        const centre = await AppDataSource.getRepository(Centre).findOne({ where: { id: centreId } });
        if (!centre) {
            throw new AppError(`Academy centre not found with ID: ${centreId}`, 404, 'Not Found');
        }
        return centre;
    }

    private async uploadAvatarFile(file: UploadedAvatarFile): Promise<string> {
        if (!file.mimetype || !file.mimetype.startsWith('image/')) {
            throw new AppError(`File "${file.originalname}" is not a supported image.`, 400, 'Bad Request');
        }
        try {
            return await storageService.uploadFile(
                file.buffer,
                file.originalname,
                file.mimetype,
                'testimonials'
            );
        } catch (err: any) {
            throw new AppError(
                `Avatar upload to cloud storage failed (${err?.message || 'check AWS S3 configuration'}). You can also provide an image URL.`,
                502,
                'Upload Failed'
            );
        }
    }

    // ─── PUBLIC ENDPOINT LOGIC ────────────────────────────────────────────────

    async getPublicTestimonials(filter: {
        centreId?: number;
        featuredOnly?: boolean;
        page?: number;
        size?: number;
    } = {}) {
        await this.ensureTableExists();
        const repo = AppDataSource.getRepository(ParentTestimonial);

        // Fetch all live testimonials for accurate aggregate rating & centre counts
        const allLive = await repo.find({
            where: { status: 'APPROVED', isActive: true },
            relations: ['centre'],
            order: { isFeatured: 'DESC', displayOrder: 'ASC', createdAt: 'DESC' }
        });

        const totalApproved = allLive.length;
        const averageRating =
            totalApproved > 0
                ? Math.round(
                      (allLive.reduce((sum, t) => sum + Number(t.rating || 5), 0) / totalApproved) * 10
                  ) / 10
                : 0;

        // Build distinct centres represented in live testimonials
        const centreMap = new Map<number, { id: number; code: string; name: string; count: number }>();
        for (const item of allLive) {
            if (item.centre) {
                const cid = Number(item.centre.id);
                const existing = centreMap.get(cid);
                if (existing) {
                    existing.count++;
                } else {
                    centreMap.set(cid, {
                        id: cid,
                        code: item.centre.code,
                        name: item.centre.name,
                        count: 1
                    });
                }
            }
        }

        let filtered = allLive;
        if (filter.centreId !== undefined && !Number.isNaN(filter.centreId)) {
            filtered = filtered.filter((t) => Number(t.centre?.id ?? t.centreId) === Number(filter.centreId));
        }
        if (filter.featuredOnly) {
            filtered = filtered.filter((t) => Boolean(t.isFeatured));
        }

        const page = Math.max(0, Number.isFinite(filter.page) ? Number(filter.page) : 0);
        const size = Math.min(50, Math.max(1, Number.isFinite(filter.size) ? Number(filter.size) : 12));
        const totalElements = filtered.length;
        const totalPages = totalElements > 0 ? Math.ceil(totalElements / size) : 0;
        const paged = filtered.slice(page * size, page * size + size);

        return {
            items: paged.map((t) => this.mapToPublicDto(t)),
            summary: {
                totalApproved,
                averageRating,
                centres: Array.from(centreMap.values())
            },
            page,
            size,
            totalElements,
            totalPages
        };
    }

    // ─── PARENT PORTAL ENDPOINT LOGIC ─────────────────────────────────────────

    async getParentTestimonials(parentUserId: number) {
        await this.ensureTableExists();
        const parent = await AppDataSource.getRepository(Parent).findOne({
            where: { id: parentUserId }
        });
        if (!parent) {
            throw new AppError('Parent profile not found.', 404, 'Not Found');
        }

        const children = await AppDataSource.getRepository(Player).find({
            where: { parent: { id: parentUserId } },
            relations: ['centre', 'playerProfile', 'playerProfile.category']
        });

        const testimonials = await AppDataSource.getRepository(ParentTestimonial).find({
            where: { parent: { id: parentUserId } },
            relations: ['centre', 'parent'],
            order: { createdAt: 'DESC' }
        });

        const uniqueCentres = new Map<number, { id: number; code: string; name: string }>();
        const uniqueCategories = new Set<string>();
        for (const child of children) {
            if (child.centre) {
                uniqueCentres.set(Number(child.centre.id), {
                    id: Number(child.centre.id),
                    code: child.centre.code,
                    name: child.centre.name
                });
            }
            const cat = child.playerProfile?.category?.name;
            if (cat) uniqueCategories.add(cat);
        }

        const primaryCategory = Array.from(uniqueCategories)[0] || null;
        const relationPrefix = parent.relationship?.trim() || 'Parent';
        const defaultAuthorRole = primaryCategory
            ? `${relationPrefix} of ${primaryCategory} Player`
            : `${relationPrefix} of Academy Player`;

        return {
            items: testimonials.map((t) => this.mapToAdminDto(t)),
            defaults: {
                authorName: this.formatParentDefaultName(parent),
                authorRole: defaultAuthorRole,
                centreId: Array.from(uniqueCentres.values())[0]?.id ?? null,
                playerCategory: primaryCategory,
                centres: Array.from(uniqueCentres.values()),
                categories: Array.from(uniqueCategories)
            },
            limits: {
                maxPerParent: MAX_TESTIMONIALS_PER_PARENT,
                used: testimonials.length,
                remaining: Math.max(0, MAX_TESTIMONIALS_PER_PARENT - testimonials.length)
            }
        };
    }

    async submitParentTestimonial(parentUserId: number, input: ParentTestimonialInput) {
        await this.ensureTableExists();
        const parent = await AppDataSource.getRepository(Parent).findOne({
            where: { id: parentUserId }
        });
        if (!parent) {
            throw new AppError('Parent profile not found.', 404, 'Not Found');
        }

        const consentGiven = parseBoolean(input.consentGiven, false);
        if (!consentGiven) {
            throw new AppError(
                'Please confirm your consent to display your testimonial on the academy website.',
                400,
                'Bad Request'
            );
        }

        const repo = AppDataSource.getRepository(ParentTestimonial);
        const existingCount = await repo.count({ where: { parent: { id: parentUserId } } });
        if (existingCount >= MAX_TESTIMONIALS_PER_PARENT) {
            throw new AppError(
                `You have reached the maximum of ${MAX_TESTIMONIALS_PER_PARENT} testimonials. You may edit or remove an existing testimonial.`,
                400,
                'Bad Request'
            );
        }

        const authorName = validateAuthorName(input.authorName || this.formatParentDefaultName(parent));
        const content = validateTestimonialContent(input.content);
        const rating = validateRating(input.rating, 5);
        const headline = cleanOptionalText(input.headline, MAX_HEADLINE_LENGTH, 'Headline');
        const authorRole = cleanOptionalText(input.authorRole, MAX_AUTHOR_ROLE_LENGTH, 'Role / Relation');
        const playerCategory = cleanOptionalText(
            input.playerCategory,
            MAX_PLAYER_CATEGORY_LENGTH,
            'Player category'
        );

        let centreId = parseOptionalPositiveInt(input.centreId);
        let centre = await this.resolveCentre(centreId);

        // If parent didn't specify a centre, gracefully infer from their linked child
        if (!centre) {
            const firstChild = await AppDataSource.getRepository(Player).findOne({
                where: { parent: { id: parentUserId } },
                relations: ['centre']
            });
            if (firstChild?.centre) {
                centre = firstChild.centre;
                centreId = Number(firstChild.centre.id);
            }
        }

        const maxRow = await repo
            .createQueryBuilder('t')
            .select('MAX(t.displayOrder)', 'maxOrder')
            .getRawOne();
        const nextOrder =
            maxRow?.maxOrder !== null && maxRow?.maxOrder !== undefined ? Number(maxRow.maxOrder) + 1 : 0;

        const entity = repo.create({
            parent,
            centre,
            authorName,
            authorRole,
            playerCategory,
            headline,
            content,
            rating,
            status: 'PENDING',
            isFeatured: false,
            isActive: true,
            displayOrder: nextOrder,
            consentGiven: true,
            isVerifiedParent: true,
            createdByUserId: parentUserId
        });

        const saved = await repo.save(entity);
        saved.centre = centre;
        saved.parent = parent;
        return this.mapToAdminDto(saved);
    }

    async updateParentTestimonial(parentUserId: number, id: number, input: ParentTestimonialInput) {
        await this.ensureTableExists();
        const repo = AppDataSource.getRepository(ParentTestimonial);
        const existing = await repo.findOne({
            where: { id },
            relations: ['centre', 'parent']
        });

        if (!existing) {
            throw new AppError(`Testimonial not found with ID: ${id}`, 404, 'Not Found');
        }
        const ownerParentId = existing.parent ? Number(existing.parent.id) : Number(existing.parentId);
        if (ownerParentId !== Number(parentUserId)) {
            throw new AppError('You can only edit your own testimonials.', 403, 'Forbidden');
        }

        if (input.consentGiven !== undefined) {
            const consent = parseBoolean(input.consentGiven, true);
            if (!consent) {
                throw new AppError(
                    'Consent is required to keep a testimonial submitted for the academy website.',
                    400,
                    'Bad Request'
                );
            }
            existing.consentGiven = true;
        }

        if (input.authorName !== undefined) {
            existing.authorName = validateAuthorName(input.authorName);
        }
        if (input.content !== undefined) {
            existing.content = validateTestimonialContent(input.content);
        }
        if (input.rating !== undefined) {
            existing.rating = validateRating(input.rating, existing.rating);
        }
        if (input.headline !== undefined) {
            existing.headline = cleanOptionalText(input.headline, MAX_HEADLINE_LENGTH, 'Headline');
        }
        if (input.authorRole !== undefined) {
            existing.authorRole = cleanOptionalText(input.authorRole, MAX_AUTHOR_ROLE_LENGTH, 'Role / Relation');
        }
        if (input.playerCategory !== undefined) {
            existing.playerCategory = cleanOptionalText(
                input.playerCategory,
                MAX_PLAYER_CATEGORY_LENGTH,
                'Player category'
            );
        }
        if (input.centreId !== undefined) {
            const nextCentreId = parseOptionalPositiveInt(input.centreId);
            const centre = await this.resolveCentre(nextCentreId);
            existing.centre = centre;
        }

        // Security & moderation best practice: any parent edit re-enters moderation queue
        existing.status = 'PENDING';
        existing.moderationNote = null;
        existing.reviewedByUserId = null;
        existing.reviewedAt = null;

        const saved = await repo.save(existing);
        return this.mapToAdminDto(saved);
    }

    async deleteParentTestimonial(parentUserId: number, id: number) {
        await this.ensureTableExists();
        const repo = AppDataSource.getRepository(ParentTestimonial);
        const existing = await repo.findOne({ where: { id }, relations: ['parent'] });
        if (!existing) {
            throw new AppError(`Testimonial not found with ID: ${id}`, 404, 'Not Found');
        }
        const ownerParentId = existing.parent ? Number(existing.parent.id) : Number(existing.parentId);
        if (ownerParentId !== Number(parentUserId)) {
            throw new AppError('You can only delete your own testimonials.', 403, 'Forbidden');
        }
        await repo.remove(existing);
        return { id: Number(id) };
    }

    // ─── ADMIN / DIRECTOR ENDPOINT LOGIC ──────────────────────────────────────

    async getAdminTestimonials(filter: {
        status?: string;
        centreId?: number;
        featured?: boolean;
        search?: string;
    } = {}) {
        await this.ensureTableExists();
        const repo = AppDataSource.getRepository(ParentTestimonial);

        const allItems = await repo.find({
            relations: ['centre', 'parent'],
            order: { displayOrder: 'ASC', createdAt: 'DESC' }
        });

        const summary = computeTestimonialSummary(allItems);

        let filtered = allItems;
        if (filter.status && filter.status.trim() !== '' && filter.status.toUpperCase() !== 'ALL') {
            const targetStatus = validateTestimonialStatus(filter.status);
            filtered = filtered.filter((t) => t.status === targetStatus);
        }
        if (filter.centreId !== undefined && !Number.isNaN(filter.centreId)) {
            filtered = filtered.filter((t) => Number(t.centre?.id ?? t.centreId) === Number(filter.centreId));
        }
        if (filter.featured === true) {
            filtered = filtered.filter((t) => Boolean(t.isFeatured));
        }
        if (filter.search && filter.search.trim() !== '') {
            const q = filter.search.trim().toLowerCase();
            filtered = filtered.filter(
                (t) =>
                    t.authorName.toLowerCase().includes(q) ||
                    (t.authorRole && t.authorRole.toLowerCase().includes(q)) ||
                    (t.headline && t.headline.toLowerCase().includes(q)) ||
                    t.content.toLowerCase().includes(q) ||
                    (t.centre?.name && t.centre.name.toLowerCase().includes(q))
            );
        }

        return {
            items: filtered.map((t) => this.mapToAdminDto(t)),
            summary
        };
    }

    async adminCreateTestimonial(
        input: AdminTestimonialInput,
        adminUserId?: number,
        avatarFile?: UploadedAvatarFile
    ) {
        await this.ensureTableExists();
        const authorName = validateAuthorName(input.authorName);
        const content = validateTestimonialContent(input.content);
        const rating = validateRating(input.rating, 5);
        const headline = cleanOptionalText(input.headline, MAX_HEADLINE_LENGTH, 'Headline');
        const authorRole = cleanOptionalText(input.authorRole, MAX_AUTHOR_ROLE_LENGTH, 'Role / Relation');
        const playerCategory = cleanOptionalText(
            input.playerCategory,
            MAX_PLAYER_CATEGORY_LENGTH,
            'Player category'
        );
        const moderationNote = cleanOptionalText(
            input.moderationNote,
            MAX_MODERATION_NOTE_LENGTH,
            'Moderation note'
        );
        const status = input.status ? validateTestimonialStatus(input.status) : 'APPROVED';

        let authorAvatarUrl: string | null = null;
        if (avatarFile) {
            authorAvatarUrl = await this.uploadAvatarFile(avatarFile);
        } else if (input.authorAvatarUrl) {
            authorAvatarUrl = validateOptionalImageUrl(input.authorAvatarUrl);
        }

        const centreId = parseOptionalPositiveInt(input.centreId);
        const centre = await this.resolveCentre(centreId);

        const parentId = parseOptionalPositiveInt(input.parentId);
        let parent: Parent | null = null;
        if (parentId) {
            parent = await AppDataSource.getRepository(Parent).findOne({ where: { id: parentId } });
            if (!parent) {
                throw new AppError(`Parent not found with ID: ${parentId}`, 404, 'Not Found');
            }
        }

        const repo = AppDataSource.getRepository(ParentTestimonial);
        const showFirst = parseBoolean(input.showFirst, false);

        let displayOrder: number;
        if (input.displayOrder !== undefined && input.displayOrder !== '' && !Number.isNaN(Number(input.displayOrder))) {
            displayOrder = Math.floor(Number(input.displayOrder));
        } else if (showFirst) {
            const minRow = await repo
                .createQueryBuilder('t')
                .select('MIN(t.displayOrder)', 'minOrder')
                .getRawOne();
            displayOrder =
                minRow?.minOrder !== null && minRow?.minOrder !== undefined ? Number(minRow.minOrder) - 1 : 0;
        } else {
            const maxRow = await repo
                .createQueryBuilder('t')
                .select('MAX(t.displayOrder)', 'maxOrder')
                .getRawOne();
            displayOrder =
                maxRow?.maxOrder !== null && maxRow?.maxOrder !== undefined ? Number(maxRow.maxOrder) + 1 : 0;
        }

        const now = new Date();
        const isReviewed = status === 'APPROVED' || status === 'REJECTED';

        const entity = repo.create({
            parent,
            centre,
            authorName,
            authorRole,
            authorAvatarUrl,
            playerCategory,
            headline,
            content,
            rating,
            status,
            isFeatured: parseBoolean(input.isFeatured, false),
            isActive: parseBoolean(input.isActive, true),
            displayOrder,
            consentGiven: parseBoolean(input.consentGiven, true),
            isVerifiedParent: parent ? true : parseBoolean(input.isVerifiedParent, false),
            moderationNote,
            reviewedByUserId: isReviewed ? adminUserId ?? null : null,
            reviewedAt: isReviewed ? now : null,
            createdByUserId: adminUserId ?? null
        });

        const saved = await repo.save(entity);
        saved.centre = centre;
        saved.parent = parent;
        return this.mapToAdminDto(saved);
    }

    async adminUpdateTestimonial(
        id: number,
        input: AdminTestimonialInput,
        adminUserId?: number,
        avatarFile?: UploadedAvatarFile
    ) {
        await this.ensureTableExists();
        const repo = AppDataSource.getRepository(ParentTestimonial);
        const existing = await repo.findOne({
            where: { id },
            relations: ['centre', 'parent']
        });
        if (!existing) {
            throw new AppError(`Testimonial not found with ID: ${id}`, 404, 'Not Found');
        }

        if (avatarFile) {
            existing.authorAvatarUrl = await this.uploadAvatarFile(avatarFile);
        } else if (parseBoolean(input.removeAvatar, false)) {
            existing.authorAvatarUrl = null;
        } else if (input.authorAvatarUrl !== undefined) {
            existing.authorAvatarUrl = validateOptionalImageUrl(input.authorAvatarUrl);
        }

        if (input.authorName !== undefined) {
            existing.authorName = validateAuthorName(input.authorName);
        }
        if (input.content !== undefined) {
            existing.content = validateTestimonialContent(input.content);
        }
        if (input.rating !== undefined) {
            existing.rating = validateRating(input.rating, existing.rating);
        }
        if (input.headline !== undefined) {
            existing.headline = cleanOptionalText(input.headline, MAX_HEADLINE_LENGTH, 'Headline');
        }
        if (input.authorRole !== undefined) {
            existing.authorRole = cleanOptionalText(input.authorRole, MAX_AUTHOR_ROLE_LENGTH, 'Role / Relation');
        }
        if (input.playerCategory !== undefined) {
            existing.playerCategory = cleanOptionalText(
                input.playerCategory,
                MAX_PLAYER_CATEGORY_LENGTH,
                'Player category'
            );
        }
        if (input.centreId !== undefined) {
            const nextCentreId = parseOptionalPositiveInt(input.centreId);
            const centre = await this.resolveCentre(nextCentreId);
            existing.centre = centre;
        }
        if (input.status !== undefined) {
            const nextStatus = validateTestimonialStatus(input.status);
            if (nextStatus !== existing.status) {
                existing.status = nextStatus;
                if (nextStatus === 'APPROVED' || nextStatus === 'REJECTED') {
                    existing.reviewedByUserId = adminUserId ?? null;
                    existing.reviewedAt = new Date();
                } else {
                    existing.reviewedByUserId = null;
                    existing.reviewedAt = null;
                }
            }
        }
        if (input.moderationNote !== undefined) {
            existing.moderationNote = cleanOptionalText(
                input.moderationNote,
                MAX_MODERATION_NOTE_LENGTH,
                'Moderation note'
            );
        }
        if (input.isFeatured !== undefined) {
            existing.isFeatured = parseBoolean(input.isFeatured, existing.isFeatured);
        }
        if (input.isActive !== undefined) {
            existing.isActive = parseBoolean(input.isActive, existing.isActive);
        }
        if (input.isVerifiedParent !== undefined) {
            existing.isVerifiedParent = parseBoolean(input.isVerifiedParent, existing.isVerifiedParent);
        }
        if (input.displayOrder !== undefined && input.displayOrder !== '' && !Number.isNaN(Number(input.displayOrder))) {
            existing.displayOrder = Math.floor(Number(input.displayOrder));
        }

        const saved = await repo.save(existing);
        return this.mapToAdminDto(saved);
    }

    async moderateTestimonial(
        id: number,
        input: TestimonialModerationInput,
        adminUserId?: number
    ) {
        await this.ensureTableExists();
        const repo = AppDataSource.getRepository(ParentTestimonial);
        const existing = await repo.findOne({
            where: { id },
            relations: ['centre', 'parent']
        });
        if (!existing) {
            throw new AppError(`Testimonial not found with ID: ${id}`, 404, 'Not Found');
        }

        const nextStatus = validateTestimonialStatus(input.status);
        existing.status = nextStatus;

        if (input.moderationNote !== undefined) {
            existing.moderationNote = cleanOptionalText(
                input.moderationNote,
                MAX_MODERATION_NOTE_LENGTH,
                'Moderation note'
            );
        } else if (nextStatus === 'APPROVED') {
            existing.moderationNote = null;
        }

        if (input.isFeatured !== undefined) {
            existing.isFeatured = parseBoolean(input.isFeatured, existing.isFeatured);
        }
        if (input.isActive !== undefined) {
            existing.isActive = parseBoolean(input.isActive, existing.isActive);
        } else if (nextStatus === 'APPROVED') {
            existing.isActive = true;
        }

        if (nextStatus === 'APPROVED' || nextStatus === 'REJECTED') {
            existing.reviewedByUserId = adminUserId ?? null;
            existing.reviewedAt = new Date();
        } else {
            existing.reviewedByUserId = null;
            existing.reviewedAt = null;
        }

        const saved = await repo.save(existing);
        return this.mapToAdminDto(saved);
    }

    async updateFlags(id: number, flags: { isActive?: boolean; isFeatured?: boolean }) {
        await this.ensureTableExists();
        const repo = AppDataSource.getRepository(ParentTestimonial);
        const existing = await repo.findOne({
            where: { id },
            relations: ['centre', 'parent']
        });
        if (!existing) {
            throw new AppError(`Testimonial not found with ID: ${id}`, 404, 'Not Found');
        }

        if (flags.isActive !== undefined) {
            existing.isActive = Boolean(flags.isActive);
        }
        if (flags.isFeatured !== undefined) {
            existing.isFeatured = Boolean(flags.isFeatured);
        }

        const saved = await repo.save(existing);
        return this.mapToAdminDto(saved);
    }

    async reorderTestimonials(orderedIds: number[]) {
        await this.ensureTableExists();
        if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
            throw new AppError('orderedIds array is required.', 400, 'Bad Request');
        }

        await AppDataSource.transaction(async (transactionManager) => {
            const repo = transactionManager.getRepository(ParentTestimonial);
            for (let idx = 0; idx < orderedIds.length; idx++) {
                const id = Number(orderedIds[idx]);
                if (!Number.isNaN(id) && id > 0) {
                    await repo.update({ id }, { displayOrder: idx });
                }
            }
        });

        return await this.getAdminTestimonials();
    }

    async deleteTestimonial(id: number) {
        await this.ensureTableExists();
        const repo = AppDataSource.getRepository(ParentTestimonial);
        const existing = await repo.findOne({ where: { id } });
        if (!existing) {
            throw new AppError(`Testimonial not found with ID: ${id}`, 404, 'Not Found');
        }
        await repo.remove(existing);
        return { id: Number(id) };
    }
}

export const testimonialService = new TestimonialService();
