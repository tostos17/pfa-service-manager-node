import { AppDataSource } from '../config/database';
import { Centre } from '../model/Centre';
import { AppError } from '../error/AppError';
import { appCache, CACHE_KEYS } from '../config/cache';

export class CentreService {
    async getAllCentres(includeInactive: boolean = false) {
        const repo = AppDataSource.getRepository(Centre);
        const where = includeInactive ? {} : { isActive: true };
        const centres = await repo.find({
            where,
            order: { id: 'ASC' }
        });
        return centres.map((c) => this.mapToDto(c));
    }

    async getCentreById(id: number) {
        const repo = AppDataSource.getRepository(Centre);
        const centre = await repo.findOne({ where: { id } });
        if (!centre) {
            throw new AppError(`Centre not found with ID: ${id}`, 404, 'Not Found');
        }
        return this.mapToDto(centre);
    }

    async getDefaultCentre(): Promise<Centre> {
        const repo = AppDataSource.getRepository(Centre);
        const owutu = await repo.findOne({ where: { code: 'OWU' } });
        if (owutu) return owutu;

        const first = await repo.findOne({ where: { isActive: true }, order: { id: 'ASC' } });
        if (!first) {
            throw new AppError('No academy centres are configured in the system.', 500, 'Internal Server Error');
        }
        return first;
    }

    async resolveCentreOrDefault(centreId?: number | string | null): Promise<Centre> {
        if (centreId === undefined || centreId === null || String(centreId).trim() === '') {
            return this.getDefaultCentre();
        }
        const parsedId = Number(centreId);
        if (isNaN(parsedId)) {
            throw new AppError(`Invalid centre ID: ${centreId}`, 400, 'Bad Request');
        }
        const repo = AppDataSource.getRepository(Centre);
        const centre = await repo.findOne({ where: { id: parsedId } });
        if (!centre) {
            throw new AppError(`Centre not found with ID: ${parsedId}`, 404, 'Not Found');
        }
        return centre;
    }

    async createCentre(payload: {
        code: string;
        name: string;
        address?: string;
        phone?: string;
        defaultTuitionFee: number;
    }) {
        const repo = AppDataSource.getRepository(Centre);

        const normalizedCode = payload.code?.trim().toUpperCase();
        const normalizedName = payload.name?.trim();
        const fee = Number(payload.defaultTuitionFee);

        if (!normalizedCode || !normalizedName) {
            throw new AppError('Centre code and name are required.', 400, 'Bad Request');
        }
        if (isNaN(fee) || fee < 0) {
            throw new AppError('Default tuition fee must be a valid non-negative number.', 400, 'Bad Request');
        }

        const existingCode = await repo.findOne({ where: { code: normalizedCode } });
        if (existingCode) {
            throw new AppError(`Centre code '${normalizedCode}' already exists.`, 409, 'Conflict');
        }
        const existingName = await repo.findOne({ where: { name: normalizedName } });
        if (existingName) {
            throw new AppError(`Centre name '${normalizedName}' already exists.`, 409, 'Conflict');
        }

        const centre = repo.create({
            code: normalizedCode,
            name: normalizedName,
            address: payload.address?.trim() || undefined,
            phone: payload.phone?.trim() || undefined,
            defaultTuitionFee: fee,
            isActive: true
        });

        const saved = await repo.save(centre);
        appCache.del(CACHE_KEYS.LEDGER_SUMMARY);
        return this.mapToDto(saved);
    }

    async updateCentre(
        id: number,
        payload: {
            code?: string;
            name?: string;
            address?: string;
            phone?: string;
            defaultTuitionFee?: number;
            isActive?: boolean;
        }
    ) {
        const repo = AppDataSource.getRepository(Centre);
        const centre = await repo.findOne({ where: { id } });
        if (!centre) {
            throw new AppError(`Centre not found with ID: ${id}`, 404, 'Not Found');
        }

        if (payload.code !== undefined) {
            const normalizedCode = payload.code.trim().toUpperCase();
            if (normalizedCode !== centre.code) {
                const duplicate = await repo.findOne({ where: { code: normalizedCode } });
                if (duplicate && Number(duplicate.id) !== id) {
                    throw new AppError(`Centre code '${normalizedCode}' is already in use.`, 409, 'Conflict');
                }
                centre.code = normalizedCode;
            }
        }

        if (payload.name !== undefined) {
            const normalizedName = payload.name.trim();
            if (normalizedName !== centre.name) {
                const duplicate = await repo.findOne({ where: { name: normalizedName } });
                if (duplicate && Number(duplicate.id) !== id) {
                    throw new AppError(`Centre name '${normalizedName}' is already in use.`, 409, 'Conflict');
                }
                centre.name = normalizedName;
            }
        }

        if (payload.address !== undefined) centre.address = payload.address?.trim() || undefined;
        if (payload.phone !== undefined) centre.phone = payload.phone?.trim() || undefined;
        if (payload.defaultTuitionFee !== undefined) {
            const fee = Number(payload.defaultTuitionFee);
            if (isNaN(fee) || fee < 0) {
                throw new AppError('Default tuition fee must be a valid non-negative number.', 400, 'Bad Request');
            }
            centre.defaultTuitionFee = fee;
        }
        if (payload.isActive !== undefined) centre.isActive = Boolean(payload.isActive);

        const saved = await repo.save(centre);
        appCache.del(CACHE_KEYS.LEDGER_SUMMARY);
        return this.mapToDto(saved);
    }

    mapToDto(centre: Centre) {
        return {
            id: Number(centre.id),
            code: centre.code,
            name: centre.name,
            address: centre.address || null,
            phone: centre.phone || null,
            defaultTuitionFee: parseFloat(centre.defaultTuitionFee.toString()),
            isActive: centre.isActive,
            createdAt: centre.createdAt
        };
    }
}

export const centreService = new CentreService();
