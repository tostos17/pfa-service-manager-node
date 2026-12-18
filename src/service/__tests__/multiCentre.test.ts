import { FinancialAuditService } from '../FinancialAuditService';
import { isCrossCentreRole } from '../../middleware/auth';
import { Account } from '../../model/Account';

describe('Multi-Centre Business Logic', () => {
    describe('Per-Centre Tuition Calculation', () => {
        const auditService = new FinancialAuditService();

        it('charges full Owutu Centre tuition (35,000) when not discounted', () => {
            const acc = { discounted: false, percentDiscount: 0 } as Account;
            expect(auditService.calculateInvoiceAmount(acc, 35000)).toBe(35000);
        });

        it('charges full Agbede Centre tuition (20,000) when not discounted', () => {
            const acc = { discounted: false, percentDiscount: 0 } as Account;
            expect(auditService.calculateInvoiceAmount(acc, 20000)).toBe(20000);
        });

        it('applies percentage discount against each centre base fee accurately', () => {
            const acc = { discounted: true, percentDiscount: 15 } as Account;
            expect(auditService.calculateInvoiceAmount(acc, 35000)).toBe(29750);
            expect(auditService.calculateInvoiceAmount(acc, 20000)).toBe(17000);
        });
    });

    describe('Cross-Centre Role Access Control', () => {
        it('grants cross-centre access to ADMIN and DIRECTOR roles', () => {
            expect(isCrossCentreRole(['ROLE_ADMIN'])).toBe(true);
            expect(isCrossCentreRole(['ADMIN'])).toBe(true);
            expect(isCrossCentreRole(['ROLE_DIRECTOR'])).toBe(true);
            expect(isCrossCentreRole(['DIRECTOR'])).toBe(true);
        });

        it('restricts COACH, PARENT, and PLAYER from cross-centre access', () => {
            expect(isCrossCentreRole(['ROLE_COACH'])).toBe(false);
            expect(isCrossCentreRole(['COACH'])).toBe(false);
            expect(isCrossCentreRole(['ROLE_PARENT'])).toBe(false);
            expect(isCrossCentreRole(['ROLE_PLAYER'])).toBe(false);
            expect(isCrossCentreRole([])).toBe(false);
        });
    });
});
