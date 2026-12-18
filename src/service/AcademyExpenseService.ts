import { AppDataSource } from '../config/database';
import { AcademyExpense } from '../model/AcademyExpense';
import { Term } from '../model/Term';
import { Invoice } from '../model/Invoice';
import { Payment } from '../model/Payment';
import { centreService } from './CentreService';

export class AcademyExpenseService {
    async recordExpense(request: any, adminId: number) {
        const termRepository = AppDataSource.getRepository(Term);
        const expenseRepository = AppDataSource.getRepository(AcademyExpense);

        const term = await termRepository.findOne({ where: { id: parseInt(request.termId) }, relations: ['session'] });
        if (!term) {
            throw new Error('Target term context sequence not found.');
        }

        let centre = null;
        if (
            request.centreId !== undefined &&
            request.centreId !== null &&
            String(request.centreId).trim() !== '' &&
            String(request.centreId).toUpperCase() !== 'ACADEMY_WIDE'
        ) {
            centre = await centreService.resolveCentreOrDefault(request.centreId);
        }

        const expense = expenseRepository.create({
            title: request.title,
            description: request.description,
            amount: parseFloat(request.amount),
            category: request.category.toUpperCase(),
            expenseDate: request.expenseDate,
            receiptUrl: request.receiptUrl || undefined,
            term: term,
            centre: centre,
            recordedByAdminId: adminId,
            status: 'PENDING'
        });

        await expenseRepository.save(expense);
        return this.mapToResponse(expense);
    }

    async evaluateExpenseStatus(expenseId: number, targetStatus: string, reviewerAdminId: number) {
        const expenseRepository = AppDataSource.getRepository(AcademyExpense);
        const expense = await expenseRepository.findOne({ where: { id: expenseId }, relations: ['term', 'term.session', 'centre'] });
        if (!expense) {
            throw new Error('Expense record not found.');
        }

        if (!['APPROVED', 'REJECTED'].includes(targetStatus.toUpperCase())) {
            throw new Error('Invalid state processing context assigned.');
        }

        expense.status = targetStatus.toUpperCase();
        expense.approvedByAdminId = reviewerAdminId;

        await expenseRepository.save(expense);
        return this.mapToResponse(expense);
    }

    async fetchFilteredLedger(
        status: string | undefined,
        category: string | undefined,
        start: string | undefined,
        end: string | undefined,
        centreId?: string | number
    ) {
        const expenseRepository = AppDataSource.getRepository(AcademyExpense);
        const fromDate = start || '2000-01-01';
        const toDate = end || '2099-12-31';

        const queryBuilder = expenseRepository
            .createQueryBuilder('e')
            .leftJoinAndSelect('e.term', 'term')
            .leftJoinAndSelect('term.session', 'session')
            .leftJoinAndSelect('e.centre', 'centre')
            .where('e.expenseDate BETWEEN :fromDate AND :toDate', { fromDate, toDate });

        if (status && status.trim() !== '') {
            queryBuilder.andWhere('e.status = :status', { status: status.toUpperCase() });
        }
        if (category && category.trim() !== '') {
            queryBuilder.andWhere('e.category = :category', { category: category.toUpperCase() });
        }
        if (centreId !== undefined && centreId !== null && String(centreId).trim() !== '') {
            if (String(centreId).toUpperCase() === 'ACADEMY_WIDE') {
                queryBuilder.andWhere('e.centre_id IS NULL');
            } else {
                const parsedCentreId = Number(centreId);
                if (!isNaN(parsedCentreId)) {
                    queryBuilder.andWhere('centre.id = :centreId', { centreId: parsedCentreId });
                }
            }
        }

        queryBuilder.orderBy('e.expenseDate', 'DESC').addOrderBy('e.id', 'DESC');

        const expenses = await queryBuilder.getMany();
        return expenses.map((e) => this.mapToResponse(e));
    }

    async computeTermFinancialAudit(termId: number, centreId?: string | number) {
        const termRepository = AppDataSource.getRepository(Term);
        const expenseRepository = AppDataSource.getRepository(AcademyExpense);
        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const paymentRepository = AppDataSource.getRepository(Payment);

        const term = await termRepository.findOne({ where: { id: termId }, relations: ['session'] });
        if (!term) {
            throw new Error('Term index records missing.');
        }

        const isAcademyWideOnly = centreId !== undefined && String(centreId).toUpperCase() === 'ACADEMY_WIDE';
        const numericCentreId = !isAcademyWideOnly && centreId !== undefined && String(centreId).trim() !== '' ? Number(centreId) : undefined;

        let scopeLabel = 'All Centres (Consolidated)';
        if (isAcademyWideOnly) {
            scopeLabel = 'Academy-Wide / General Programs';
        } else if (numericCentreId !== undefined && !isNaN(numericCentreId)) {
            const centre = await centreService.getCentreById(numericCentreId);
            scopeLabel = centre.name;
        }

        const allExpenses = await expenseRepository.find({ where: { term: { id: termId } }, relations: ['centre'] });
        const expenses = allExpenses.filter((e) => {
            if (isAcademyWideOnly) return !e.centre;
            if (numericCentreId !== undefined && !isNaN(numericCentreId)) {
                return e.centre && Number(e.centre.id) === numericCentreId;
            }
            return true;
        });

        const totalExpenses = expenses
            .filter((e) => e.status === 'APPROVED')
            .reduce((sum, e) => sum + parseFloat(e.amount.toString()), 0);

        const allTermInvoices = await invoiceRepository.find({
            where: { term: { id: termId } },
            relations: ['centre']
        });
        const termInvoices = isAcademyWideOnly
            ? []
            : numericCentreId !== undefined && !isNaN(numericCentreId)
                ? allTermInvoices.filter((i) => Number(i.centre?.id) === numericCentreId)
                : allTermInvoices;

        const allTermPayments = await paymentRepository.find({
            where: { term: { id: termId } },
            relations: ['centre']
        });
        const termPayments = isAcademyWideOnly
            ? []
            : numericCentreId !== undefined && !isNaN(numericCentreId)
                ? allTermPayments.filter((p) => Number(p.centre?.id) === numericCentreId)
                : allTermPayments;

        const totalInvoiced = termInvoices.reduce((sum, i) => sum + parseFloat(i.totalAmount.toString()), 0);
        const totalCollected = termPayments.reduce((sum, p) => sum + parseFloat(p.amountPaid.toString()), 0);

        const breakdown: Record<string, number> = {};
        for (const e of expenses) {
            if (e.status === 'APPROVED') {
                const cat = e.category;
                const amt = parseFloat(e.amount.toString());
                breakdown[cat] = (breakdown[cat] || 0) + amt;
            }
        }

        return {
            termId: Number(term.id),
            termName: term.name,
            sessionName: term.session ? term.session.name : 'UNASSIGNED',
            centreId: numericCentreId ?? null,
            scopeLabel,
            totalInvoicedRevenue: totalInvoiced,
            totalCollectedRevenue: totalCollected,
            totalApprovedExpenses: totalExpenses,
            netProfitMargin: totalInvoiced - totalExpenses,
            netCashFlow: totalCollected - totalExpenses,
            breakdownByCategory: breakdown
        };
    }

    private mapToResponse(expense: AcademyExpense) {
        return {
            id: Number(expense.id),
            title: expense.title,
            description: expense.description || null,
            amount: parseFloat(expense.amount.toString()),
            category: expense.category,
            expenseDate: expense.expenseDate,
            status: expense.status,
            receiptUrl: expense.receiptUrl || null,
            termId: expense.term ? Number(expense.term.id) : null,
            termName: expense.term ? expense.term.name : 'N/A',
            sessionName: (expense.term && expense.term.session) ? expense.term.session.name : 'N/A',
            centreId: expense.centre ? Number(expense.centre.id) : null,
            centreCode: expense.centre ? expense.centre.code : null,
            centreName: expense.centre ? expense.centre.name : 'Academy-Wide / General',
            isAcademyWide: !expense.centre
        };
    }
}

export const academyExpenseService = new AcademyExpenseService();
