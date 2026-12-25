import { Entity, PrimaryGeneratedColumn, Column, OneToOne, JoinColumn, ManyToOne, BeforeInsert, BeforeUpdate } from 'typeorm';
import { Player } from './Player';
import { User } from './User';

export const PLAYER_CV_THEMES = ['CLASSIC_NAVY', 'CRIMSON_ELITE', 'SLATE_MINIMAL'] as const;
export type PlayerCvTheme = (typeof PLAYER_CV_THEMES)[number];

export interface PlayerCvAchievement {
    title: string;
    year: string;
    competition?: string | null;
    notes?: string | null;
}

export interface PlayerCvPreviousClub {
    clubName: string;
    startMonthYear: string;
    endMonthYear?: string | null;
    role?: string | null;
}

export interface PlayerCvEducation {
    institution: string;
    level?: string | null;
    period?: string | null;
}

export interface PlayerCvHighlightVideo {
    title: string;
    url: string;
}

export interface PlayerCvSectionConfig {
    showPhoto: boolean;
    showPersonalContact: boolean;
    showPhysicalMetrics: boolean;
    showAssessments: boolean;
    showTrainingAttendance: boolean;
    showDiscipline: boolean;
    showAchievements: boolean;
    showPreviousClubs: boolean;
    showEducation: boolean;
    showHighlightVideos: boolean;
    showCoachEndorsement: boolean;
}

export const DEFAULT_PLAYER_CV_SECTION_CONFIG: PlayerCvSectionConfig = {
    showPhoto: true,
    showPersonalContact: false,
    showPhysicalMetrics: true,
    showAssessments: true,
    showTrainingAttendance: true,
    showDiscipline: true,
    showAchievements: true,
    showPreviousClubs: true,
    showEducation: true,
    showHighlightVideos: true,
    showCoachEndorsement: true
};

@Entity('player_cvs')
export class PlayerCv {
    @PrimaryGeneratedColumn({ type: 'bigint' })
    id!: number;

    @OneToOne(() => Player, { nullable: false, onDelete: 'CASCADE' })
    @JoinColumn({ name: 'player_id' })
    player!: Player;

    @Column({ name: 'player_id', type: 'bigint', unique: true, nullable: false })
    playerDbId!: number;

    @Column({ name: 'reference_code', type: 'varchar', length: 40, unique: true, nullable: false })
    referenceCode!: string;

    @Column({ name: 'cv_photo_url', type: 'varchar', length: 500, nullable: true })
    cvPhotoUrl?: string | null;

    @Column({ name: 'joined_date_override', type: 'varchar', length: 7, nullable: true })
    joinedDateOverride?: string | null;

    @Column({ name: 'headline', type: 'varchar', length: 160, nullable: true })
    headline?: string | null;

    @Column({ name: 'secondary_positions', type: 'jsonb', nullable: false, default: () => "'[]'::jsonb" })
    secondaryPositions!: string[];

    @Column({ name: 'playing_style', type: 'text', nullable: true })
    playingStyle?: string | null;

    @Column({ name: 'coach_endorsement', type: 'text', nullable: true })
    coachEndorsement?: string | null;

    @Column({ name: 'key_strengths', type: 'jsonb', nullable: false, default: () => "'[]'::jsonb" })
    keyStrengths!: string[];

    @Column({ name: 'achievements', type: 'jsonb', nullable: false, default: () => "'[]'::jsonb" })
    achievements!: PlayerCvAchievement[];

    @Column({ name: 'previous_clubs', type: 'jsonb', nullable: false, default: () => "'[]'::jsonb" })
    previousClubs!: PlayerCvPreviousClub[];

    @Column({ name: 'education', type: 'jsonb', nullable: false, default: () => "'[]'::jsonb" })
    education!: PlayerCvEducation[];

    @Column({ name: 'highlight_videos', type: 'jsonb', nullable: false, default: () => "'[]'::jsonb" })
    highlightVideos!: PlayerCvHighlightVideo[];

    @Column({ name: 'legacy_caps', type: 'integer', nullable: false, default: 0 })
    legacyCaps!: number;

    @Column({ name: 'legacy_goals', type: 'integer', nullable: false, default: 0 })
    legacyGoals!: number;

    @Column({ name: 'legacy_assists', type: 'integer', nullable: false, default: 0 })
    legacyAssists!: number;

    @Column({ name: 'section_config', type: 'jsonb', nullable: false, default: () => "'{}'::jsonb" })
    sectionConfig!: Partial<PlayerCvSectionConfig>;

    @Column({ name: 'template_theme', type: 'varchar', length: 30, nullable: false, default: 'CLASSIC_NAVY' })
    templateTheme!: PlayerCvTheme;

    @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'updated_by_user_id' })
    updatedByUser?: User | null;

    @Column({ name: 'updated_by_user_id', type: 'bigint', nullable: true })
    updatedByUserId?: number | null;

    @Column({ name: 'created_at', type: 'timestamptz', nullable: false })
    createdAt!: Date;

    @Column({ name: 'updated_at', type: 'timestamptz', nullable: false })
    updatedAt!: Date;

    @BeforeInsert()
    onCreate() {
        const now = new Date();
        if (!this.createdAt) this.createdAt = now;
        this.updatedAt = now;
    }

    @BeforeUpdate()
    onUpdate() {
        this.updatedAt = new Date();
    }
}
