import { AppDataSource } from '../config/database';
import { CarouselSlide } from '../model/CarouselSlide';
import { AppError } from '../error/AppError';
import { storageService } from './StorageService';

export type CarouselScheduleStatus = 'LIVE' | 'SCHEDULED' | 'EXPIRED' | 'HIDDEN';

export interface CarouselSlideInput {
    imageUrl?: string;
    title?: string | null;
    subtitle?: string | null;
    tag?: string | null;
    linkUrl?: string | null;
    linkLabel?: string | null;
    displayOrder?: number;
    isActive?: boolean | string;
    startAt?: string | Date | null;
    endAt?: string | Date | null;
    showFirst?: boolean | string;
}

export interface UploadedImageFile {
    buffer: Buffer;
    originalname: string;
    mimetype: string;
    size: number;
}

export const isValidImageUrl = (url?: string | null): boolean => {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    return trimmed.startsWith('https://') || trimmed.startsWith('http://');
};

export const parseOptionalDate = (value?: string | Date | null): Date | null => {
    if (value === undefined || value === null || value === '') return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
        throw new AppError(`Invalid date value: "${value}"`, 400, 'Bad Request');
    }
    return date;
};

export const getSlideScheduleStatus = (
    slide: Pick<CarouselSlide, 'isActive' | 'startAt' | 'endAt'>,
    now: Date = new Date()
): CarouselScheduleStatus => {
    if (!slide.isActive) return 'HIDDEN';
    const nowMs = now.getTime();
    if (slide.startAt && new Date(slide.startAt).getTime() > nowMs) return 'SCHEDULED';
    if (slide.endAt && new Date(slide.endAt).getTime() <= nowMs) return 'EXPIRED';
    return 'LIVE';
};

export const isSlideCurrentlyVisible = (
    slide: Pick<CarouselSlide, 'isActive' | 'startAt' | 'endAt'>,
    now: Date = new Date()
): boolean => getSlideScheduleStatus(slide, now) === 'LIVE';

const cleanOptionalString = (value?: string | null): string | null => {
    if (value === undefined || value === null) return null;
    const trimmed = String(value).trim();
    return trimmed ? trimmed : null;
};

const parseBoolean = (value: boolean | string | undefined, fallback: boolean): boolean => {
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value === 'boolean') return value;
    return String(value).toLowerCase() === 'true';
};

export class CarouselService {
    async getPublicSlides(now: Date = new Date()) {
        const repo = AppDataSource.getRepository(CarouselSlide);
        const slides = await repo
            .createQueryBuilder('s')
            .where('s.isActive = true')
            .andWhere('(s.startAt IS NULL OR s.startAt <= :now)', { now })
            .andWhere('(s.endAt IS NULL OR s.endAt > :now)', { now })
            .orderBy('s.displayOrder', 'ASC')
            .addOrderBy('s.createdAt', 'DESC')
            .getMany();

        return slides.map((s) => this.mapToDto(s, now));
    }

    async getAllSlides(now: Date = new Date()) {
        const repo = AppDataSource.getRepository(CarouselSlide);
        const slides = await repo.find({
            order: { displayOrder: 'ASC', createdAt: 'DESC' }
        });

        return slides.map((s) => this.mapToDto(s, now));
    }

    async createSlide(input: CarouselSlideInput, userId?: number) {
        const imageUrl = input.imageUrl ? input.imageUrl.trim() : '';
        if (!isValidImageUrl(imageUrl)) {
            throw new AppError('A valid http(s) image URL is required.', 400, 'Bad Request');
        }

        const startAt = parseOptionalDate(input.startAt);
        const endAt = parseOptionalDate(input.endAt);
        if (startAt && endAt && endAt.getTime() <= startAt.getTime()) {
            throw new AppError('Expiry date must be after the start date.', 400, 'Bad Request');
        }

        const repo = AppDataSource.getRepository(CarouselSlide);
        const showFirst = parseBoolean(input.showFirst, false);

        let displayOrder = input.displayOrder;
        if (displayOrder === undefined || Number.isNaN(Number(displayOrder))) {
            if (showFirst) {
                const minRow = await repo
                    .createQueryBuilder('s')
                    .select('MIN(s.displayOrder)', 'minOrder')
                    .getRawOne();
                displayOrder = minRow?.minOrder !== null && minRow?.minOrder !== undefined
                    ? Number(minRow.minOrder) - 1
                    : 0;
            } else {
                const maxRow = await repo
                    .createQueryBuilder('s')
                    .select('MAX(s.displayOrder)', 'maxOrder')
                    .getRawOne();
                displayOrder = maxRow?.maxOrder !== null && maxRow?.maxOrder !== undefined
                    ? Number(maxRow.maxOrder) + 1
                    : 0;
            }
        }

        const slide = repo.create({
            imageUrl,
            title: cleanOptionalString(input.title),
            subtitle: cleanOptionalString(input.subtitle),
            tag: cleanOptionalString(input.tag),
            linkUrl: cleanOptionalString(input.linkUrl),
            linkLabel: cleanOptionalString(input.linkLabel),
            displayOrder: Math.floor(Number(displayOrder)),
            isActive: parseBoolean(input.isActive, true),
            startAt,
            endAt,
            createdByUserId: userId ?? null
        });

        const saved = await repo.save(slide);
        return this.mapToDto(saved);
    }

    async uploadAndCreateSlides(
        files: UploadedImageFile[],
        metadata: Omit<CarouselSlideInput, 'imageUrl'>,
        userId?: number
    ) {
        if (!files || files.length === 0) {
            throw new AppError('Please select at least one image file to upload.', 400, 'Bad Request');
        }

        for (const file of files) {
            if (!file.mimetype || !file.mimetype.startsWith('image/')) {
                throw new AppError(`File "${file.originalname}" is not a supported image.`, 400, 'Bad Request');
            }
        }

        const startAt = parseOptionalDate(metadata.startAt);
        const endAt = parseOptionalDate(metadata.endAt);
        if (startAt && endAt && endAt.getTime() <= startAt.getTime()) {
            throw new AppError('Expiry date must be after the start date.', 400, 'Bad Request');
        }

        const showFirst = parseBoolean(metadata.showFirst, false);
        const repo = AppDataSource.getRepository(CarouselSlide);

        let startingOrder = 0;
        if (showFirst) {
            const minRow = await repo
                .createQueryBuilder('s')
                .select('MIN(s.displayOrder)', 'minOrder')
                .getRawOne();
            const currentMin = minRow?.minOrder !== null && minRow?.minOrder !== undefined ? Number(minRow.minOrder) : 0;
            startingOrder = currentMin - files.length;
        } else {
            const maxRow = await repo
                .createQueryBuilder('s')
                .select('MAX(s.displayOrder)', 'maxOrder')
                .getRawOne();
            startingOrder = maxRow?.maxOrder !== null && maxRow?.maxOrder !== undefined ? Number(maxRow.maxOrder) + 1 : 0;
        }

        const createdSlides: CarouselSlide[] = [];
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            let uploadedUrl: string;
            try {
                uploadedUrl = await storageService.uploadFile(file.buffer, file.originalname, file.mimetype, 'carousel');
            } catch (err: any) {
                throw new AppError(
                    `Image upload to cloud storage failed (${err?.message || 'check AWS S3 configuration'}). You can also add a slide using an image URL.`,
                    502,
                    'Upload Failed'
                );
            }

            const slide = repo.create({
                imageUrl: uploadedUrl,
                title: cleanOptionalString(metadata.title),
                subtitle: cleanOptionalString(metadata.subtitle),
                tag: cleanOptionalString(metadata.tag),
                linkUrl: cleanOptionalString(metadata.linkUrl),
                linkLabel: cleanOptionalString(metadata.linkLabel),
                displayOrder: startingOrder + i,
                isActive: parseBoolean(metadata.isActive, true),
                startAt,
                endAt,
                createdByUserId: userId ?? null
            });

            createdSlides.push(await repo.save(slide));
        }

        return createdSlides.map((s) => this.mapToDto(s));
    }

    async updateSlide(id: number, input: CarouselSlideInput, replacementFile?: UploadedImageFile) {
        const repo = AppDataSource.getRepository(CarouselSlide);
        const slide = await repo.findOne({ where: { id } });
        if (!slide) {
            throw new AppError(`Carousel slide not found with ID: ${id}`, 404, 'Not Found');
        }

        if (replacementFile) {
            if (!replacementFile.mimetype || !replacementFile.mimetype.startsWith('image/')) {
                throw new AppError(`File "${replacementFile.originalname}" is not a supported image.`, 400, 'Bad Request');
            }
            try {
                slide.imageUrl = await storageService.uploadFile(
                    replacementFile.buffer,
                    replacementFile.originalname,
                    replacementFile.mimetype,
                    'carousel'
                );
            } catch (err: any) {
                throw new AppError(
                    `Image upload to cloud storage failed (${err?.message || 'check AWS S3 configuration'}).`,
                    502,
                    'Upload Failed'
                );
            }
        } else if (input.imageUrl !== undefined) {
            if (!isValidImageUrl(input.imageUrl)) {
                throw new AppError('A valid http(s) image URL is required.', 400, 'Bad Request');
            }
            slide.imageUrl = input.imageUrl.trim();
        }

        if (input.title !== undefined) slide.title = cleanOptionalString(input.title);
        if (input.subtitle !== undefined) slide.subtitle = cleanOptionalString(input.subtitle);
        if (input.tag !== undefined) slide.tag = cleanOptionalString(input.tag);
        if (input.linkUrl !== undefined) slide.linkUrl = cleanOptionalString(input.linkUrl);
        if (input.linkLabel !== undefined) slide.linkLabel = cleanOptionalString(input.linkLabel);
        if (input.isActive !== undefined) slide.isActive = parseBoolean(input.isActive, slide.isActive);
        if (input.displayOrder !== undefined && !Number.isNaN(Number(input.displayOrder))) {
            slide.displayOrder = Math.floor(Number(input.displayOrder));
        }

        const nextStart = input.startAt !== undefined ? parseOptionalDate(input.startAt) : slide.startAt ?? null;
        const nextEnd = input.endAt !== undefined ? parseOptionalDate(input.endAt) : slide.endAt ?? null;
        if (nextStart && nextEnd && nextEnd.getTime() <= nextStart.getTime()) {
            throw new AppError('Expiry date must be after the start date.', 400, 'Bad Request');
        }
        slide.startAt = nextStart;
        slide.endAt = nextEnd;

        const saved = await repo.save(slide);
        return this.mapToDto(saved);
    }

    async toggleSlideActive(id: number, isActive: boolean) {
        const repo = AppDataSource.getRepository(CarouselSlide);
        const slide = await repo.findOne({ where: { id } });
        if (!slide) {
            throw new AppError(`Carousel slide not found with ID: ${id}`, 404, 'Not Found');
        }
        slide.isActive = Boolean(isActive);
        const saved = await repo.save(slide);
        return this.mapToDto(saved);
    }

    async reorderSlides(orderedIds: number[]) {
        if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
            throw new AppError('orderedIds array is required.', 400, 'Bad Request');
        }

        await AppDataSource.transaction(async (transactionManager) => {
            const repo = transactionManager.getRepository(CarouselSlide);
            for (let idx = 0; idx < orderedIds.length; idx++) {
                const id = Number(orderedIds[idx]);
                if (!Number.isNaN(id)) {
                    await repo.update({ id }, { displayOrder: idx });
                }
            }
        });

        return await this.getAllSlides();
    }

    async deleteSlide(id: number) {
        const repo = AppDataSource.getRepository(CarouselSlide);
        const slide = await repo.findOne({ where: { id } });
        if (!slide) {
            throw new AppError(`Carousel slide not found with ID: ${id}`, 404, 'Not Found');
        }
        await repo.remove(slide);
        return { id: Number(id) };
    }

    private mapToDto(slide: CarouselSlide, now: Date = new Date()) {
        return {
            id: Number(slide.id),
            imageUrl: slide.imageUrl,
            title: slide.title || null,
            subtitle: slide.subtitle || null,
            tag: slide.tag || null,
            linkUrl: slide.linkUrl || null,
            linkLabel: slide.linkLabel || null,
            displayOrder: Number(slide.displayOrder || 0),
            isActive: Boolean(slide.isActive),
            startAt: slide.startAt || null,
            endAt: slide.endAt || null,
            scheduleStatus: getSlideScheduleStatus(slide, now),
            createdAt: slide.createdAt,
            updatedAt: slide.updatedAt
        };
    }
}

export const carouselService = new CarouselService();
