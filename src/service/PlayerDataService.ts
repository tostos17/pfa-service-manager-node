import { AppDataSource } from '../config/database';
import { Player } from '../model/Player';
import { User } from '../model/User';
import { Account } from '../model/Account';
import { Term } from '../model/Term';
import { Invoice } from '../model/Invoice';
import { AppError } from '../error/AppError';
import { storageService } from './StorageService';
import { centreService } from './CentreService';
import { financialAuditService } from './FinancialAuditService';
import { computeInvoiceFinancialState } from './InvoiceAdjustmentUtils';
import { appCache, CACHE_KEYS } from '../config/cache';

export interface UpdatePlayerDiscountInput {
    discounted: boolean | string;
    percentDiscount?: number | string;
    applyToActiveTermInvoice?: boolean;
}

export const normalizeDiscountInput = (
    discountedInput: boolean | string,
    percentInput?: number | string
): { discounted: boolean; percentDiscount: number } => {
    const isDiscounted = discountedInput === true || String(discountedInput).toLowerCase() === 'true';
    if (!isDiscounted) {
        return { discounted: false, percentDiscount: 0 };
    }

    const parsed = Number(percentInput ?? 0);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        throw new AppError('Discount percentage must be a valid number between 0 and 100.', 400, 'Bad Request');
    }

    const rounded = Math.round(parsed * 100) / 100;
    if (rounded === 0) {
        return { discounted: false, percentDiscount: 0 };
    }

    return { discounted: true, percentDiscount: rounded };
};

export const computeUpdatedTuitionInvoice = (
    invoice: {
        grossAmount?: number | string | null;
        adjustmentAmount?: number | string | null;
        totalAmount: number | string;
        amountDue: number | string;
    },
    account: Pick<Account, 'discounted' | 'percentDiscount'>,
    fallbackGrossFee?: number
) => {
    const oldTotal = parseFloat(String(invoice.totalAmount));
    const oldDue = parseFloat(String(invoice.amountDue));
    const gross =
        invoice.grossAmount !== null && invoice.grossAmount !== undefined
            ? parseFloat(String(invoice.grossAmount))
            : fallbackGrossFee !== undefined && !isNaN(fallbackGrossFee) && fallbackGrossFee > 0
              ? fallbackGrossFee
              : oldTotal;

    const alreadyPaid = Math.max(0, Math.round((oldTotal - oldDue) * 100) / 100);
    const discountPercent = account.discounted && Number(account.percentDiscount) > 0 ? Number(account.percentDiscount) : 0;
    const afterDiscount = financialAuditService.calculateInvoiceAmount(account as Account, gross);
    const discountAmount = Math.round((gross - afterDiscount) * 100) / 100;
    const adjustmentAmount =
        invoice.adjustmentAmount !== null && invoice.adjustmentAmount !== undefined
            ? Math.max(0, parseFloat(String(invoice.adjustmentAmount)) || 0)
            : 0;

    const state = computeInvoiceFinancialState({
        grossAmount: gross,
        discountAmount,
        adjustmentAmount,
        alreadyPaid
    });

    return {
        grossAmount: state.grossAmount,
        discountPercent,
        discountAmount: state.discountAmount,
        totalAmount: state.totalAmount,
        amountDue: state.amountDue,
        status: state.status
    };
};

export class PlayerDataService {
    async updatePlayerPassport(playerId: string, fileBuffer: Buffer, fileName: string, fileMime: string) {
        const playerRepository = AppDataSource.getRepository(Player);
        const player = await playerRepository.findOne({ where: { playerId } });
        if (!player) {
            throw new Error(`Update failed: Player profile not found with ID: ${playerId}`);
        }

        const newPassportUrl = await storageService.uploadFile(fileBuffer, fileName, fileMime, 'passports');

        player.passportUrl = newPassportUrl;
        await playerRepository.save(player);

        return newPassportUrl;
    }

    async getPlayers(pageNumber: number = 0, pageSize: number = 20, centreId?: number) {
        const playerRepository = AppDataSource.getRepository(Player);
        const where: any = {};
        if (centreId !== undefined && !isNaN(centreId)) {
            where.centre = { id: centreId };
        }
        const [players, total] = await playerRepository.findAndCount({
            where,
            relations: ['parent', 'centre', 'account'],
            order: { registrationDate: 'DESC' },
            skip: pageNumber * pageSize,
            take: pageSize
        });

        const content = players.map((player) => ({
            id: Number(player.id),
            playerId: player.playerId,
            firstName: player.firstName,
            middleName: player.middleName,
            lastName: player.lastName,
            email: player.email || null,
            phone: player.phone || null,
            dateOfBirth: player.dateOfBirth,
            parentName: player.parent ? `${player.parent.firstName} ${player.parent.lastName}` : null,
            centreId: player.centre ? Number(player.centre.id) : null,
            centreCode: player.centre ? player.centre.code : null,
            centreName: player.centre ? player.centre.name : null,
            discounted: Boolean(player.account?.discounted),
            percentDiscount: Number(player.account?.percentDiscount || 0),
            healthy: player.healthy,
            healthConcernDescription: player.healthConcernDescription || null,
            passportUrl: player.passportUrl || null,
            status: player.status
        }));

        return {
            content,
            pageable: {
                pageNumber,
                pageSize
            },
            totalElements: total,
            totalPages: Math.ceil(total / pageSize)
        };
    }

    async updatePlayerCentre(id: number, centreId: number | string) {
        const playerRepository = AppDataSource.getRepository(Player);
        const player = await playerRepository.findOne({ where: { id }, relations: ['centre'] });
        if (!player) {
            throw new Error(`Player not found with ID: ${id}`);
        }
        const newCentre = await centreService.resolveCentreOrDefault(centreId);
        player.centre = newCentre;
        await playerRepository.save(player);
        appCache.del(CACHE_KEYS.LEDGER_SUMMARY);

        return {
            id: Number(player.id),
            playerId: player.playerId,
            centreId: Number(newCentre.id),
            centreCode: newCentre.code,
            centreName: newCentre.name
        };
    }

    async updatePlayerDiscount(id: number, input: UpdatePlayerDiscountInput) {
        const { discounted, percentDiscount } = normalizeDiscountInput(input.discounted, input.percentDiscount);
        const applyToActiveTermInvoice = input.applyToActiveTermInvoice !== false;

        const result = await AppDataSource.transaction(async (transactionManager) => {
            const playerRepository = transactionManager.getRepository(Player);
            const accountRepository = transactionManager.getRepository(Account);
            const termRepository = transactionManager.getRepository(Term);
            const invoiceRepository = transactionManager.getRepository(Invoice);

            const player = await playerRepository.findOne({
                where: { id },
                relations: ['account', 'centre']
            });
            if (!player) {
                throw new AppError(`Player not found with ID: ${id}`, 404, 'Not Found');
            }

            const account =
                player.account ||
                (await accountRepository.findOne({ where: { id: Number(player.id) } }));
            if (!account) {
                throw new AppError(`Financial account not found for player ID: ${id}`, 404, 'Not Found');
            }

            account.discounted = discounted;
            account.percentDiscount = percentDiscount;
            await accountRepository.save(account);

            let updatedActiveInvoices = 0;

            if (applyToActiveTermInvoice) {
                const activeTerm = await termRepository.findOne({ where: { isCurrentActive: true } });
                if (activeTerm) {
                    const activeTuitionInvoices = await invoiceRepository
                        .createQueryBuilder('inv')
                        .where('inv.account_player_id = :accountId', { accountId: Number(account.id) })
                        .andWhere('inv.term_id = :termId', { termId: Number(activeTerm.id) })
                        .andWhere("UPPER(inv.category) = 'TUITION'")
                        .andWhere("UPPER(inv.status) NOT IN ('SETTLED', 'WAIVED')")
                        .getMany();

                    const fallbackCentreFee = player.centre
                        ? parseFloat(player.centre.defaultTuitionFee.toString())
                        : undefined;

                    for (const inv of activeTuitionInvoices) {
                        const updated = computeUpdatedTuitionInvoice(inv, account, fallbackCentreFee);
                        inv.grossAmount = updated.grossAmount;
                        inv.discountPercent = updated.discountPercent;
                        inv.discountAmount = updated.discountAmount;
                        inv.totalAmount = updated.totalAmount;
                        inv.amountDue = updated.amountDue;
                        inv.status = updated.status;
                        await invoiceRepository.save(inv);
                        updatedActiveInvoices++;
                    }
                }
            }

            return {
                id: Number(player.id),
                playerId: player.playerId,
                accountId: account.accountId,
                discounted: Boolean(account.discounted),
                percentDiscount: Number(account.percentDiscount || 0),
                updatedActiveInvoices
            };
        });

        appCache.del(CACHE_KEYS.LEDGER_SUMMARY);
        return result;
    }

    async updatePlayerStatus(id: number, status: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED') {
        return await AppDataSource.transaction(async (transactionManager) => {
            const playerRepository = transactionManager.getRepository(Player);
            const userRepository = transactionManager.getRepository(User);

            const player = await playerRepository.findOne({ where: { id } });
            if (!player) {
                throw new Error(`Player not found with ID: ${id}`);
            }

            player.status = status;
            await playerRepository.save(player);

            const user = await userRepository.findOne({ where: { id } });
            if (user) {
                user.enabled = (status === 'ACTIVE');
                await userRepository.save(user);
            }

            return player;
        });
    }
}

export const playerDataService = new PlayerDataService();
