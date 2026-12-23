import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, BeforeInsert } from 'typeorm';
import { Invoice } from './Invoice';
import { User } from './User';

export const INVOICE_ADJUSTMENT_TYPES = [
    'LATE_ENROLLMENT',
    'PARTIAL_WAIVER',
    'FULL_WAIVER',
    'MEDICAL_LEAVE',
    'HARDSHIP',
    'BILLING_CORRECTION',
    'REVERSAL',
    'OTHER'
] as const;

export type InvoiceAdjustmentType = (typeof INVOICE_ADJUSTMENT_TYPES)[number];

export const INVOICE_ADJUSTMENT_CALCULATION_MODES = [
    'FIXED_AMOUNT',
    'PERCENTAGE',
    'TARGET_AMOUNT',
    'PRORATED',
    'FULL_WAIVER',
    'REVERSAL'
] as const;

export type InvoiceAdjustmentCalculationMode = (typeof INVOICE_ADJUSTMENT_CALCULATION_MODES)[number];

@Entity('invoice_adjustments')
export class InvoiceAdjustment {
    @PrimaryGeneratedColumn({ type: 'bigint' })
    id!: number;

    @ManyToOne(() => Invoice, (invoice) => invoice.adjustments, { nullable: false, onDelete: 'CASCADE' })
    @JoinColumn({ name: 'invoice_id' })
    invoice!: Invoice;

    @Column({ name: 'adjustment_type', length: 40, nullable: false })
    adjustmentType!: InvoiceAdjustmentType;

    @Column({ name: 'calculation_mode', length: 30, nullable: false })
    calculationMode!: InvoiceAdjustmentCalculationMode;

    /**
     * Positive amount reduces the invoice totalAmount/amountDue;
     * negative amount reverses a prior reduction.
     */
    @Column({ type: 'numeric', precision: 12, scale: 2, nullable: false })
    amount!: number;

    @Column({ type: 'text', nullable: false })
    reason!: string;

    @Column({ type: 'jsonb', nullable: true })
    metadata?: Record<string, any> | null;

    @Column({ name: 'reversed_adjustment_id', type: 'bigint', nullable: true })
    reversedAdjustmentId?: number | null;

    @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'applied_by_user_id' })
    appliedByUser?: User | null;

    @Column({ name: 'applied_by_user_id', type: 'bigint', nullable: true })
    appliedByUserId?: number | null;

    @Column({ name: 'applied_by_username', length: 100, nullable: true })
    appliedByUsername?: string | null;

    @Column({ name: 'created_at', type: 'timestamptz', nullable: false })
    createdAt!: Date;

    @BeforeInsert()
    onCreate() {
        if (!this.createdAt) {
            this.createdAt = new Date();
        }
    }
}
