import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, OneToMany, JoinColumn, BeforeInsert } from 'typeorm';
import { Account } from './Account';
import { Term } from './Term';
import { Centre } from './Centre';
import { InvoiceAdjustment } from './InvoiceAdjustment';

@Entity('invoices')
export class Invoice {
    @PrimaryGeneratedColumn({ type: 'bigint' })
    id!: number;

    @ManyToOne(() => Account, { nullable: false })
    @JoinColumn({ name: 'account_player_id' })
    account!: Account;

    @ManyToOne(() => Term, { nullable: false })
    @JoinColumn({ name: 'term_id' })
    term!: Term;

    @ManyToOne(() => Centre, { nullable: false })
    @JoinColumn({ name: 'centre_id' })
    centre!: Centre;

    @Column({ name: 'gross_amount', type: 'numeric', precision: 12, scale: 2, nullable: true })
    grossAmount?: number | null;

    @Column({ name: 'discount_percent', type: 'double precision', default: 0.0 })
    discountPercent!: number;

    @Column({ name: 'discount_amount', type: 'numeric', precision: 12, scale: 2, default: 0.0 })
    discountAmount!: number;

    @Column({ name: 'adjustment_amount', type: 'numeric', precision: 12, scale: 2, default: 0.0 })
    adjustmentAmount!: number;

    @Column({ name: 'total_amount', type: 'numeric', precision: 12, scale: 2, nullable: false })
    totalAmount!: number;

    @Column({ name: 'amount_due', type: 'numeric', precision: 12, scale: 2, nullable: false })
    amountDue!: number;

    @Column({ length: 50, nullable: false })
    category!: string;

    @Column({ type: 'text', nullable: true })
    description?: string;

    @Column({ length: 30, default: 'UNSETTLED' })
    status!: string; // UNSETTLED, PARTIALLY_PAID, SETTLED, WAIVED

    @OneToMany(() => InvoiceAdjustment, (adjustment) => adjustment.invoice)
    adjustments?: InvoiceAdjustment[];

    @Column({ name: 'created_at', type: 'timestamp', nullable: false })
    createdAt!: Date;

    @BeforeInsert()
    onCreate() {
        this.createdAt = new Date();
    }
}
