import { Entity, PrimaryGeneratedColumn, Column, OneToMany, ManyToOne, JoinColumn } from 'typeorm';
import { TrainingAttendance } from './TrainingAttendance';
import { Centre } from './Centre';

@Entity('training_sessions')
export class TrainingSession {
    @PrimaryGeneratedColumn({ type: 'bigint' })
    id!: number;

    @Column({ nullable: false })
    theme!: string;

    @Column({ name: 'session_date', type: 'date', nullable: false })
    date!: string;

    @Column({ name: 'start_time', type: 'time', nullable: false })
    startTime!: string;

    @Column({ name: 'end_time', type: 'time', nullable: false })
    endTime!: string;

    @Column({ type: 'text', nullable: true })
    activities?: string;

    @Column({ length: 30, default: 'SCHEDULED' })
    status!: string; // SCHEDULED, COMPLETED, CANCELLED

    @Column({ length: 20, default: 'CENTRE' })
    scope!: 'CENTRE' | 'ALL_CENTRES';

    @ManyToOne(() => Centre, { nullable: true })
    @JoinColumn({ name: 'centre_id' })
    centre?: Centre | null;

    @Column({ length: 255, nullable: true })
    venue?: string | null;

    @OneToMany(() => TrainingAttendance, (attendance) => attendance.trainingSession, { cascade: true })
    attendanceLines!: TrainingAttendance[];
}
