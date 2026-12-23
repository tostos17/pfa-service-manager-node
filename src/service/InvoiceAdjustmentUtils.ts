import { AppError } from '../error/AppError';
import {
    INVOICE_ADJUSTMENT_TYPES,
    InvoiceAdjustmentCalculationMode,
    InvoiceAdjustmentType
} from '../model/InvoiceAdjustment';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const ALLOWED_NEW_ADJUSTMENT_TYPES: readonly InvoiceAdjustmentType[] = INVOICE_ADJUSTMENT_TYPES.filter(
    (t) => t !== 'REVERSAL'
);

export const roundCurrency = (value: number): number => {
    return Math.round((value + Number.EPSILON) * 100) / 100;
};

export const normalizeIsoDate = (raw: string | Date): string => {
    if (raw instanceof Date) {
        if (isNaN(raw.getTime())) {
            throw new AppError('Invalid date value provided.', 400, 'Bad Request');
        }
        return raw.toISOString().split('T')[0];
    }

    const trimmed = String(raw || '').trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
    if (!match) {
        throw new AppError(`Invalid date format "${raw}". Expected YYYY-MM-DD.`, 400, 'Bad Request');
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const utcDate = new Date(Date.UTC(year, month - 1, day));

    if (
        utcDate.getUTCFullYear() !== year ||
        utcDate.getUTCMonth() !== month - 1 ||
        utcDate.getUTCDate() !== day
    ) {
        throw new AppError(`Calendar date "${trimmed}" does not exist.`, 400, 'Bad Request');
    }

    return `${match[1]}-${match[2]}-${match[3]}`;
};

export const parseIsoDateToUtcMs = (raw: string | Date): number => {
    const normalized = normalizeIsoDate(raw);
    const [year, month, day] = normalized.split('-').map(Number);
    return Date.UTC(year, month - 1, day);
};

export interface InvoiceFinancialStateInput {
    grossAmount: number;
    discountAmount: number;
    adjustmentAmount: number;
    alreadyPaid: number;
}

export interface InvoiceFinancialState {
    grossAmount: number;
    discountAmount: number;
    adjustmentAmount: number;
    totalAmount: number;
    amountDue: number;
    alreadyPaid: number;
    status: 'UNSETTLED' | 'PARTIALLY_PAID' | 'SETTLED' | 'WAIVED';
}

export const computeInvoiceFinancialState = (input: InvoiceFinancialStateInput): InvoiceFinancialState => {
    const grossAmount = Math.max(0, roundCurrency(input.grossAmount));
    const discountAmount = Math.max(0, roundCurrency(input.discountAmount));
    const alreadyPaid = Math.max(0, roundCurrency(input.alreadyPaid));
    const baseAfterDiscount = Math.max(0, roundCurrency(grossAmount - discountAmount));
    const adjustmentAmount = Math.max(0, roundCurrency(input.adjustmentAmount));
    const totalAmount = Math.max(0, roundCurrency(baseAfterDiscount - adjustmentAmount));
    const amountDue = Math.max(0, roundCurrency(totalAmount - alreadyPaid));

    let status: InvoiceFinancialState['status'];
    if (totalAmount <= 0 && alreadyPaid <= 0 && adjustmentAmount > 0) {
        status = 'WAIVED';
    } else if (amountDue <= 0) {
        status = 'SETTLED';
    } else if (alreadyPaid > 0) {
        status = 'PARTIALLY_PAID';
    } else {
        status = 'UNSETTLED';
    }

    return {
        grossAmount,
        discountAmount,
        adjustmentAmount,
        totalAmount,
        amountDue,
        alreadyPaid,
        status
    };
};

export interface ProrationPreviewInput {
    termStartDate: string | Date;
    termEndDate: string | Date;
    effectiveDate?: string | Date;
    grossAmount: number;
    discountAmount: number;
    currentAdjustmentAmount: number;
    currentTotalAmount: number;
    alreadyPaid: number;
    roundingIncrement?: number;
    sessionStartDate?: string | Date | null;
    sessionEndDate?: string | Date | null;
}

export interface ProrationPreviewResult {
    termStartDate: string;
    termEndDate: string;
    effectiveDate: string;
    totalDays: number;
    elapsedDays: number;
    remainingDays: number;
    totalWeeks: number;
    remainingWeeks: number;
    remainingRatio: number;
    isLateEnrollment: boolean;
    grossAmount: number;
    discountAmount: number;
    currentAdjustmentAmount: number;
    currentTotalAmount: number;
    alreadyPaid: number;
    roundingIncrement: number;
    unroundedTargetAmount: number;
    suggestedTargetAmount: number;
    suggestedAdjustmentAmount: number;
    resultingAmountDue: number;
    resultingStatus: InvoiceFinancialState['status'];
    termDatesMatchSessionBounds: boolean;
    warning: string | null;
}

export const computeProrationPreview = (input: ProrationPreviewInput): ProrationPreviewResult => {
    const termStartDate = normalizeIsoDate(input.termStartDate);
    const termEndDate = normalizeIsoDate(input.termEndDate);
    const effectiveDate = normalizeIsoDate(input.effectiveDate || new Date());

    const startMs = parseIsoDateToUtcMs(termStartDate);
    const endMs = parseIsoDateToUtcMs(termEndDate);
    const effectiveMs = parseIsoDateToUtcMs(effectiveDate);

    if (endMs < startMs) {
        throw new AppError('Term end date cannot precede term start date.', 400, 'Bad Request');
    }

    const roundingIncrement =
        input.roundingIncrement !== undefined && input.roundingIncrement !== null
            ? Number(input.roundingIncrement)
            : 500;
    if (!Number.isFinite(roundingIncrement) || roundingIncrement < 0) {
        throw new AppError('roundingIncrement must be a non-negative number.', 400, 'Bad Request');
    }

    const totalDays = Math.floor((endMs - startMs) / MS_PER_DAY) + 1;
    const currentTotalAmount = Math.max(0, roundCurrency(input.currentTotalAmount));
    const alreadyPaid = Math.max(0, roundCurrency(input.alreadyPaid));
    const grossAmount = Math.max(0, roundCurrency(input.grossAmount));
    const discountAmount = Math.max(0, roundCurrency(input.discountAmount));
    const currentAdjustmentAmount = Math.max(0, roundCurrency(input.currentAdjustmentAmount));

    let elapsedDays: number;
    let remainingDays: number;
    let isLateEnrollment: boolean;
    let unroundedTargetAmount: number;
    let suggestedTargetAmount: number;

    if (effectiveMs <= startMs) {
        elapsedDays = 0;
        remainingDays = totalDays;
        isLateEnrollment = false;
        unroundedTargetAmount = currentTotalAmount;
        suggestedTargetAmount = currentTotalAmount;
    } else if (effectiveMs > endMs) {
        elapsedDays = totalDays;
        remainingDays = 0;
        isLateEnrollment = true;
        unroundedTargetAmount = 0;
        suggestedTargetAmount = roundCurrency(Math.min(currentTotalAmount, alreadyPaid));
    } else {
        remainingDays = Math.floor((endMs - effectiveMs) / MS_PER_DAY) + 1;
        elapsedDays = totalDays - remainingDays;
        isLateEnrollment = true;
        const ratio = remainingDays / totalDays;
        unroundedTargetAmount = roundCurrency(currentTotalAmount * ratio);
        const rounded =
            roundingIncrement > 1
                ? Math.round(unroundedTargetAmount / roundingIncrement) * roundingIncrement
                : unroundedTargetAmount;
        suggestedTargetAmount = roundCurrency(Math.max(alreadyPaid, Math.min(currentTotalAmount, rounded)));
    }

    const remainingRatio = Math.round((remainingDays / totalDays) * 10000) / 10000;
    const suggestedAdjustmentAmount = roundCurrency(Math.max(0, currentTotalAmount - suggestedTargetAmount));

    const projectedState = computeInvoiceFinancialState({
        grossAmount,
        discountAmount,
        adjustmentAmount: roundCurrency(currentAdjustmentAmount + suggestedAdjustmentAmount),
        alreadyPaid
    });

    const termDatesMatchSessionBounds = Boolean(
        input.sessionStartDate &&
            input.sessionEndDate &&
            normalizeIsoDate(input.sessionStartDate) === termStartDate &&
            normalizeIsoDate(input.sessionEndDate) === termEndDate
    );

    const warning = termDatesMatchSessionBounds
        ? 'Term start and end dates currently match the full session dates. Verify term dates before applying date-based proration.'
        : null;

    return {
        termStartDate,
        termEndDate,
        effectiveDate,
        totalDays,
        elapsedDays,
        remainingDays,
        totalWeeks: Math.round((totalDays / 7) * 10) / 10,
        remainingWeeks: Math.round((remainingDays / 7) * 10) / 10,
        remainingRatio,
        isLateEnrollment,
        grossAmount,
        discountAmount,
        currentAdjustmentAmount,
        currentTotalAmount,
        alreadyPaid,
        roundingIncrement,
        unroundedTargetAmount,
        suggestedTargetAmount,
        suggestedAdjustmentAmount,
        resultingAmountDue: projectedState.amountDue,
        resultingStatus: projectedState.status,
        termDatesMatchSessionBounds,
        warning
    };
};

export interface ApplyInvoiceAdjustmentInput {
    type?: string;
    adjustmentType?: string;
    calculationMode?: string;
    amount?: number | string;
    targetAmount?: number | string;
    percent?: number | string;
    waiveFull?: boolean | string;
    prorate?: boolean | string;
    effectiveDate?: string;
    roundingIncrement?: number | string;
    reason?: string;
}

export interface InvoiceAdjustmentContext {
    grossAmount: number;
    discountAmount: number;
    currentAdjustmentAmount: number;
    currentTotalAmount: number;
    currentAmountDue: number;
    currentStatus: string;
    alreadyPaid: number;
    termStartDate?: string | Date | null;
    termEndDate?: string | Date | null;
    sessionStartDate?: string | Date | null;
    sessionEndDate?: string | Date | null;
}

export interface ResolvedInvoiceAdjustment {
    adjustmentType: InvoiceAdjustmentType;
    calculationMode: Exclude<InvoiceAdjustmentCalculationMode, 'REVERSAL'>;
    amount: number;
    reason: string;
    metadata: Record<string, any> | null;
}

const isTruthyFlag = (value: unknown): boolean => {
    return value === true || String(value).trim().toLowerCase() === 'true';
};

export const resolveInvoiceAdjustmentInput = (
    input: ApplyInvoiceAdjustmentInput,
    context: InvoiceAdjustmentContext
): ResolvedInvoiceAdjustment => {
    if (!input || typeof input !== 'object') {
        throw new AppError('Adjustment payload is required.', 400, 'Bad Request');
    }

    const normalizedStatus = String(context.currentStatus || '').toUpperCase();
    if (normalizedStatus === 'WAIVED') {
        throw new AppError('Invoice has already been fully waived.', 400, 'Bad Request');
    }

    const currentTotalAmount = Math.max(0, roundCurrency(context.currentTotalAmount));
    const alreadyPaid = Math.max(0, roundCurrency(context.alreadyPaid));
    const maxReducible = roundCurrency(Math.max(0, currentTotalAmount - alreadyPaid));

    if (maxReducible <= 0) {
        throw new AppError(
            'Invoice has no remaining reducible balance because it is already fully covered by payments.',
            400,
            'Bad Request'
        );
    }

    const reason = String(input.reason || '').trim();
    if (reason.length < 3) {
        throw new AppError('A clear adjustment reason (at least 3 characters) is required.', 400, 'Bad Request');
    }

    const rawTypeInput = input.type ?? input.adjustmentType;
    const explicitMode = input.calculationMode ? String(input.calculationMode).trim().toUpperCase() : '';

    let calculationMode: Exclude<InvoiceAdjustmentCalculationMode, 'REVERSAL'>;
    if (explicitMode) {
        if (
            !['FIXED_AMOUNT', 'PERCENTAGE', 'TARGET_AMOUNT', 'PRORATED', 'FULL_WAIVER'].includes(explicitMode)
        ) {
            throw new AppError(
                `Invalid calculationMode "${input.calculationMode}". Allowed: FIXED_AMOUNT, PERCENTAGE, TARGET_AMOUNT, PRORATED, FULL_WAIVER.`,
                400,
                'Bad Request'
            );
        }
        calculationMode = explicitMode as Exclude<InvoiceAdjustmentCalculationMode, 'REVERSAL'>;
    } else if (isTruthyFlag(input.waiveFull) || String(rawTypeInput || '').trim().toUpperCase() === 'FULL_WAIVER') {
        calculationMode = 'FULL_WAIVER';
    } else if (isTruthyFlag(input.prorate)) {
        calculationMode = 'PRORATED';
    } else if (input.targetAmount !== undefined && input.targetAmount !== null && String(input.targetAmount).trim() !== '') {
        calculationMode = 'TARGET_AMOUNT';
    } else if (input.percent !== undefined && input.percent !== null && String(input.percent).trim() !== '') {
        calculationMode = 'PERCENTAGE';
    } else if (input.amount !== undefined && input.amount !== null && String(input.amount).trim() !== '') {
        calculationMode = 'FIXED_AMOUNT';
    } else {
        throw new AppError(
            'Specify a calculationMode (FIXED_AMOUNT, PERCENTAGE, TARGET_AMOUNT, PRORATED, or FULL_WAIVER) and its corresponding value.',
            400,
            'Bad Request'
        );
    }

    let adjustmentType: InvoiceAdjustmentType;
    if (rawTypeInput && String(rawTypeInput).trim() !== '') {
        const normalizedType = String(rawTypeInput).trim().toUpperCase() as InvoiceAdjustmentType;
        if (!ALLOWED_NEW_ADJUSTMENT_TYPES.includes(normalizedType)) {
            throw new AppError(
                `Invalid adjustment type "${rawTypeInput}". Allowed: ${ALLOWED_NEW_ADJUSTMENT_TYPES.join(', ')}.`,
                400,
                'Bad Request'
            );
        }
        adjustmentType = normalizedType;
    } else if (calculationMode === 'FULL_WAIVER') {
        adjustmentType = 'FULL_WAIVER';
    } else if (calculationMode === 'PRORATED') {
        adjustmentType = 'LATE_ENROLLMENT';
    } else {
        adjustmentType = 'PARTIAL_WAIVER';
    }

    let amount = 0;
    let metadata: Record<string, any> | null = null;

    switch (calculationMode) {
        case 'FIXED_AMOUNT': {
            const parsed = Number(input.amount);
            if (!Number.isFinite(parsed) || parsed <= 0) {
                throw new AppError('Adjustment amount must be a positive number.', 400, 'Bad Request');
            }
            amount = roundCurrency(parsed);
            metadata = { previousTotalAmount: currentTotalAmount };
            break;
        }
        case 'TARGET_AMOUNT': {
            const parsed = Number(input.targetAmount);
            if (!Number.isFinite(parsed) || parsed < 0) {
                throw new AppError('targetAmount must be a non-negative number.', 400, 'Bad Request');
            }
            const roundedTarget = roundCurrency(parsed);
            if (roundedTarget >= currentTotalAmount) {
                throw new AppError(
                    `targetAmount (${roundedTarget}) must be lower than the current payable total (${currentTotalAmount}).`,
                    400,
                    'Bad Request'
                );
            }
            if (roundedTarget < alreadyPaid) {
                throw new AppError(
                    `targetAmount (${roundedTarget}) cannot be lower than the amount already paid (${alreadyPaid}).`,
                    400,
                    'Bad Request'
                );
            }
            amount = roundCurrency(currentTotalAmount - roundedTarget);
            metadata = {
                previousTotalAmount: currentTotalAmount,
                targetAmount: roundedTarget
            };
            break;
        }
        case 'PERCENTAGE': {
            const parsed = Number(input.percent);
            if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100) {
                throw new AppError('Adjustment percent must be greater than 0 and at most 100.', 400, 'Bad Request');
            }
            const roundedPercent = roundCurrency(parsed);
            amount = roundCurrency(currentTotalAmount * (roundedPercent / 100));
            metadata = {
                percent: roundedPercent,
                appliedToAmount: currentTotalAmount
            };
            break;
        }
        case 'FULL_WAIVER': {
            amount = maxReducible;
            metadata = {
                previousTotalAmount: currentTotalAmount,
                alreadyPaid,
                waivedRemainingBalance: maxReducible
            };
            break;
        }
        case 'PRORATED': {
            if (!context.termStartDate || !context.termEndDate) {
                throw new AppError(
                    'Term start and end dates are required to compute a prorated adjustment.',
                    400,
                    'Bad Request'
                );
            }
            const roundingIncrement =
                input.roundingIncrement !== undefined &&
                input.roundingIncrement !== null &&
                String(input.roundingIncrement).trim() !== ''
                    ? Number(input.roundingIncrement)
                    : 500;
            const preview = computeProrationPreview({
                termStartDate: context.termStartDate,
                termEndDate: context.termEndDate,
                effectiveDate: input.effectiveDate,
                grossAmount: context.grossAmount,
                discountAmount: context.discountAmount,
                currentAdjustmentAmount: context.currentAdjustmentAmount,
                currentTotalAmount,
                alreadyPaid,
                roundingIncrement,
                sessionStartDate: context.sessionStartDate,
                sessionEndDate: context.sessionEndDate
            });

            if (preview.suggestedAdjustmentAmount <= 0) {
                throw new AppError(
                    'Proration did not produce a positive reduction for the selected effective date.',
                    400,
                    'Bad Request'
                );
            }

            amount = preview.suggestedAdjustmentAmount;
            metadata = {
                termStartDate: preview.termStartDate,
                termEndDate: preview.termEndDate,
                effectiveDate: preview.effectiveDate,
                totalDays: preview.totalDays,
                elapsedDays: preview.elapsedDays,
                remainingDays: preview.remainingDays,
                remainingRatio: preview.remainingRatio,
                roundingIncrement: preview.roundingIncrement,
                unroundedTargetAmount: preview.unroundedTargetAmount,
                suggestedTargetAmount: preview.suggestedTargetAmount,
                termDatesMatchSessionBounds: preview.termDatesMatchSessionBounds
            };
            break;
        }
    }

    if (amount <= 0) {
        throw new AppError('Computed adjustment amount must be greater than zero.', 400, 'Bad Request');
    }

    if (amount > maxReducible) {
        throw new AppError(
            `Adjustment amount (${amount}) exceeds the remaining reducible balance (${maxReducible}) after accounting for existing payments (${alreadyPaid}).`,
            400,
            'Bad Request'
        );
    }

    return {
        adjustmentType,
        calculationMode,
        amount,
        reason,
        metadata
    };
};

export const parseInitialTuitionAdjustmentFromRequest = (
    requestBody: any
): ApplyInvoiceAdjustmentInput | null => {
    if (!requestBody || typeof requestBody !== 'object') {
        return null;
    }

    const raw = requestBody.initialTuitionAdjustment;
    if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
        if (typeof raw === 'string') {
            try {
                const parsed = JSON.parse(raw);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    throw new AppError('initialTuitionAdjustment must be a valid JSON object.', 400, 'Bad Request');
                }
                return parsed as ApplyInvoiceAdjustmentInput;
            } catch (err) {
                if (err instanceof AppError) throw err;
                throw new AppError('initialTuitionAdjustment must be valid JSON.', 400, 'Bad Request');
            }
        }
        if (typeof raw === 'object' && !Array.isArray(raw)) {
            return raw as ApplyInvoiceAdjustmentInput;
        }
        throw new AppError('initialTuitionAdjustment must be an object.', 400, 'Bad Request');
    }

    if (isTruthyFlag(requestBody.waiveCurrentTermTuition)) {
        return {
            type: 'FULL_WAIVER',
            calculationMode: 'FULL_WAIVER',
            reason:
                String(requestBody.tuitionAdjustmentReason || '').trim() ||
                'Current term tuition waived upon registration'
        };
    }

    if (isTruthyFlag(requestBody.prorateCurrentTermTuition)) {
        return {
            type: 'LATE_ENROLLMENT',
            calculationMode: 'PRORATED',
            effectiveDate: requestBody.tuitionEffectiveDate || undefined,
            roundingIncrement: requestBody.tuitionRoundingIncrement,
            reason:
                String(requestBody.tuitionAdjustmentReason || '').trim() ||
                'Late mid-term enrollment proration'
        };
    }

    return null;
};
