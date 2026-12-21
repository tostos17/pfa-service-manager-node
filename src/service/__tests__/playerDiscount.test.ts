import { normalizeDiscountInput, computeUpdatedTuitionInvoice } from '../PlayerDataService';

describe('Player tuition discount updates', () => {
    describe('normalizeDiscountInput', () => {
        test('normalizes disabled discount to 0%', () => {
            expect(normalizeDiscountInput(false, 25)).toEqual({ discounted: false, percentDiscount: 0 });
            expect(normalizeDiscountInput('false', 50)).toEqual({ discounted: false, percentDiscount: 0 });
        });

        test('normalizes enabled 0% discount to non-discounted', () => {
            expect(normalizeDiscountInput(true, 0)).toEqual({ discounted: false, percentDiscount: 0 });
        });

        test('accepts valid percentage values including decimals and 100%', () => {
            expect(normalizeDiscountInput(true, 15)).toEqual({ discounted: true, percentDiscount: 15 });
            expect(normalizeDiscountInput('true', '12.5')).toEqual({ discounted: true, percentDiscount: 12.5 });
            expect(normalizeDiscountInput(true, 100)).toEqual({ discounted: true, percentDiscount: 100 });
        });

        test('rejects invalid percentages outside 0-100', () => {
            expect(() => normalizeDiscountInput(true, -5)).toThrow();
            expect(() => normalizeDiscountInput(true, 105)).toThrow();
            expect(() => normalizeDiscountInput(true, 'abc')).toThrow();
        });
    });

    describe('computeUpdatedTuitionInvoice', () => {
        test('recalculates an unsettled tuition invoice when a new discount is applied', () => {
            const updated = computeUpdatedTuitionInvoice(
                { grossAmount: 35000, totalAmount: 35000, amountDue: 35000 },
                { discounted: true, percentDiscount: 20 }
            );
            expect(updated).toEqual({
                grossAmount: 35000,
                discountPercent: 20,
                discountAmount: 7000,
                totalAmount: 28000,
                amountDue: 28000,
                status: 'UNSETTLED'
            });
        });

        test('preserves already-paid amount on partially paid invoice and updates status', () => {
            const updated = computeUpdatedTuitionInvoice(
                { grossAmount: 35000, totalAmount: 35000, amountDue: 20000 }, // 15,000 already paid
                { discounted: true, percentDiscount: 20 } // new net = 28,000 -> due = 13,000
            );
            expect(updated).toEqual({
                grossAmount: 35000,
                discountPercent: 20,
                discountAmount: 7000,
                totalAmount: 28000,
                amountDue: 13000,
                status: 'PARTIALLY_PAID'
            });
        });

        test('marks invoice SETTLED if new discounted net is fully covered by previous payments or 100% scholarship', () => {
            const scholarship = computeUpdatedTuitionInvoice(
                { grossAmount: 20000, totalAmount: 20000, amountDue: 20000 },
                { discounted: true, percentDiscount: 100 }
            );
            expect(scholarship.totalAmount).toBe(0);
            expect(scholarship.amountDue).toBe(0);
            expect(scholarship.status).toBe('SETTLED');

            const overCovered = computeUpdatedTuitionInvoice(
                { grossAmount: 35000, totalAmount: 35000, amountDue: 10000 }, // 25,000 paid
                { discounted: true, percentDiscount: 50 } // new net = 17,500 <= 25,000 paid
            );
            expect(overCovered.amountDue).toBe(0);
            expect(overCovered.status).toBe('SETTLED');
        });

        test('removes discount and restores full tuition amount on unsettled invoice', () => {
            const restored = computeUpdatedTuitionInvoice(
                { grossAmount: 35000, totalAmount: 28000, amountDue: 28000 },
                { discounted: false, percentDiscount: 0 }
            );
            expect(restored).toEqual({
                grossAmount: 35000,
                discountPercent: 0,
                discountAmount: 0,
                totalAmount: 35000,
                amountDue: 35000,
                status: 'UNSETTLED'
            });
        });
    });
});
