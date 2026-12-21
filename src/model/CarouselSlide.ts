import { Entity, PrimaryGeneratedColumn, Column, BeforeInsert, BeforeUpdate } from 'typeorm';

@Entity('carousel_slides')
export class CarouselSlide {
    @PrimaryGeneratedColumn({ type: 'bigint' })
    id!: number;

    @Column({ name: 'image_url', length: 1024, nullable: false })
    imageUrl!: string;

    @Column({ length: 180, nullable: true })
    title?: string | null;

    @Column({ length: 400, nullable: true })
    subtitle?: string | null;

    @Column({ length: 50, nullable: true })
    tag?: string | null;

    @Column({ name: 'link_url', length: 512, nullable: true })
    linkUrl?: string | null;

    @Column({ name: 'link_label', length: 80, nullable: true })
    linkLabel?: string | null;

    @Column({ name: 'display_order', type: 'int', default: 0 })
    displayOrder!: number;

    @Column({ name: 'is_active', type: 'boolean', default: true })
    isActive!: boolean;

    @Column({ name: 'start_at', type: 'timestamp with time zone', nullable: true })
    startAt?: Date | null;

    @Column({ name: 'end_at', type: 'timestamp with time zone', nullable: true })
    endAt?: Date | null;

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
        if (this.isActive === undefined) this.isActive = true;
        if (this.displayOrder === undefined) this.displayOrder = 0;
    }

    @BeforeUpdate()
    onUpdate() {
        this.updatedAt = new Date();
    }
}
