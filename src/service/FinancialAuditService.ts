import { AppDataSource } from '../config/database';
import { Term } from '../model/Term';
import { Account } from '../model/Account';
import { Centre } from '../model/Centre';
import { Invoice } from '../model/Invoice';
import { Payment } from '../model/Payment';
import { InvoicePayment } from '../model/InvoicePayment';
import { PaymentAllocation } from '../model/PaymentAllocation';
import { PlayerProfile } from '../model/PlayerProfile';
import { centreService } from './CentreService';
import { appCache, CACHE_KEYS } from '../config/cache';

export class FinancialAuditService {
    private baseTuitionFee = 35000.00;

    async getSettlementHistory(invoiceId: number) {
        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const exists = await invoiceRepository.findOne({ where: { id: invoiceId } });
        if (!exists) {
            throw new Error(`Invoice record with ID #${invoiceId} does not exist.`);
        }

        const history = await AppDataSource.getRepository(InvoicePayment).find({
            where: { invoice: { id: invoiceId } },
            relations: ['payment']
        });

        return history.map((ip) => ({
            id: Number(ip.id),
            paymentId: Number(ip.payment.id),
            amountPaid: parseFloat(ip.amountPaid.toString()),
            referenceNumber: ip.payment.referenceNumber,
            paymentDate: ip.payment.paymentDate,
            createdAt: ip.createdAt
        }));
    }

    async getInvoiceSettlementHistory(invoiceId: number) {
        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const exists = await invoiceRepository.findOne({ where: { id: invoiceId } });
        if (!exists) {
            throw new Error(`Invoice record with ID #${invoiceId} does not exist.`);
        }

        const allocations = await AppDataSource.getRepository(PaymentAllocation).find({
            where: { invoice: { id: invoiceId } },
            relations: ['payment']
        });

        return allocations.map((a) => ({
            allocationId: Number(a.id),
            paymentId: Number(a.payment.id),
            invoiceId: invoiceId,
            amountAllocated: parseFloat(a.amountAllocated.toString()),
            referenceNumber: a.payment.referenceNumber,
            allocatedAt: a.allocatedAt
        }));
    }

    async executeTermRolloverAudit(request: any) {
        const termRepository = AppDataSource.getRepository(Term);
        const accountRepository = AppDataSource.getRepository(Account);
        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const paymentRepository = AppDataSource.getRepository(Payment);

        const closingTerm = await termRepository.findOne({ where: { id: parseInt(request.termId) } });
        if (!closingTerm) {
            throw new Error('Target term reference key invalid.');
        }

        if (!closingTerm.isCurrentActive) {
            throw new Error('Target audit term is already historical or inactive.');
        }

        const accounts = await accountRepository.find();

        for (const account of accounts) {
            const invoices = await invoiceRepository.find({
                where: { account: { id: account.id }, term: { id: closingTerm.id } }
            });

            const payments = await paymentRepository.find({
                where: { account: { id: account.id }, term: { id: closingTerm.id } }
            });

            const invoicesSum = invoices.reduce((sum, inv) => sum + parseFloat(inv.totalAmount.toString()), 0);
            const paymentsSum = payments.reduce((sum, pay) => sum + parseFloat(pay.amountPaid.toString()), 0);

            const periodDebit = parseFloat(account.broughtForward.toString()) + invoicesSum;
            let carryForwardDebt = periodDebit - paymentsSum;

            if (carryForwardDebt < 0) {
                carryForwardDebt = 0;
            }

            closingTerm.openingAccountBalance = parseFloat(closingTerm.openingAccountBalance.toString()) + parseFloat(account.broughtForward.toString());
            closingTerm.closingAccountBalance = parseFloat(closingTerm.closingAccountBalance.toString()) + carryForwardDebt;

            account.broughtForward = carryForwardDebt;
            await accountRepository.save(account);
        }

        closingTerm.isCurrentActive = false;
        await termRepository.save(closingTerm);
    }

    async generateTuitionInvoiceForPlayer(account: Account, centre: Centre, term?: Term): Promise<Invoice | null> {
        if (!account.status) {
            return null;
        }

        const activeTerm = term || (await AppDataSource.getRepository(Term).findOne({ where: { isCurrentActive: true } }));
        if (!activeTerm) {
            return null;
        }

        const centreTuitionFee = parseFloat(centre.defaultTuitionFee.toString());
        if (isNaN(centreTuitionFee) || centreTuitionFee <= 0) {
            return null;
        }

        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const existing = await invoiceRepository
            .createQueryBuilder('inv')
            .where('inv.account_player_id = :accountId', { accountId: Number(account.id) })
            .andWhere('inv.term_id = :termId', { termId: Number(activeTerm.id) })
            .andWhere("UPPER(inv.category) = 'TUITION'")
            .getOne();

        if (existing) {
            return existing;
        }

        const totalInvoiceAmount = this.calculateInvoiceAmount(account, centreTuitionFee);
        const discountPercent = account.discounted && Number(account.percentDiscount) > 0 ? Number(account.percentDiscount) : 0;
        const discountAmount = Math.round((centreTuitionFee - totalInvoiceAmount) * 100) / 100;

        const tuitionInvoice = invoiceRepository.create({
            account,
            term: activeTerm,
            centre,
            grossAmount: centreTuitionFee,
            discountPercent,
            discountAmount,
            adjustmentAmount: 0,
            totalAmount: totalInvoiceAmount,
            amountDue: totalInvoiceAmount,
            category: 'TUITION',
            description: `Tuition fees allocation for ${activeTerm.name} (${centre.name})`,
            status: 'UNSETTLED',
            createdAt: new Date()
        });

        const saved = await invoiceRepository.save(tuitionInvoice);
        appCache.del(CACHE_KEYS.LEDGER_SUMMARY);
        return saved;
    }

    async generateTuitionInvoicesForTerm(term: Term) {
        console.log(`Starting tuition invoice generation for Term: ${term.name}`);

        const activeProfiles = await AppDataSource.getRepository(PlayerProfile).find({
            where: { active: true },
            relations: ['player', 'player.account', 'player.centre']
        });

        console.log(`Active profiles found: ${activeProfiles.length}`);
        const batchInvoices: Invoice[] = [];
        const invoiceRepository = AppDataSource.getRepository(Invoice);

        // Avoid duplicating TUITION invoices for accounts already billed in this term
        const existingTermTuition = await invoiceRepository
            .createQueryBuilder('inv')
            .select('inv.account_player_id', 'accountId')
            .where('inv.term_id = :termId', { termId: Number(term.id) })
            .andWhere("UPPER(inv.category) = 'TUITION'")
            .getRawMany();
        const alreadyBilledIds = new Set(existingTermTuition.map((row: any) => Number(row.accountId)));

        for (const profile of activeProfiles) {
            const player = profile.player;
            if (!player) continue;

            const account = player.account;
            if (!account) {
                console.log(`Skipping player ID: ${profile.player_id} because no financial account structure exists.`);
                continue;
            }

            if (!account.status) {
                console.log(`Skipping invoice generation for Account ID: ${account.accountId} as it is explicitly deactivated.`);
                continue;
            }

            if (alreadyBilledIds.has(Number(account.id))) {
                continue;
            }

            const centre = player.centre || (await centreService.getDefaultCentre());
            const centreTuitionFee = parseFloat(centre.defaultTuitionFee.toString());
            if (isNaN(centreTuitionFee) || centreTuitionFee <= 0) {
                console.log(`Skipping invoice generation for Centre '${centre.name}' because default tuition fee is <= 0.`);
                continue;
            }

            const totalInvoiceAmount = this.calculateInvoiceAmount(account, centreTuitionFee);
            const discountPercent = account.discounted && account.percentDiscount > 0 ? Number(account.percentDiscount) : 0;
            const discountAmount = Math.round((centreTuitionFee - totalInvoiceAmount) * 100) / 100;

            const tuitionInvoice = invoiceRepository.create({
                account,
                term,
                centre,
                grossAmount: centreTuitionFee,
                discountPercent,
                discountAmount,
                adjustmentAmount: 0,
                totalAmount: totalInvoiceAmount,
                amountDue: totalInvoiceAmount,
                category: 'TUITION',
                description: `Tuition fees allocation for ${term.name} (${centre.name})`,
                status: 'UNSETTLED',
                createdAt: new Date()
            });

            batchInvoices.push(tuitionInvoice);
        }

        if (batchInvoices.length > 0) {
            await invoiceRepository.save(batchInvoices);
            appCache.del(CACHE_KEYS.LEDGER_SUMMARY);
            console.log(`Successfully generated and posted ${batchInvoices.length} tuition invoices for the term.`);
        }
    }

    calculateInvoiceAmount(account: Account, baseFee?: number): number {
        const fee = baseFee !== undefined ? baseFee : this.baseTuitionFee;
        if (!account.discounted || account.percentDiscount <= 0) {
            return Math.round(fee * 100) / 100;
        }

        const percentFactor = account.percentDiscount / 100;
        const deductible = fee * percentFactor;
        const netAmount = fee - deductible;

        return Math.round(netAmount * 100) / 100;
    }
}

export const financialAuditService = new FinancialAuditService();
