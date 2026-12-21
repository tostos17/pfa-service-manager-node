import { Entity, PrimaryColumn, Column } from 'typeorm';

@Entity('analytics_daily_visitors')
export class AnalyticsDailyVisitor {
    @PrimaryColumn({ name: 'visit_date', type: 'date' })
    visitDate!: string;

    @PrimaryColumn({ name: 'visitor_key', length: 64 })
    visitorKey!: string;

    @Column({ name: 'is_authenticated', type: 'boolean', default: false })
    isAuthenticated!: boolean;

    @Column({ name: 'user_role', length: 32, nullable: true })
    userRole?: string | null;

    @Column({ name: 'device_type', length: 16, default: 'DESKTOP' })
    deviceType!: string;

    @Column({ name: 'referrer_host', length: 120, nullable: true })
    referrerHost?: string | null;

    @Column({ name: 'created_at', type: 'timestamp with time zone', default: () => 'CURRENT_TIMESTAMP' })
    createdAt!: Date;
}
