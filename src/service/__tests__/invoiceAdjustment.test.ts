import {
    computeInvoiceFinancialState,
    computeProrationPreview,
    parseInitialTuitionAdjustmentFromRequest,
    resolveInvoiceAdjustmentInput
} from '../InvoiceAdjustmentUtils';
import { computeUpdatedTuitionInvoice } from '../PlayerDataService';

describe('Invoice adjustments and late-enrollment proration', () => {
    describe('computeInvoiceFinancialState', () => {
        test('marks invoice WAIVED when adjustment brings unpaid invoice to zero', () => {
            const state = computeInvoiceFinancialState({
                grossAmount: 35000,
                discountAmount: 0,
                adjustmentAmount: 35000,
                alreadyPaid: 0
            });

            expect(state).toEqual({
                grossAmount: 35000,
                discountAmount: 0,
                adjustmentAmount: 35000,
                totalAmount: 0,
                amountDue: 0,
                alreadyPaid: 0,
                status: 'WAIVED'
            });
        });

        test('marks invoice SETTLED when remaining balance after partial payment is waived', () => {
            const state = computeInvoiceFinancialState({
                grossAmount: 35000,
                discountAmount: 0,
                adjustmentAmount: 15000,
                alreadyPaid: 20000
            });

            expect(state.totalAmount).toBe(20000);
            expect(state.amountDue).toBe(0);
            expect(state.status).toBe('SETTLED');
        });

        test('composes standing account discount and one-off invoice adjustment cleanly', () => {
            // ₦35,000 gross - 20% standing discount (₦7,000) = ₦28,000 - ₦10,000 late enrollment adjustment = ₦18,000
            const state = computeInvoiceFinancialState({
                grossAmount: 35000,
                discountAmount: 7000,
                adjustmentAmount: 10000,
                alreadyPaid: 5000
            });

            expect(state.totalAmount).toBe(18000);
            expect(state.amountDue).toBe(13000);
            expect(state.status).toBe('PARTIALLY_PAID');
        });

        test('restores UNSETTLED status when a full waiver is reversed back to 0 adjustment', () => {
            const state = computeInvoiceFinancialState({
                grossAmount: 35000,
                discountAmount: 0,
                adjustmentAmount: 0,
                alreadyPaid: 0
            });

            expect(state.totalAmount).toBe(35000);
            expect(state.amountDue).toBe(35000);
            expect(state.status).toBe('UNSETTLED');
        });
    });

    describe('computeProrationPreview', () => {
        test('computes prorated fee mid-term with default 500 rounding', () => {
            // 100-day inclusive window: 2026-01-01 to 2026-04-10 (31 + 28 + 31 + 10 = 100 days)
            // Effective 2026-02-20 -> 50 days remaining -> 50% of 35,000 = 17,500
            const preview = computeProrationPreview({
                termStartDate: '2026-01-01',
                termEndDate: '2026-04-10',
                effectiveDate: '2026-02-20',
                grossAmount: 35000,
                discountAmount: 0,
                currentAdjustmentAmount: 0,
                currentTotalAmount: 35000,
                alreadyPaid: 0
            });

            expect(preview.totalDays).toBe(100);
            expect(preview.remainingDays).toBe(50);
            expect(preview.elapsedDays).toBe(50);
            expect(preview.remainingRatio).toBe(0.5);
            expect(preview.isLateEnrollment).toBe(true);
            expect(preview.suggestedTargetAmount).toBe(17500);
            expect(preview.suggestedAdjustmentAmount).toBe(17500);
            expect(preview.resultingAmountDue).toBe(17500);
            expect(preview.resultingStatus).toBe('UNSETTLED');
            expect(preview.termDatesMatchSessionBounds).toBe(false);
            expect(preview.warning).toBeNull();
        });

        test('returns zero reduction when effectiveDate is on or before termStartDate', () => {
            const preview = computeProrationPreview({
                termStartDate: '2026-01-10',
                termEndDate: '2026-04-10',
                effectiveDate: '2026-01-05',
                grossAmount: 35000,
                discountAmount: 0,
                currentAdjustmentAmount: 0,
                currentTotalAmount: 35000,
                alreadyPaid: 0
            });

            expect(preview.isLateEnrollment).toBe(false);
            expect(preview.suggestedAdjustmentAmount).toBe(0);
            expect(preview.suggestedTargetAmount).toBe(35000);
        });

        test('suggests full WAIVED status when effectiveDate is after termEndDate and nothing paid', () => {
            const preview = computeProrationPreview({
                termStartDate: '2026-01-01',
                termEndDate: '2026-03-31',
                effectiveDate: '2026-04-02',
                grossAmount: 35000,
                discountAmount: 0,
                currentAdjustmentAmount: 0,
                currentTotalAmount: 35000,
                alreadyPaid: 0
            });

            expect(preview.remainingDays).toBe(0);
            expect(preview.suggestedTargetAmount).toBe(0);
            expect(preview.suggestedAdjustmentAmount).toBe(35000);
            expect(preview.resultingStatus).toBe('WAIVED');
        });

        test('emits a warning when term dates still match full session bounds', () => {
            const preview = computeProrationPreview({
                termStartDate: '2026-01-01',
                termEndDate: '2026-12-31',
                effectiveDate: '2026-02-01',
                grossAmount: 35000,
                discountAmount: 0,
                currentAdjustmentAmount: 0,
                currentTotalAmount: 35000,
                alreadyPaid: 0,
                sessionStartDate: '2026-01-01',
                sessionEndDate: '2026-12-31'
            });

            expect(preview.termDatesMatchSessionBounds).toBe(true);
            expect(preview.warning).toContain('match the full session dates');
        });

        test('clamps suggestedTargetAmount to alreadyPaid so it never creates negative balance', () => {
            const preview = computeProrationPreview({
                termStartDate: '2026-01-01',
                termEndDate: '2026-04-10',
                effectiveDate: '2026-04-01', // 10 days left -> ~3500 target, but 20000 already paid
                grossAmount: 35000,
                discountAmount: 0,
                currentAdjustmentAmount: 0,
                currentTotalAmount: 35000,
                alreadyPaid: 20000
            });

            expect(preview.suggestedTargetAmount).toBe(20000);
            expect(preview.suggestedAdjustmentAmount).toBe(15000);
            expect(preview.resultingAmountDue).toBe(0);
            expect(preview.resultingStatus).toBe('SETTLED');
        });

        test('rejects invalid calendar dates', () => {
            expect(() =>
                computeProrationPreview({
                    termStartDate: '2026-02-31',
                    termEndDate: '2026-04-10',
                    effectiveDate: '2026-03-01',
                    grossAmount: 35000,
                    discountAmount: 0,
                    currentAdjustmentAmount: 0,
                    currentTotalAmount: 35000,
                    alreadyPaid: 0
                })
            ).toThrow();
        });
    });

    describe('resolveInvoiceAdjustmentInput', () => {
        const baseContext = {
            grossAmount: 35000,
            discountAmount: 0,
            currentAdjustmentAmount: 0,
            currentTotalAmount: 35000,
            currentAmountDue: 35000,
            currentStatus: 'UNSETTLED',
            alreadyPaid: 0,
            termStartDate: '2026-01-01',
            termEndDate: '2026-04-10'
        };

        test('resolves FIXED_AMOUNT, TARGET_AMOUNT, PERCENTAGE, FULL_WAIVER, and PRORATED modes', () => {
            const fixed = resolveInvoiceAdjustmentInput(
                { type: 'LATE_ENROLLMENT', calculationMode: 'FIXED_AMOUNT', amount: 12000, reason: 'Joined week 5' },
                baseContext
            );
            expect(fixed.amount).toBe(12000);
            expect(fixed.adjustmentType).toBe('LATE_ENROLLMENT');

            const target = resolveInvoiceAdjustmentInput(
                { type: 'LATE_ENROLLMENT', targetAmount: 20000, reason: 'Agreed mid-term fee' },
                baseContext
            );
            expect(target.calculationMode).toBe('TARGET_AMOUNT');
            expect(target.amount).toBe(15000);

            const percent = resolveInvoiceAdjustmentInput(
                { type: 'HARDSHIP', percent: 40, reason: 'Temporary family hardship' },
                baseContext
            );
            expect(percent.calculationMode).toBe('PERCENTAGE');
            expect(percent.amount).toBe(14000);

            const fullWaiver = resolveInvoiceAdjustmentInput(
                { waiveFull: true, reason: 'Trial phase full waiver' },
                baseContext
            );
            expect(fullWaiver.calculationMode).toBe('FULL_WAIVER');
            expect(fullWaiver.adjustmentType).toBe('FULL_WAIVER');
            expect(fullWaiver.amount).toBe(35000);

            const prorated = resolveInvoiceAdjustmentInput(
                { calculationMode: 'PRORATED', effectiveDate: '2026-02-20', reason: 'Joined halfway through term' },
                baseContext
            );
            expect(prorated.calculationMode).toBe('PRORATED');
            expect(prorated.adjustmentType).toBe('LATE_ENROLLMENT');
            expect(prorated.amount).toBe(17500);
            expect(prorated.metadata?.remainingDays).toBe(50);
        });

        test('rejects adjustments that exceed remaining reducible balance after payments', () => {
            expect(() =>
                resolveInvoiceAdjustmentInput(
                    { type: 'PARTIAL_WAIVER', amount: 20000, reason: 'Too large' },
                    {
                        ...baseContext,
                        currentAmountDue: 15000,
                        currentStatus: 'PARTIALLY_PAID',
                        alreadyPaid: 20000
                    }
                )
            ).toThrow(/exceeds the remaining reducible balance/i);
        });

        test('rejects adjustments on already WAIVED invoices and missing reasons', () => {
            expect(() =>
                resolveInvoiceAdjustmentInput(
                    { type: 'PARTIAL_WAIVER', amount: 5000, reason: 'Already waived' },
                    { ...baseContext, currentStatus: 'WAIVED', currentTotalAmount: 0, currentAmountDue: 0 }
                )
            ).toThrow(/already been fully waived/i);

            expect(() =>
                resolveInvoiceAdjustmentInput(
                    { type: 'LATE_ENROLLMENT', amount: 5000, reason: '  ' },
                    baseContext
                )
            ).toThrow(/reason/i);
        });
    });

    describe('parseInitialTuitionAdjustmentFromRequest', () => {
        test('parses JSON string, object, and boolean shorthand flags', () => {
            expect(
                parseInitialTuitionAdjustmentFromRequest({
                    initialTuitionAdjustment: JSON.stringify({
                        type: 'LATE_ENROLLMENT',
                        targetAmount: 20000,
                        reason: 'Late joiner'
                    })
                })
            ).toEqual({
                type: 'LATE_ENROLLMENT',
                targetAmount: 20000,
                reason: 'Late joiner'
            });

            expect(
                parseInitialTuitionAdjustmentFromRequest({
                    waiveCurrentTermTuition: 'true',
                    tuitionAdjustmentReason: 'Joining in final week'
                })
            ).toEqual({
                type: 'FULL_WAIVER',
                calculationMode: 'FULL_WAIVER',
                reason: 'Joining in final week'
            });

            expect(
                parseInitialTuitionAdjustmentFromRequest({
                    prorateCurrentTermTuition: true,
                    tuitionEffectiveDate: '2026-02-20'
                })
            ).toEqual({
                type: 'LATE_ENROLLMENT',
                calculationMode: 'PRORATED',
                effectiveDate: '2026-02-20',
                roundingIncrement: undefined,
                reason: 'Late mid-term enrollment proration'
            });

            expect(parseInitialTuitionAdjustmentFromRequest({ firstName: 'Tobi' })).toBeNull();
        });
    });

    describe('computeUpdatedTuitionInvoice coexistence with invoice adjustmentAmount', () => {
        test('preserves one-off invoice adjustment when standing player discount is updated', () => {
            // Gross 35,000, existing one-off late-enrollment adjustment of 10,000 (currently 25,000 due)
            // Now a 20% standing sibling discount (7,000) is applied -> net should be 35,000 - 7,000 - 10,000 = 18,000
            const updated = computeUpdatedTuitionInvoice(
                { grossAmount: 35000, adjustmentAmount: 10000, totalAmount: 25000, amountDue: 25000 },
                { discounted: true, percentDiscount: 20 }
            );

            expect(updated).toEqual({
                grossAmount: 35000,
                discountPercent: 20,
                discountAmount: 7000,
                totalAmount: 18000,
                amountDue: 18000,
                status: 'UNSETTLED'
            });
        });

        test('marks invoice WAIVED if standing discount + existing adjustment brings unpaid fee to zero', () => {
            const updated = computeUpdatedTuitionInvoice(
                { grossAmount: 35000, adjustmentAmount: 20000, totalAmount: 15000, amountDue: 15000 },
                { discounted: true, percentDiscount: 50 }
            );

            expect(updated.totalAmount).toBe(0);
            expect(updated.amountDue).toBe(0);
            expect(updated.status).toBe('WAIVED');
        });
    });
});
