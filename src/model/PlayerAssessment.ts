import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, BeforeInsert, BeforeUpdate } from 'typeorm';
import { Player } from './Player';
import { Centre } from './Centre';
import { Term } from './Term';
import { User } from './User';

@Entity('player_assessments')
export class PlayerAssessment {
    @PrimaryGeneratedColumn({ type: 'bigint' })
    id!: number;

    @ManyToOne(() => Player, { nullable: false, onDelete: 'CASCADE' })
    @JoinColumn({ name: 'player_id' })
    player!: Player;

    @ManyToOne(() => Centre, { nullable: false, onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'centre_id' })
    centre!: Centre;

    @ManyToOne(() => Term, { nullable: false, onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'term_id' })
    term!: Term;

    @Column({ name: 'category_name', length: 100, nullable: true })
    categoryName?: string | null;

    @Column({ name: 'assessment_date', type: 'date', nullable: false })
    assessmentDate!: string;

    @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'assessor_user_id' })
    assessorUser?: User | null;

    @Column({ name: 'assessor_name', length: 120, nullable: true })
    assessorName?: string | null;

    // TECHNIQUE (1-5)
    @Column({ name: 'ball_control', type: 'smallint', nullable: false })
    ballControl!: number;

    @Column({ name: 'passing', type: 'smallint', nullable: false })
    passing!: number;

    // INSIGHT (1-5)
    @Column({ name: 'scanning', type: 'smallint', nullable: false })
    scanning!: number;

    @Column({ name: 'decision', type: 'smallint', nullable: false })
    decision!: number;

    @Column({ name: 'positional_play', type: 'smallint', nullable: false })
    positionalPlay!: number;

    // SPEED (1-5)
    @Column({ name: 'sprint', type: 'smallint', nullable: false })
    sprint!: number;

    @Column({ name: 'agility', type: 'smallint', nullable: false })
    agility!: number;

    // Computed summaries
    @Column({ name: 'total_score', type: 'smallint', nullable: false })
    totalScore!: number;

    @Column({ name: 'overall_average', type: 'numeric', precision: 4, scale: 2, nullable: false })
    overallAverage!: number;

    @Column({ type: 'text', nullable: true })
    remarks?: string | null;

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
