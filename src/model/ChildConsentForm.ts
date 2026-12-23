import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    OneToOne,
    ManyToOne,
    JoinColumn,
    RelationId,
    BeforeInsert,
    BeforeUpdate
} from 'typeorm';
import { Player } from './Player';
import { Parent } from './Parent';
import { Centre } from './Centre';

@Entity('child_consent_forms')
export class ChildConsentForm {
    @PrimaryGeneratedColumn({ type: 'bigint' })
    id!: number;

    @Column({ name: 'reference_number', length: 50, unique: true, nullable: false })
    referenceNumber!: string;

    @OneToOne(() => Player, { nullable: false, onDelete: 'CASCADE' })
    @JoinColumn({ name: 'player_id' })
    player!: Player;

    @RelationId((form: ChildConsentForm) => form.player)
    playerDbId?: number;

    @ManyToOne(() => Parent, { nullable: false, onDelete: 'CASCADE' })
    @JoinColumn({ name: 'parent_id' })
    parent!: Parent;

    @RelationId((form: ChildConsentForm) => form.parent)
    parentId?: number;

    @ManyToOne(() => Centre, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'centre_id' })
    centre?: Centre | null;

    @RelationId((form: ChildConsentForm) => form.centre)
    centreId?: number | null;

    @Column({ name: 'consent_statement', type: 'text', nullable: false })
    consentStatement!: string;

    @Column({ name: 'media_consent', type: 'boolean', nullable: true })
    mediaConsent?: boolean | null;

    @Column({ name: 'generated_at', type: 'timestamp with time zone', nullable: false })
    generatedAt!: Date;

    @Column({ name: 'updated_at', type: 'timestamp with time zone', nullable: false })
    updatedAt!: Date;

    @BeforeInsert()
    onCreate() {
        const now = new Date();
        if (!this.generatedAt) {
            this.generatedAt = now;
        }
        this.updatedAt = now;
    }

    @BeforeUpdate()
    onUpdate() {
        this.updatedAt = new Date();
    }
}
