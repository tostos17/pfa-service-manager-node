import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    JoinColumn,
    RelationId,
    BeforeInsert,
    BeforeUpdate
} from 'typeorm';
import { Parent } from './Parent';
import { Centre } from './Centre';

export type TestimonialStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

@Entity('parent_testimonials')
export class ParentTestimonial {
    @PrimaryGeneratedColumn({ type: 'bigint' })
    id!: number;

    @ManyToOne(() => Parent, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'parent_id' })
    parent?: Parent | null;

    @RelationId((testimonial: ParentTestimonial) => testimonial.parent)
    parentId?: number | null;

    @ManyToOne(() => Centre, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'centre_id' })
    centre?: Centre | null;

    @RelationId((testimonial: ParentTestimonial) => testimonial.centre)
    centreId?: number | null;

    @Column({ name: 'author_name', length: 120, nullable: false })
    authorName!: string;

    @Column({ name: 'author_role', length: 120, nullable: true })
    authorRole?: string | null;

    @Column({ name: 'author_avatar_url', length: 1024, nullable: true })
    authorAvatarUrl?: string | null;

    @Column({ name: 'player_category', length: 40, nullable: true })
    playerCategory?: string | null;

    @Column({ length: 160, nullable: true })
    headline?: string | null;

    @Column({ type: 'text', nullable: false })
    content!: string;

    @Column({ type: 'smallint', default: 5 })
    rating!: number;

    @Column({ length: 20, default: 'PENDING' })
    status!: TestimonialStatus;

    @Column({ name: 'is_featured', type: 'boolean', default: false })
    isFeatured!: boolean;

    @Column({ name: 'is_active', type: 'boolean', default: true })
    isActive!: boolean;

    @Column({ name: 'display_order', type: 'int', default: 0 })
    displayOrder!: number;

    @Column({ name: 'consent_given', type: 'boolean', default: true })
    consentGiven!: boolean;

    @Column({ name: 'is_verified_parent', type: 'boolean', default: false })
    isVerifiedParent!: boolean;

    @Column({ name: 'moderation_note', length: 500, nullable: true })
    moderationNote?: string | null;

    @Column({ name: 'reviewed_by_user_id', type: 'bigint', nullable: true })
    reviewedByUserId?: number | null;

    @Column({ name: 'reviewed_at', type: 'timestamp with time zone', nullable: true })
    reviewedAt?: Date | null;

    @Column({ name: 'created_by_user_id', type: 'bigint', nullable: true })
    createdByUserId?: number | null;

    @Column({ name: 'created_at', type: 'timestamp with time zone', nullable: false })
    createdAt!: Date;

    @Column({ name: 'updated_at', type: 'timestamp with time zone', nullable: false })
    updatedAt!: Date;

    @BeforeInsert()
    onCreate() {
        const now = new Date();
        this.createdAt = now;
        this.updatedAt = now;
        if (this.rating === undefined || this.rating === null) this.rating = 5;
        if (!this.status) this.status = 'PENDING';
        if (this.isFeatured === undefined) this.isFeatured = false;
        if (this.isActive === undefined) this.isActive = true;
        if (this.displayOrder === undefined) this.displayOrder = 0;
        if (this.consentGiven === undefined) this.consentGiven = true;
        if (this.isVerifiedParent === undefined) this.isVerifiedParent = false;
    }

    @BeforeUpdate()
    onUpdate() {
        this.updatedAt = new Date();
    }
}
