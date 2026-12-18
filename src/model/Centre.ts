import { Entity, PrimaryGeneratedColumn, Column, BeforeInsert } from 'typeorm';

@Entity('centres')
export class Centre {
    @PrimaryGeneratedColumn({ type: 'bigint' })
    id!: number;

    @Column({ length: 20, unique: true, nullable: false })
    code!: string;

    @Column({ length: 100, unique: true, nullable: false })
    name!: string;

    @Column({ type: 'text', nullable: true })
    address?: string;

    @Column({ length: 30, nullable: true })
    phone?: string;

    @Column({ name: 'default_tuition_fee', type: 'numeric', precision: 12, scale: 2, default: 35000.00 })
    defaultTuitionFee!: number;

    @Column({ name: 'is_active', default: true })
    isActive!: boolean;

    @Column({ name: 'created_at', type: 'timestamp', nullable: false })
    createdAt!: Date;

    @BeforeInsert()
    onCreate() {
        if (!this.createdAt) {
            this.createdAt = new Date();
        }
    }
}
