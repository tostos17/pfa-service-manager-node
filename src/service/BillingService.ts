import { AppDataSource } from '../config/database';
import { Account } from '../model/Account';
import { Term } from '../model/Term';
import { Invoice } from '../model/Invoice';
import { InvoiceAdjustment } from '../model/InvoiceAdjustment';
import { Payment } from '../model/Payment';
import { PaymentAllocation } from '../model/PaymentAllocation';
import { Player } from '../model/Player';
import { PlayerProfile } from '../model/PlayerProfile';
import { Centre } from '../model/Centre';
import { AcademyExpense } from '../model/AcademyExpense';
import { AppError } from '../error/AppError';
import { centreService } from './CentreService';
import { financialAuditService } from './FinancialAuditService';
import {
    ApplyInvoiceAdjustmentInput,
    computeInvoiceFinancialState,
    computeProrationPreview,
    resolveInvoiceAdjustmentInput,
    roundCurrency
} from './InvoiceAdjustmentUtils';
import { randomUUID } from 'crypto';
import { numberToWords } from '../utils/numberToWords';
import * as fs from 'fs';
import { appCache, CACHE_KEYS } from '../config/cache';

export interface AdjustmentActor {
    id?: number | null;
    username?: string | null;
}

export class BillingService {
    async ensureAdjustmentSchemaExists(): Promise<void> {
        await AppDataSource.query(`
            ALTER TABLE invoices
            ADD COLUMN IF NOT EXISTS adjustment_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00;
        `);

        await AppDataSource.query(`
            CREATE TABLE IF NOT EXISTS invoice_adjustments (
                id                      BIGSERIAL PRIMARY KEY,
                invoice_id              BIGINT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
                adjustment_type         VARCHAR(40) NOT NULL,
                calculation_mode        VARCHAR(30) NOT NULL,
                amount                  NUMERIC(12, 2) NOT NULL,
                reason                  TEXT NOT NULL,
                metadata                JSONB,
                reversed_adjustment_id  BIGINT REFERENCES invoice_adjustments(id) ON DELETE SET NULL,
                applied_by_user_id      BIGINT REFERENCES users(id) ON DELETE SET NULL,
                applied_by_username     VARCHAR(100),
                created_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_invoice_adjustments_invoice_created
                ON invoice_adjustments (invoice_id, created_at DESC);
        `);

        await AppDataSource.query(`
            CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_adjustments_reversed_id
                ON invoice_adjustments (reversed_adjustment_id)
                WHERE reversed_adjustment_id IS NOT NULL;
        `);
    }
    async calculateActiveTermLedgerMatrix(centreId?: number) {
        let fullMatrix = appCache.get<any[]>(CACHE_KEYS.LEDGER_SUMMARY);

        if (!fullMatrix) {
            const termRepository = AppDataSource.getRepository(Term);
            const accountRepository = AppDataSource.getRepository(Account);
            const invoiceRepository = AppDataSource.getRepository(Invoice);
            const paymentRepository = AppDataSource.getRepository(Payment);

            const currentTerm = await termRepository.findOne({ where: { isCurrentActive: true } });
            if (!currentTerm) {
                return [];
            }

            const [accounts, termInvoices, termPayments] = await Promise.all([
                accountRepository.find({
                    relations: ['player', 'player.centre', 'player.playerProfile', 'player.playerProfile.category']
                }),
                invoiceRepository.find({
                    where: { term: { id: currentTerm.id } },
                    relations: ['account']
                }),
                paymentRepository.find({
                    where: { term: { id: currentTerm.id } },
                    relations: ['account']
                })
            ]);

            const invoicesByAccount = new Map<number, Invoice[]>();
            for (const inv of termInvoices) {
                const accId = Number(inv.account?.id);
                if (!invoicesByAccount.has(accId)) invoicesByAccount.set(accId, []);
                invoicesByAccount.get(accId)!.push(inv);
            }

            const paymentsByAccount = new Map<number, Payment[]>();
            for (const pay of termPayments) {
                const accId = Number(pay.account?.id);
                if (!paymentsByAccount.has(accId)) paymentsByAccount.set(accId, []);
                paymentsByAccount.get(accId)!.push(pay);
            }

            const ledgerMatrix = [];

            for (const account of accounts) {
                const player = account.player;
                if (!player) continue;

                const profile = player.playerProfile;
                const categoryLabel = (profile && profile.category) ? profile.category.name : 'General';
                const accKey = Number(account.id);
                const activeInvoices = invoicesByAccount.get(accKey) || [];
                const activePayments = paymentsByAccount.get(accKey) || [];

                const termTuition = activeInvoices
                    .filter((inv) => inv.category.toUpperCase() === 'TUITION')
                    .reduce((sum, inv) => sum + parseFloat(inv.totalAmount.toString()), 0);

                const nonFeeCharges = activeInvoices
                    .filter((inv) => inv.category.toUpperCase() !== 'TUITION')
                    .reduce((sum, inv) => sum + parseFloat(inv.totalAmount.toString()), 0);

                const termAdjustments = activeInvoices.reduce(
                    (sum, inv) => sum + parseFloat((inv.adjustmentAmount || 0).toString()),
                    0
                );

                const totalPaid = activePayments.reduce((sum, pay) => sum + parseFloat(pay.amountPaid.toString()), 0);

                const broughtForward = parseFloat(account.broughtForward.toString());
                const structuralLiability = broughtForward + termTuition + nonFeeCharges;
                let outstanding = structuralLiability - totalPaid;
                if (outstanding < 0) {
                    outstanding = 0;
                }

                ledgerMatrix.push({
                    accountId: account.accountId,
                    playerName: `${player.firstName} ${player.lastName}`,
                    category: categoryLabel,
                    centreId: player.centre ? Number(player.centre.id) : null,
                    centreCode: player.centre ? player.centre.code : null,
                    centreName: player.centre ? player.centre.name : null,
                    discounted: Boolean(account.discounted),
                    percentDiscount: Number(account.percentDiscount || 0),
                    broughtForward,
                    termTuition,
                    termAdjustments: roundCurrency(termAdjustments),
                    nonFeeCharges,
                    totalPaid,
                    outstanding
                });
            }

            fullMatrix = ledgerMatrix;
            appCache.set(CACHE_KEYS.LEDGER_SUMMARY, fullMatrix);
        }

        if (centreId !== undefined && !isNaN(centreId)) {
            return fullMatrix.filter((entry) => Number(entry.centreId) === Number(centreId));
        }

        return fullMatrix;
    }

    async getFinancialOverview(termId?: number) {
        const termRepository = AppDataSource.getRepository(Term);
        const centreRepository = AppDataSource.getRepository(Centre);
        const playerRepository = AppDataSource.getRepository(Player);
        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const paymentRepository = AppDataSource.getRepository(Payment);
        const expenseRepository = AppDataSource.getRepository(AcademyExpense);

        let targetTerm: Term | null = null;
        if (termId !== undefined && !isNaN(termId)) {
            targetTerm = await termRepository.findOne({ where: { id: termId }, relations: ['session'] });
        } else {
            targetTerm = await termRepository.findOne({ where: { isCurrentActive: true }, relations: ['session'] });
            if (!targetTerm) {
                targetTerm = await termRepository.findOne({ where: {}, order: { id: 'DESC' }, relations: ['session'] });
            }
        }

        const centres = await centreRepository.find({ where: { isActive: true }, order: { id: 'ASC' } });

        if (!targetTerm) {
            return {
                scope: null,
                consolidated: {
                    activePlayers: 0,
                    tuitionInvoiced: 0,
                    otherInvoiced: 0,
                    totalInvoiced: 0,
                    totalAdjustments: 0,
                    waivedInvoicesCount: 0,
                    totalCollected: 0,
                    totalOutstanding: 0,
                    collectionRatePct: 0,
                    totalDirectExpenses: 0,
                    totalAcademyWideExpenses: 0,
                    totalApprovedExpenses: 0,
                    totalPendingExpenses: 0,
                    netCashFlow: 0,
                    netOperatingMargin: 0,
                    expenseBreakdownByCategory: {},
                    revenueBreakdownByCategory: {}
                },
                byCentre: centres.map((c) => ({
                    centreId: Number(c.id),
                    centreCode: c.code,
                    centreName: c.name,
                    defaultTuitionFee: parseFloat(c.defaultTuitionFee.toString()),
                    activePlayers: 0,
                    tuitionInvoiced: 0,
                    otherInvoiced: 0,
                    totalInvoiced: 0,
                    totalAdjustments: 0,
                    waivedInvoicesCount: 0,
                    totalCollected: 0,
                    totalOutstanding: 0,
                    collectionRatePct: 0,
                    approvedExpenses: 0,
                    pendingExpenses: 0,
                    netCashFlow: 0,
                    netOperatingMargin: 0,
                    expenseBreakdownByCategory: {},
                    revenueBreakdownByCategory: {}
                })),
                academyWideExpenses: {
                    approvedExpenses: 0,
                    pendingExpenses: 0,
                    breakdownByCategory: {}
                }
            };
        }

        const [players, invoices, payments, expenses] = await Promise.all([
            playerRepository.find({ relations: ['centre'] }),
            invoiceRepository.find({ where: { term: { id: targetTerm.id } }, relations: ['centre'] }),
            paymentRepository.find({ where: { term: { id: targetTerm.id } }, relations: ['centre'] }),
            expenseRepository.find({ where: { term: { id: targetTerm.id } }, relations: ['centre'] })
        ]);

        const byCentre = centres.map((centre) => {
            const cId = Number(centre.id);
            const centrePlayers = players.filter((p) => p.status === 'ACTIVE' && Number(p.centre?.id) === cId);
            const centreInvoices = invoices.filter((inv) => Number(inv.centre?.id) === cId);
            const centrePayments = payments.filter((pay) => Number(pay.centre?.id) === cId);
            const centreExpenses = expenses.filter((exp) => exp.centre && Number(exp.centre.id) === cId);

            const tuitionInvoiced = centreInvoices
                .filter((i) => i.category.toUpperCase() === 'TUITION')
                .reduce((s, i) => s + parseFloat(i.totalAmount.toString()), 0);

            const otherInvoiced = centreInvoices
                .filter((i) => i.category.toUpperCase() !== 'TUITION')
                .reduce((s, i) => s + parseFloat(i.totalAmount.toString()), 0);

            const totalInvoiced = tuitionInvoiced + otherInvoiced;
            const totalAdjustments = roundCurrency(
                centreInvoices.reduce((s, i) => s + parseFloat((i.adjustmentAmount || 0).toString()), 0)
            );
            const waivedInvoicesCount = centreInvoices.filter(
                (i) => String(i.status || '').toUpperCase() === 'WAIVED'
            ).length;
            const totalCollected = centrePayments.reduce((s, p) => s + parseFloat(p.amountPaid.toString()), 0);
            const totalOutstanding = centreInvoices.reduce((s, i) => s + parseFloat(i.amountDue.toString()), 0);
            const collectionRatePct = totalInvoiced > 0 ? Math.round((totalCollected / totalInvoiced) * 1000) / 10 : 0;

            const approvedExpenses = centreExpenses
                .filter((e) => e.status === 'APPROVED')
                .reduce((s, e) => s + parseFloat(e.amount.toString()), 0);
            const pendingExpenses = centreExpenses
                .filter((e) => e.status === 'PENDING')
                .reduce((s, e) => s + parseFloat(e.amount.toString()), 0);

            const expenseBreakdownByCategory: Record<string, number> = {};
            for (const e of centreExpenses) {
                if (e.status === 'APPROVED') {
                    expenseBreakdownByCategory[e.category] = (expenseBreakdownByCategory[e.category] || 0) + parseFloat(e.amount.toString());
                }
            }

            const revenueBreakdownByCategory: Record<string, number> = {};
            for (const i of centreInvoices) {
                const cat = i.category.toUpperCase();
                revenueBreakdownByCategory[cat] = (revenueBreakdownByCategory[cat] || 0) + parseFloat(i.totalAmount.toString());
            }

            return {
                centreId: cId,
                centreCode: centre.code,
                centreName: centre.name,
                defaultTuitionFee: parseFloat(centre.defaultTuitionFee.toString()),
                activePlayers: centrePlayers.length,
                tuitionInvoiced,
                otherInvoiced,
                totalInvoiced,
                totalAdjustments,
                waivedInvoicesCount,
                totalCollected,
                totalOutstanding,
                collectionRatePct,
                approvedExpenses,
                pendingExpenses,
                netCashFlow: totalCollected - approvedExpenses,
                netOperatingMargin: totalInvoiced - approvedExpenses,
                expenseBreakdownByCategory,
                revenueBreakdownByCategory
            };
        });

        const sharedExpensesList = expenses.filter((e) => !e.centre);
        const sharedApproved = sharedExpensesList
            .filter((e) => e.status === 'APPROVED')
            .reduce((s, e) => s + parseFloat(e.amount.toString()), 0);
        const sharedPending = sharedExpensesList
            .filter((e) => e.status === 'PENDING')
            .reduce((s, e) => s + parseFloat(e.amount.toString()), 0);
        const sharedBreakdown: Record<string, number> = {};
        for (const e of sharedExpensesList) {
            if (e.status === 'APPROVED') {
                sharedBreakdown[e.category] = (sharedBreakdown[e.category] || 0) + parseFloat(e.amount.toString());
            }
        }

        const consolidatedExpenseBreakdown: Record<string, number> = { ...sharedBreakdown };
        const consolidatedRevenueBreakdown: Record<string, number> = {};
        for (const c of byCentre) {
            for (const [k, v] of Object.entries(c.expenseBreakdownByCategory)) {
                consolidatedExpenseBreakdown[k] = (consolidatedExpenseBreakdown[k] || 0) + v;
            }
            for (const [k, v] of Object.entries(c.revenueBreakdownByCategory)) {
                consolidatedRevenueBreakdown[k] = (consolidatedRevenueBreakdown[k] || 0) + v;
            }
        }

        const totalActivePlayers = byCentre.reduce((s, c) => s + c.activePlayers, 0);
        const totalTuitionInvoiced = byCentre.reduce((s, c) => s + c.tuitionInvoiced, 0);
        const totalOtherInvoiced = byCentre.reduce((s, c) => s + c.otherInvoiced, 0);
        const totalInvoiced = totalTuitionInvoiced + totalOtherInvoiced;
        const totalAdjustments = roundCurrency(byCentre.reduce((s, c) => s + c.totalAdjustments, 0));
        const waivedInvoicesCount = byCentre.reduce((s, c) => s + c.waivedInvoicesCount, 0);
        const totalCollected = byCentre.reduce((s, c) => s + c.totalCollected, 0);
        const totalOutstanding = byCentre.reduce((s, c) => s + c.totalOutstanding, 0);
        const totalDirectExpenses = byCentre.reduce((s, c) => s + c.approvedExpenses, 0);
        const totalApprovedExpenses = totalDirectExpenses + sharedApproved;
        const totalPendingExpenses = byCentre.reduce((s, c) => s + c.pendingExpenses, 0) + sharedPending;

        return {
            scope: {
                termId: Number(targetTerm.id),
                termName: targetTerm.name,
                sessionId: targetTerm.session ? Number(targetTerm.session.id) : null,
                sessionName: targetTerm.session ? targetTerm.session.name : 'UNASSIGNED',
                isCurrentActive: targetTerm.isCurrentActive
            },
            consolidated: {
                activePlayers: totalActivePlayers,
                tuitionInvoiced: totalTuitionInvoiced,
                otherInvoiced: totalOtherInvoiced,
                totalInvoiced,
                totalAdjustments,
                waivedInvoicesCount,
                totalCollected,
                totalOutstanding,
                collectionRatePct: totalInvoiced > 0 ? Math.round((totalCollected / totalInvoiced) * 1000) / 10 : 0,
                totalDirectExpenses,
                totalAcademyWideExpenses: sharedApproved,
                totalApprovedExpenses,
                totalPendingExpenses,
                netCashFlow: totalCollected - totalApprovedExpenses,
                netOperatingMargin: totalInvoiced - totalApprovedExpenses,
                expenseBreakdownByCategory: consolidatedExpenseBreakdown,
                revenueBreakdownByCategory: consolidatedRevenueBreakdown
            },
            byCentre,
            academyWideExpenses: {
                approvedExpenses: sharedApproved,
                pendingExpenses: sharedPending,
                breakdownByCategory: sharedBreakdown
            }
        };
    }

    async getUnsettledInvoicesByAccount(accountId: string) {
        const accountRepository = AppDataSource.getRepository(Account);
        const invoiceRepository = AppDataSource.getRepository(Invoice);

        const account = await accountRepository.findOne({
            where: { accountId },
            relations: ['player']
        });

        if (!account) {
            throw new Error(`Ledger account profile not found for identifier: ${accountId}`);
        }

        const openInvoices = await invoiceRepository
            .createQueryBuilder('invoice')
            .leftJoinAndSelect('invoice.account', 'account')
            .leftJoinAndSelect('account.player', 'player')
            .leftJoinAndSelect('invoice.term', 'term')
            .leftJoinAndSelect('term.session', 'session')
            .where('account.id = :id', { id: account.id })
            .andWhere("invoice.status IN ('UNSETTLED', 'PARTIALLY_PAID')")
            .getMany();

        return openInvoices.map((inv) => this.mapToResponse(inv, account));
    }

    async issueInvoiceToPlayer(playerId: string | undefined, request: any) {
        const termRepository = AppDataSource.getRepository(Term);
        const accountRepository = AppDataSource.getRepository(Account);
        const invoiceRepository = AppDataSource.getRepository(Invoice);

        const activeTerm = await termRepository.findOne({ where: { isCurrentActive: true } });
        if (!activeTerm) {
            throw new Error('Active academic calendar tracking term is not configured.');
        }

        if (!request.accountId) {
            const targetCentreId = request.centreId ? Number(request.centreId) : undefined;
            const activeAccounts = await accountRepository.find({ relations: ['player', 'player.centre'] });
            let count = 0;
            for (const account of activeAccounts) {
                if (!account.status || !account.player) continue;
                if (targetCentreId && !isNaN(targetCentreId) && Number(account.player.centre?.id) !== targetCentreId) {
                    continue;
                }
                await this.createInvoiceRecord(account, activeTerm, request);
                count++;
            }
            return {
                description: `Batch invoice generation completed for ${count} active account(s).`
            };
        }

        const account = await accountRepository.findOne({
            where: { accountId: request.accountId },
            relations: ['player', 'player.centre']
        });

        if (!account) {
            throw new Error(`Account not found with ID: ${request.accountId}`);
        }

        const savedInvoice = await this.createInvoiceRecord(account, activeTerm, request);
        return this.mapToResponse(savedInvoice, account);
    }

    async getAllInvoices(status: string | undefined, session: string | undefined, term: string | undefined, centreId?: number) {
        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const queryBuilder = invoiceRepository
            .createQueryBuilder('invoice')
            .leftJoinAndSelect('invoice.account', 'account')
            .leftJoinAndSelect('account.player', 'player')
            .leftJoinAndSelect('invoice.centre', 'centre')
            .leftJoinAndSelect('invoice.term', 'term')
            .leftJoinAndSelect('term.session', 'session');

        if (status && status.trim() !== '') {
            queryBuilder.andWhere('UPPER(invoice.status) = :status', { status: status.trim().toUpperCase() });
        }
        if (session && session.trim() !== '') {
            queryBuilder.andWhere('UPPER(session.name) = :session', { session: session.trim().toUpperCase() });
        }
        if (term && term.trim() !== '') {
            queryBuilder.andWhere('UPPER(term.name) = :term', { term: term.trim().toUpperCase() });
        }
        if (centreId !== undefined && !isNaN(centreId)) {
            queryBuilder.andWhere('centre.id = :centreId', { centreId });
        }

        queryBuilder.orderBy('invoice.amountDue', 'DESC');

        const invoices = await queryBuilder.getMany();
        return invoices.map((inv) => this.mapToInvoiceResponse(inv));
    }

    async getPartPaymentsByInvoice(invoiceId: number) {
        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const allocationRepository = AppDataSource.getRepository(PaymentAllocation);

        const exists = await invoiceRepository.findOne({ where: { id: invoiceId } });
        if (!exists) {
            throw new Error(`Invoice record with ID #${invoiceId} does not exist.`);
        }

        const allocations = await allocationRepository.find({
            where: { invoice: { id: invoiceId } },
            relations: ['payment']
        });

        return allocations.map((alloc) => ({
            allocationId: Number(alloc.id),
            paymentId: Number(alloc.payment.id),
            referenceNumber: alloc.payment.referenceNumber,
            amountPaid: parseFloat(alloc.amountAllocated.toString()),
            paymentDate: alloc.allocatedAt
        }));
    }

    async processPlayerPayment(playerId: string | undefined, request: any) {
        return await AppDataSource.transaction(async (transactionManager) => {
            const accountRepository = transactionManager.getRepository(Account);
            const termRepository = transactionManager.getRepository(Term);
            const invoiceRepository = transactionManager.getRepository(Invoice);
            const paymentRepository = transactionManager.getRepository(Payment);
            const allocationRepository = transactionManager.getRepository(PaymentAllocation);

            let account = await accountRepository.findOne({
                where: { accountId: request.accountId },
                relations: ['player', 'player.centre']
            });

            if (!account) {
                account = await accountRepository.findOne({
                    where: { player: { playerId: request.accountId } },
                    relations: ['player', 'player.centre']
                });
            }

            if (!account) {
                const dbId = parseInt(request.accountId);
                if (!isNaN(dbId)) {
                    account = await accountRepository.findOne({
                        where: { id: dbId },
                        relations: ['player', 'player.centre']
                    });
                }
            }

            if (!account) {
                throw new Error(`Account profile not found for identifier: ${request.accountId}`);
            }

            const activeTerm = await termRepository.findOne({ where: { isCurrentActive: true } });
            if (!activeTerm) {
                throw new Error('Active academic tracking term is not configured.');
            }

            const invoiceIds = (request.invoiceIds || []).map((id: any) => parseInt(id));
            if (invoiceIds.length === 0) {
                throw new Error('No invoices selected for payment.');
            }

            const selectedInvoices = [];
            for (const invId of invoiceIds) {
                const inv = await invoiceRepository.findOne({ where: { id: invId }, relations: ['centre'] });
                if (!inv) {
                    throw new Error('One or more targeted selected invoice objects could not be resolved.');
                }
                const invStatus = String(inv.status || '').toUpperCase();
                if (invStatus === 'SETTLED' || invStatus === 'WAIVED') {
                    throw new AppError(
                        `Invoice #${inv.id} is already ${invStatus.toLowerCase()} and cannot accept further payments.`,
                        400,
                        'Bad Request'
                    );
                }
                selectedInvoices.push(inv);
            }

            const collectiveSum = selectedInvoices.reduce((sum, inv) => sum + parseFloat(inv.amountDue.toString()), 0);
            const remittance = parseFloat(request.amountPaid);

            if (remittance > collectiveSum) {
                throw new Error('Overpayment rejected. Remittance amount exceeds the cumulative collective balance of selected invoices.');
            }

            const fullyCoveredCount = selectedInvoices.filter((inv) => remittance >= parseFloat(inv.amountDue.toString())).length;
            const requiredFullSettlements = selectedInvoices.length - 1;

            if (fullyCoveredCount < requiredFullSettlements) {
                throw new Error('Invalid allocation distribution. Remittance is insufficient to pay required invoices fully.');
            }

            const generatedRef = `PAY-TXN-${randomUUID().substring(0, 8).toUpperCase()}`;
            const paymentCentre = selectedInvoices[0]?.centre || account.player?.centre || (await centreService.getDefaultCentre());

            const payment = paymentRepository.create({
                account,
                term: activeTerm,
                centre: paymentCentre,
                amountPaid: remittance,
                referenceNumber: generatedRef,
                paymentDate: new Date()
            });

            const savedPayment = await paymentRepository.save(payment);
            let cashPool = remittance;

            for (const invoice of selectedInvoices) {
                if (cashPool <= 0) break;

                const due = parseFloat(invoice.amountDue.toString());
                const allocationAmount = Math.min(cashPool, due);

                invoice.amountDue = due - allocationAmount;
                invoice.status = invoice.amountDue === 0 ? 'SETTLED' : 'PARTIALLY_PAID';
                await invoiceRepository.save(invoice);

                const allocation = allocationRepository.create({
                    payment: savedPayment,
                    invoice,
                    amountAllocated: allocationAmount,
                    allocatedAt: new Date()
                });
                await allocationRepository.save(allocation);

                cashPool -= allocationAmount;
            }

            appCache.del(CACHE_KEYS.LEDGER_SUMMARY);

            return {
                id: Number(savedPayment.id),
                amountPaid: savedPayment.amountPaid,
                referenceNumber: savedPayment.referenceNumber,
                paymentDate: savedPayment.paymentDate
            };
        });
    }

    private async createInvoiceRecord(account: Account, term: Term, request: any): Promise<Invoice> {
        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const invoiceCentre = account.player?.centre || (await centreService.getDefaultCentre());
        const category = request.itemType.toUpperCase();
        const grossAmount = Math.round(parseFloat(request.amount) * 100) / 100;

        let discountPercent = 0;
        let discountAmount = 0;
        let netAmount = grossAmount;

        if (category === 'TUITION' && account.discounted && Number(account.percentDiscount) > 0) {
            discountPercent = Number(account.percentDiscount);
            netAmount = financialAuditService.calculateInvoiceAmount(account, grossAmount);
            discountAmount = Math.round((grossAmount - netAmount) * 100) / 100;
        }

        const invoice = invoiceRepository.create({
            account,
            term,
            centre: invoiceCentre,
            grossAmount,
            discountPercent,
            discountAmount,
            adjustmentAmount: 0,
            totalAmount: netAmount,
            amountDue: netAmount,
            category,
            description: request.description,
            status: 'UNSETTLED',
            createdAt: new Date()
        });
        const saved = await invoiceRepository.save(invoice);
        appCache.del(CACHE_KEYS.LEDGER_SUMMARY);
        return saved;
    }

    async getInvoiceProrationPreview(
        invoiceId: number,
        effectiveDate?: string,
        roundingIncrement?: number
    ) {
        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const allocationRepository = AppDataSource.getRepository(PaymentAllocation);

        const invoice = await invoiceRepository.findOne({
            where: { id: invoiceId },
            relations: ['account', 'account.player', 'term', 'term.session', 'centre']
        });

        if (!invoice) {
            throw new AppError(`Invoice record with ID #${invoiceId} does not exist.`, 404, 'Not Found');
        }

        if (!invoice.term || !invoice.term.startDate || !invoice.term.endDate) {
            throw new AppError(
                'Invoice term start and end dates are not configured for proration.',
                400,
                'Bad Request'
            );
        }

        const alreadyPaid = await this.computeAllocatedPaidAmount(allocationRepository, invoice);
        const totalAmount = parseFloat(invoice.totalAmount.toString());
        const grossAmount =
            invoice.grossAmount !== null && invoice.grossAmount !== undefined
                ? parseFloat(invoice.grossAmount.toString())
                : totalAmount;
        const discountAmount = parseFloat((invoice.discountAmount || 0).toString());
        const currentAdjustmentAmount = parseFloat((invoice.adjustmentAmount || 0).toString());

        const resolvedEffectiveDate =
            effectiveDate && effectiveDate.trim() !== ''
                ? effectiveDate.trim()
                : invoice.account?.player?.registrationDate || new Date().toISOString().split('T')[0];

        const preview = computeProrationPreview({
            termStartDate: invoice.term.startDate,
            termEndDate: invoice.term.endDate,
            effectiveDate: resolvedEffectiveDate,
            grossAmount,
            discountAmount,
            currentAdjustmentAmount,
            currentTotalAmount: totalAmount,
            alreadyPaid,
            roundingIncrement,
            sessionStartDate: invoice.term.session?.startDate || null,
            sessionEndDate: invoice.term.session?.endDate || null
        });

        return {
            invoiceId: Number(invoice.id),
            category: invoice.category,
            status: invoice.status,
            termName: invoice.term.name,
            sessionName: invoice.term.session ? invoice.term.session.name : null,
            playerName: invoice.account?.player
                ? `${invoice.account.player.firstName} ${invoice.account.player.lastName}`.trim()
                : 'Unknown',
            ...preview
        };
    }

    async getInvoiceAdjustments(invoiceId: number) {
        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const adjustmentRepository = AppDataSource.getRepository(InvoiceAdjustment);

        const invoice = await invoiceRepository.findOne({ where: { id: invoiceId } });
        if (!invoice) {
            throw new AppError(`Invoice record with ID #${invoiceId} does not exist.`, 404, 'Not Found');
        }

        const adjustments = await adjustmentRepository.find({
            where: { invoice: { id: invoiceId } },
            order: { createdAt: 'DESC', id: 'DESC' }
        });

        const reversedIds = new Set<number>(
            adjustments
                .filter((a) => a.reversedAdjustmentId !== null && a.reversedAdjustmentId !== undefined)
                .map((a) => Number(a.reversedAdjustmentId))
        );

        return adjustments.map((adj) => this.mapAdjustmentToResponse(adj, reversedIds.has(Number(adj.id))));
    }

    async applyInvoiceAdjustment(
        invoiceId: number,
        input: ApplyInvoiceAdjustmentInput,
        actor?: AdjustmentActor
    ) {
        const result = await AppDataSource.transaction(async (transactionManager) => {
            const invoiceRepository = transactionManager.getRepository(Invoice);
            const adjustmentRepository = transactionManager.getRepository(InvoiceAdjustment);
            const allocationRepository = transactionManager.getRepository(PaymentAllocation);

            const invoice = await invoiceRepository.findOne({
                where: { id: invoiceId },
                relations: ['account', 'account.player', 'centre', 'term', 'term.session']
            });

            if (!invoice) {
                throw new AppError(`Invoice record with ID #${invoiceId} does not exist.`, 404, 'Not Found');
            }

            const alreadyPaid = await this.computeAllocatedPaidAmount(allocationRepository, invoice);
            const currentTotal = parseFloat(invoice.totalAmount.toString());
            const grossAmount =
                invoice.grossAmount !== null && invoice.grossAmount !== undefined
                    ? parseFloat(invoice.grossAmount.toString())
                    : currentTotal;
            const discountAmount = parseFloat((invoice.discountAmount || 0).toString());
            const existingAdjustments = await adjustmentRepository.find({
                where: { invoice: { id: invoice.id } }
            });
            const currentAdjustmentAmount =
                existingAdjustments.length > 0
                    ? roundCurrency(
                          existingAdjustments.reduce((sum, a) => sum + parseFloat(a.amount.toString()), 0)
                      )
                    : parseFloat((invoice.adjustmentAmount || 0).toString());

            const resolved = resolveInvoiceAdjustmentInput(input, {
                grossAmount,
                discountAmount,
                currentAdjustmentAmount,
                currentTotalAmount: currentTotal,
                currentAmountDue: parseFloat(invoice.amountDue.toString()),
                currentStatus: invoice.status,
                alreadyPaid,
                termStartDate: invoice.term?.startDate || null,
                termEndDate: invoice.term?.endDate || null,
                sessionStartDate: invoice.term?.session?.startDate || null,
                sessionEndDate: invoice.term?.session?.endDate || null
            });

            const adjustment = adjustmentRepository.create({
                invoice,
                adjustmentType: resolved.adjustmentType,
                calculationMode: resolved.calculationMode,
                amount: resolved.amount,
                reason: resolved.reason,
                metadata: resolved.metadata,
                reversedAdjustmentId: null,
                appliedByUserId: actor?.id ? Number(actor.id) : null,
                appliedByUsername: actor?.username || null,
                createdAt: new Date()
            });

            const savedAdjustment = await adjustmentRepository.save(adjustment);

            const nextAdjustmentTotal = roundCurrency(currentAdjustmentAmount + resolved.amount);
            const updatedState = computeInvoiceFinancialState({
                grossAmount,
                discountAmount,
                adjustmentAmount: nextAdjustmentTotal,
                alreadyPaid
            });

            invoice.grossAmount = updatedState.grossAmount;
            invoice.discountAmount = updatedState.discountAmount;
            invoice.adjustmentAmount = updatedState.adjustmentAmount;
            invoice.totalAmount = updatedState.totalAmount;
            invoice.amountDue = updatedState.amountDue;
            invoice.status = updatedState.status;

            const savedInvoice = await invoiceRepository.save(invoice);

            return {
                adjustment: this.mapAdjustmentToResponse(savedAdjustment, false),
                invoice: this.mapToInvoiceResponse(savedInvoice)
            };
        });

        appCache.del(CACHE_KEYS.LEDGER_SUMMARY);
        return result;
    }

    async reverseInvoiceAdjustment(
        invoiceId: number,
        adjustmentId: number,
        reason: string,
        actor?: AdjustmentActor
    ) {
        const trimmedReason = String(reason || '').trim();
        if (trimmedReason.length < 3) {
            throw new AppError('A reversal reason (at least 3 characters) is required.', 400, 'Bad Request');
        }

        const result = await AppDataSource.transaction(async (transactionManager) => {
            const invoiceRepository = transactionManager.getRepository(Invoice);
            const adjustmentRepository = transactionManager.getRepository(InvoiceAdjustment);
            const allocationRepository = transactionManager.getRepository(PaymentAllocation);

            const invoice = await invoiceRepository.findOne({
                where: { id: invoiceId },
                relations: ['account', 'account.player', 'centre', 'term', 'term.session']
            });

            if (!invoice) {
                throw new AppError(`Invoice record with ID #${invoiceId} does not exist.`, 404, 'Not Found');
            }

            const existingAdjustments = await adjustmentRepository.find({
                where: { invoice: { id: invoice.id } }
            });

            const target = existingAdjustments.find((a) => Number(a.id) === Number(adjustmentId));
            if (!target) {
                throw new AppError(
                    `Adjustment #${adjustmentId} not found for invoice #${invoiceId}.`,
                    404,
                    'Not Found'
                );
            }

            const targetAmount = parseFloat(target.amount.toString());
            if (target.adjustmentType === 'REVERSAL' || targetAmount <= 0) {
                throw new AppError('A reversal entry cannot be reversed.', 400, 'Bad Request');
            }

            const alreadyReversed = existingAdjustments.some(
                (a) => a.reversedAdjustmentId !== null && Number(a.reversedAdjustmentId) === Number(target.id)
            );
            if (alreadyReversed) {
                throw new AppError(`Adjustment #${adjustmentId} has already been reversed.`, 409, 'Conflict');
            }

            const reversal = adjustmentRepository.create({
                invoice,
                adjustmentType: 'REVERSAL',
                calculationMode: 'REVERSAL',
                amount: roundCurrency(-Math.abs(targetAmount)),
                reason: trimmedReason,
                metadata: {
                    reversedAdjustmentId: Number(target.id),
                    reversedAdjustmentType: target.adjustmentType,
                    reversedAmount: targetAmount
                },
                reversedAdjustmentId: Number(target.id),
                appliedByUserId: actor?.id ? Number(actor.id) : null,
                appliedByUsername: actor?.username || null,
                createdAt: new Date()
            });

            const savedReversal = await adjustmentRepository.save(reversal);

            const alreadyPaid = await this.computeAllocatedPaidAmount(allocationRepository, invoice);
            const currentTotal = parseFloat(invoice.totalAmount.toString());
            const grossAmount =
                invoice.grossAmount !== null && invoice.grossAmount !== undefined
                    ? parseFloat(invoice.grossAmount.toString())
                    : currentTotal;
            const discountAmount = parseFloat((invoice.discountAmount || 0).toString());

            const currentAdjustmentSum = roundCurrency(
                existingAdjustments.reduce((sum, a) => sum + parseFloat(a.amount.toString()), 0)
            );
            const nextAdjustmentTotal = Math.max(0, roundCurrency(currentAdjustmentSum - targetAmount));

            const updatedState = computeInvoiceFinancialState({
                grossAmount,
                discountAmount,
                adjustmentAmount: nextAdjustmentTotal,
                alreadyPaid
            });

            invoice.grossAmount = updatedState.grossAmount;
            invoice.discountAmount = updatedState.discountAmount;
            invoice.adjustmentAmount = updatedState.adjustmentAmount;
            invoice.totalAmount = updatedState.totalAmount;
            invoice.amountDue = updatedState.amountDue;
            invoice.status = updatedState.status;

            const savedInvoice = await invoiceRepository.save(invoice);

            return {
                reversal: this.mapAdjustmentToResponse(savedReversal, false),
                invoice: this.mapToInvoiceResponse(savedInvoice)
            };
        });

        appCache.del(CACHE_KEYS.LEDGER_SUMMARY);
        return result;
    }

    private async computeAllocatedPaidAmount(
        allocationRepository: ReturnType<typeof AppDataSource.getRepository<PaymentAllocation>>,
        invoice: Invoice
    ): Promise<number> {
        const allocations = await allocationRepository.find({
            where: { invoice: { id: invoice.id } }
        });

        if (allocations.length > 0) {
            return roundCurrency(
                allocations.reduce((sum, alloc) => sum + parseFloat(alloc.amountAllocated.toString()), 0)
            );
        }

        const total = parseFloat(invoice.totalAmount.toString());
        const due = parseFloat(invoice.amountDue.toString());
        return Math.max(0, roundCurrency(total - due));
    }

    private mapAdjustmentToResponse(adjustment: InvoiceAdjustment, reversed: boolean) {
        return {
            id: Number(adjustment.id),
            invoiceId: adjustment.invoice ? Number(adjustment.invoice.id) : null,
            type: adjustment.adjustmentType,
            calculationMode: adjustment.calculationMode,
            amount: parseFloat(adjustment.amount.toString()),
            reason: adjustment.reason,
            metadata: adjustment.metadata || null,
            reversedAdjustmentId:
                adjustment.reversedAdjustmentId !== null && adjustment.reversedAdjustmentId !== undefined
                    ? Number(adjustment.reversedAdjustmentId)
                    : null,
            reversed,
            appliedByUserId:
                adjustment.appliedByUserId !== null && adjustment.appliedByUserId !== undefined
                    ? Number(adjustment.appliedByUserId)
                    : null,
            appliedByUsername: adjustment.appliedByUsername || null,
            createdAt: adjustment.createdAt
        };
    }

    private mapToResponse(savedInvoice: Invoice, account: Account) {
        const termName = savedInvoice.term ? `${savedInvoice.term.session.name} - ${savedInvoice.term.name}` : 'N/A';
        const centre = savedInvoice.centre || account.player?.centre;
        const totalAmount = parseFloat(savedInvoice.totalAmount.toString());
        const grossAmount = savedInvoice.grossAmount !== null && savedInvoice.grossAmount !== undefined
            ? parseFloat(savedInvoice.grossAmount.toString())
            : totalAmount;
        return {
            invoiceId: Number(savedInvoice.id),
            playerId: account.player ? account.player.playerId : null,
            playerName: account.player ? `${account.player.firstName} ${account.player.lastName}` : 'Unknown',
            centreId: centre ? Number(centre.id) : null,
            centreCode: centre ? centre.code : null,
            centreName: centre ? centre.name : null,
            termDisplayName: termName,
            grossAmount,
            discountPercent: Number(savedInvoice.discountPercent || 0),
            discountAmount: parseFloat((savedInvoice.discountAmount || 0).toString()),
            adjustmentAmount: parseFloat((savedInvoice.adjustmentAmount || 0).toString()),
            totalAmount,
            amountDue: parseFloat(savedInvoice.amountDue.toString()),
            category: savedInvoice.category,
            description: savedInvoice.description,
            status: savedInvoice.status,
            createdAt: savedInvoice.createdAt
        };
    }

    async getPaymentReceiptHtml(paymentId: number): Promise<string> {
        const paymentRepository = AppDataSource.getRepository(Payment);
        const payment = await paymentRepository.findOne({
            where: { id: paymentId },
            relations: [
                'centre',
                'account',
                'account.player',
                'account.player.centre',
                'account.player.parent',
                'term',
                'term.session',
                'allocations',
                'allocations.invoice'
            ]
        });

        if (!payment) {
            throw new Error(`Payment record with ID #${paymentId} not found.`);
        }

        const player = payment.account.player;
        const parent = player ? player.parent : null;
        const centre = payment.centre || player?.centre || null;
        const term = payment.term;
        const session = term ? term.session : null;

        let logoBase64 = appCache.get<string>(CACHE_KEYS.BASE64_LOGO) || '';
        if (!logoBase64) {
            try {
                const logoPath = '/home/fowobi/Pictures/pfa_logo.jpeg';
                if (fs.existsSync(logoPath)) {
                    const logoBuffer = fs.readFileSync(logoPath);
                    logoBase64 = `data:image/jpeg;base64,${logoBuffer.toString('base64')}`;
                } else {
                    const downloadPath = '/home/fowobi/Downloads/pfa_logo.jpeg';
                    if (fs.existsSync(downloadPath)) {
                        const logoBuffer = fs.readFileSync(downloadPath);
                        logoBase64 = `data:image/jpeg;base64,${logoBuffer.toString('base64')}`;
                    }
                }
                if (logoBase64) {
                    appCache.set(CACHE_KEYS.BASE64_LOGO, logoBase64);
                }
            } catch (e) {
                console.error('Failed to read logo image:', e);
            }
        }

        const amountFormatted = parseFloat(payment.amountPaid.toString()).toLocaleString('en-NG', {
            style: 'currency',
            currency: 'NGN'
        });

        const amountInWords = numberToWords(parseFloat(payment.amountPaid.toString()));
        const paymentDateStr = new Date(payment.paymentDate).toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        });

        let allocationRowsHtml = '';
        if (payment.allocations && payment.allocations.length > 0) {
            payment.allocations.forEach((alloc) => {
                const invoice = alloc.invoice;
                const category = invoice ? invoice.category : 'N/A';
                const desc = invoice ? invoice.description : 'Payment Allocation';
                const amt = parseFloat(alloc.amountAllocated.toString()).toLocaleString('en-NG', {
                    style: 'currency',
                    currency: 'NGN'
                });
                allocationRowsHtml += `
                    <tr>
                        <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; color: #4a5568; text-align: left;">
                            <strong>${category}</strong><br>
                            <span style="font-size: 12px; color: #718096;">${desc}</span>
                        </td>
                        <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; text-align: right; color: #2d3748; font-weight: 600;">
                            ${amt}
                        </td>
                    </tr>
                `;
            });
        } else {
            allocationRowsHtml = `
                <tr>
                    <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; color: #4a5568; text-align: left;">
                        General Tuition/Fee Payment
                    </td>
                    <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; text-align: right; color: #2d3748; font-weight: 600;">
                        ${amountFormatted}
                    </td>
                </tr>
            `;
        }

        const html = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Payment Receipt - Pioneers Football Academy</title>
    <style>
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&display=swap');
        
        body {
            font-family: 'Outfit', sans-serif;
            background-color: #f7fafc;
            margin: 0;
            padding: 40px 0;
            color: #2d3748;
            -webkit-print-color-adjust: exact;
        }

        .receipt-card {
            background-color: #ffffff;
            max-width: 800px;
            margin: 0 auto;
            padding: 40px;
            border-radius: 12px;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05);
            border: 1px solid #e2e8f0;
            position: relative;
        }

        .header-section {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 30px;
        }

        .academy-logo {
            max-height: 85px;
            object-fit: contain;
        }

        .academy-details {
            text-align: right;
        }

        .academy-name {
            font-size: 22px;
            font-weight: 700;
            color: #0a2240;
            margin: 0 0 4px 0;
        }

        .academy-motto {
            font-size: 12px;
            font-style: italic;
            color: #e62b1e;
            margin: 0 0 8px 0;
            font-weight: 500;
            letter-spacing: 0.5px;
        }

        .academy-contact {
            font-size: 13px;
            color: #718096;
            margin: 2px 0;
        }

        .divider {
            height: 4px;
            background: linear-gradient(90deg, #0a2240 0%, #e62b1e 100%);
            margin-bottom: 30px;
            border-radius: 2px;
        }

        .receipt-title {
            font-size: 24px;
            font-weight: 700;
            text-align: center;
            color: #0a2240;
            letter-spacing: 1px;
            margin: 0 0 30px 0;
            text-transform: uppercase;
        }

        .meta-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 20px;
            margin-bottom: 30px;
            background-color: #f8fafc;
            padding: 20px;
            border-radius: 8px;
            border: 1px solid #edf2f7;
        }

        .meta-item {
            font-size: 14px;
            text-align: left;
        }

        .meta-label {
            font-weight: 600;
            color: #718096;
            text-transform: uppercase;
            font-size: 11px;
            letter-spacing: 0.5px;
            margin-bottom: 4px;
        }

        .meta-value {
            color: #2d3748;
            font-weight: 500;
            font-size: 15px;
        }

        .table-title {
            font-size: 16px;
            font-weight: 600;
            color: #0a2240;
            margin: 0 0 12px 0;
            border-bottom: 2px solid #edf2f7;
            padding-bottom: 6px;
            text-align: left;
        }

        .items-table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 30px;
        }

        .table-header {
            background-color: #0a2240;
            color: #ffffff;
            text-transform: uppercase;
            font-size: 11px;
            letter-spacing: 0.5px;
        }

        .table-header th {
            padding: 12px;
            font-weight: 600;
            text-align: left;
        }

        .words-section {
            background-color: #f8fafc;
            border-left: 4px solid #e62b1e;
            padding: 15px 20px;
            border-radius: 0 8px 8px 0;
            margin-bottom: 40px;
            text-align: left;
        }

        .words-label {
            font-size: 11px;
            font-weight: 600;
            color: #718096;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            margin-bottom: 4px;
        }

        .words-value {
            font-size: 15px;
            font-weight: 500;
            color: #0a2240;
            font-style: italic;
        }

        .total-box {
            display: flex;
            justify-content: flex-end;
            margin-bottom: 30px;
        }

        .total-card {
            background-color: #0a2240;
            color: #ffffff;
            padding: 15px 25px;
            border-radius: 8px;
            text-align: right;
            min-width: 200px;
        }

        .total-label {
            font-size: 11px;
            text-transform: uppercase;
            letter-spacing: 1px;
            margin-bottom: 4px;
            opacity: 0.8;
        }

        .total-amount {
            font-size: 22px;
            font-weight: 700;
        }

        .footer-section {
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            margin-top: 50px;
            border-top: 1px solid #edf2f7;
            padding-top: 30px;
            text-align: left;
        }

        .footer-note {
            max-width: 450px;
            font-size: 13px;
            color: #718096;
            line-height: 1.5;
        }

        .signature-box {
            text-align: center;
            width: 200px;
        }

        .signature-line {
            border-bottom: 1px dashed #718096;
            height: 40px;
            margin-bottom: 8px;
        }

        .signature-title {
            font-size: 12px;
            color: #4a5568;
            font-weight: 600;
        }

        .no-print-bar {
            max-width: 800px;
            margin: 0 auto 20px auto;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .btn {
            padding: 10px 20px;
            font-size: 14px;
            font-weight: 600;
            border-radius: 6px;
            cursor: pointer;
            text-decoration: none;
            transition: all 0.2s ease;
            font-family: 'Outfit', sans-serif;
        }

        .btn-print {
            background-color: #0a2240;
            color: #ffffff;
            border: none;
        }

        .btn-print:hover {
            background-color: #12335c;
        }

        .btn-back {
            background-color: #edf2f7;
            color: #4a5568;
            border: 1px solid #cbd5e0;
        }

        .btn-back:hover {
            background-color: #e2e8f0;
        }

        @media print {
            body {
                background-color: #ffffff;
                padding: 0;
            }
            .receipt-card {
                border: none;
                box-shadow: none;
                padding: 0;
            }
            .no-print, .no-print-bar {
                display: none !important;
            }
        }
    </style>
</head>
<body>

    <div class="no-print-bar">
        <button onclick="window.history.back()" class="btn btn-back">Go Back</button>
        <button onclick="window.print()" class="btn btn-print">Print Receipt</button>
    </div>

    <div class="receipt-card">
        <div class="header-section">
            <div>
                ${logoBase64 ? `<img src="${logoBase64}" class="academy-logo" alt="Pioneers Football Academy Logo">` : `<div style="font-size: 24px; font-weight: 800; color: #0a2240;">PFA</div>`}
            </div>
            <div class="academy-details">
                <h1 class="academy-name">PIONEERS FOOTBALL ACADEMY</h1>
                <p class="academy-motto">Dedication and Loyalty${centre ? ` — ${centre.name}` : ''}</p>
                ${centre?.address ? `<p class="academy-contact">${centre.address}</p>` : ''}
                <p class="academy-contact">Email: pioneersfootballacademy@gmail.com</p>
                <p class="academy-contact">Phone: ${centre?.phone || '+234 (0) 708 102 7745'}</p>
            </div>
        </div>

        <div class="divider"></div>

        <h2 class="receipt-title">Official Payment Receipt</h2>

        <div class="meta-grid">
            <div class="meta-item">
                <div class="meta-label">Receipt Number</div>
                <div class="meta-value">${payment.referenceNumber}</div>
            </div>
            <div class="meta-item">
                <div class="meta-label">Payment Date</div>
                <div class="meta-value">${paymentDateStr}</div>
            </div>
            <div class="meta-item">
                <div class="meta-label">Player Name</div>
                <div class="meta-value">${player ? `${player.firstName} ${player.lastName}` : 'N/A'}</div>
            </div>
            <div class="meta-item">
                <div class="meta-label">Parent / Sponsor</div>
                <div class="meta-value">${parent ? `${parent.firstName} ${parent.lastName}` : 'N/A'}</div>
            </div>
            <div class="meta-item">
                <div class="meta-label">Session Phase</div>
                <div class="meta-value">${session ? session.name : 'N/A'} - ${term ? term.name : 'N/A'}</div>
            </div>
            <div class="meta-item">
                <div class="meta-label">Training Centre</div>
                <div class="meta-value">${centre ? centre.name : 'Owutu Centre'}</div>
            </div>
        </div>

        <h3 class="table-title">Payment Allocation Breakdown</h3>
        <table class="items-table">
            <thead>
                <tr class="table-header">
                    <th style="border-radius: 4px 0 0 4px;">Description</th>
                    <th style="text-align: right; border-radius: 0 4px 4px 0; width: 180px;">Amount Allocated</th>
                </tr>
            </thead>
            <tbody>
                ${allocationRowsHtml}
            </tbody>
        </table>

        <div class="total-box">
            <div class="total-card">
                <div class="total-label">Total Amount Paid</div>
                <div class="total-amount">${amountFormatted}</div>
            </div>
        </div>

        <div class="words-section">
            <div class="words-label">Amount in Words</div>
            <div class="words-value">${amountInWords}</div>
        </div>

        <div class="footer-section">
            <div class="footer-note">
                <strong>Pioneers Football Academy Seal</strong><br>
                Thank you for your payment. This receipt is generated electronically as a valid proof of payment for services rendered by Pioneers Football Academy.
            </div>
            <div class="signature-box">
                <div class="signature-line"></div>
                <div class="signature-title">Authorized Representative</div>
            </div>
        </div>
    </div>

</body>
</html>
        `;
        return html;
    }

    private mapToInvoiceResponse(invoice: Invoice) {
        const account = invoice.account;
        const player = account ? account.player : null;
        const termName = invoice.term ? `${invoice.term.session.name} - ${invoice.term.name}` : 'N/A';
        const totalAmount = parseFloat(invoice.totalAmount.toString());
        const grossAmount = invoice.grossAmount !== null && invoice.grossAmount !== undefined
            ? parseFloat(invoice.grossAmount.toString())
            : totalAmount;
        return {
            invoiceId: Number(invoice.id),
            playerId: player ? player.playerId : null,
            playerName: player ? `${player.firstName} ${player.lastName}` : 'Unknown',
            centreId: invoice.centre ? Number(invoice.centre.id) : null,
            centreCode: invoice.centre ? invoice.centre.code : null,
            centreName: invoice.centre ? invoice.centre.name : null,
            termDisplayName: termName,
            grossAmount,
            discountPercent: Number(invoice.discountPercent || 0),
            discountAmount: parseFloat((invoice.discountAmount || 0).toString()),
            adjustmentAmount: parseFloat((invoice.adjustmentAmount || 0).toString()),
            totalAmount,
            amountDue: parseFloat(invoice.amountDue.toString()),
            category: invoice.category,
            description: invoice.description,
            status: invoice.status,
            createdAt: invoice.createdAt,
            accountId: account ? Number(account.id) : null
        };
    }
}

export const billingService = new BillingService();
