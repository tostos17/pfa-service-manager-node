import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, BeforeInsert, BeforeUpdate } from 'typeorm';
import { Player } from './Player';
import { Centre } from './Centre';
import { User } from './User';

@Entity('player_physical_records')
export class PlayerPhysicalRecord {
    @PrimaryGeneratedColumn({ type: 'bigint' })
    id!: number;

    @ManyToOne(() => Player, { nullable: false, onDelete: 'CASCADE' })
    @JoinColumn({ name: 'player_id' })
    player!: Player;

    @ManyToOne(() => Centre, { nullable: false, onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'centre_id' })
    centre!: Centre;

    @Column({ name: 'recorded_date', type: 'date', nullable: false })
    recordedDate!: string;

    @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'recorded_by_user_id' })
    recordedByUser?: User | null;

    @Column({ name: 'recorded_by_name', length: 120, nullable: true })
    recordedByName?: string | null;

    @Column({ name: 'weight_kg', type: 'numeric', precision: 6, scale: 2, nullable: true })
    weightKg?: number | null;

    @Column({ name: 'height_cm', type: 'numeric', precision: 6, scale: 2, nullable: true })
    heightCm?: number | null;

    @Column({ name: 'speed_kmh', type: 'numeric', precision: 6, scale: 2, nullable: true })
    speedKmh?: number | null;

    @Column({ type: 'text', nullable: true })
    notes?: string | null;

    @Column({ name: 'created_at', type: 'timestamp', nullable: false })
    createdAt!: Date;

    @Column({ name: 'updated_at', type: 'timestamp', nullable: false })
    updatedAt!: Date;

    @BeforeInsert()
    onCreate() {
        const now = new Date();
        this.createdAt = now;
        this.updatedAt = now;
    }

    @BeforeUpdate()
    onUpdate() {
        this.updatedAt = new Date();
    }
}
