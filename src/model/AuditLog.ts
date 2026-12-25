import { Entity, PrimaryGeneratedColumn, Column, Index, BeforeInsert } from 'typeorm';

export const AUDIT_STATUSES = ['SUCCESS', 'FAILURE'] as const;
export type AuditStatus = (typeof AUDIT_STATUSES)[number];

export const AUDIT_SEVERITIES = ['INFO', 'WARNING', 'CRITICAL'] as const;
export type AuditSeverity = (typeof AUDIT_SEVERITIES)[number];

export const AUDIT_MODULES = [
    'AUTH',
    'SECURITY',
    'STAFF',
    'PLAYERS',
    'PLAYER_CV',
    'PARENTS',
    'ONBOARDING',
    'CONSENT_FORMS',
    'FINANCE',
    'EXPENSES',
    'CALENDAR',
    'CENTRES',
    'ASSESSMENTS',
    'PHYSICAL_METRICS',
    'TRAINING',
    'ATTENDANCE',
    'MATCHES',
    'INFORMATION_HUB',
    'CAROUSEL',
    'TESTIMONIALS'
] as const;

export type AuditModule = (typeof AUDIT_MODULES)[number];

@Entity('audit_logs')
@Index('idx_audit_logs_created_at', ['createdAt'])
@Index('idx_audit_logs_actor_role_created', ['actorRole', 'createdAt'])
@Index('idx_audit_logs_module_action_created', ['module', 'action', 'createdAt'])
export class AuditLog {
    @PrimaryGeneratedColumn({ type: 'bigint' })
    id!: number;

    @Column({ name: 'actor_user_id', type: 'bigint', nullable: true })
    actorUserId?: number | null;

    @Column({ name: 'actor_username', type: 'varchar', length: 120, nullable: true })
    actorUsername?: string | null;

    @Column({ name: 'actor_role', type: 'varchar', length: 40, nullable: false, default: 'ANONYMOUS' })
    actorRole!: string;

    @Column({ name: 'actor_roles', type: 'jsonb', nullable: true })
    actorRoles?: string[] | null;

    @Column({ name: 'centre_id', type: 'bigint', nullable: true })
    centreId?: number | null;

    @Column({ name: 'module', type: 'varchar', length: 50, nullable: false })
    module!: string;

    @Column({ name: 'action', type: 'varchar', length: 80, nullable: false })
    action!: string;

    @Column({ name: 'target_type', type: 'varchar', length: 60, nullable: true })
    targetType?: string | null;

    @Column({ name: 'target_id', type: 'varchar', length: 120, nullable: true })
    targetId?: string | null;

    @Column({ name: 'target_label', type: 'varchar', length: 200, nullable: true })
    targetLabel?: string | null;

    @Column({ name: 'status', type: 'varchar', length: 20, nullable: false, default: 'SUCCESS' })
    status!: AuditStatus;

    @Column({ name: 'severity', type: 'varchar', length: 20, nullable: false, default: 'INFO' })
    severity!: AuditSeverity;

    @Column({ name: 'summary', type: 'text', nullable: false })
    summary!: string;

    @Column({ name: 'metadata', type: 'jsonb', nullable: true })
    metadata?: Record<string, any> | null;

    @Column({ name: 'http_method', type: 'varchar', length: 12, nullable: true })
    httpMethod?: string | null;

    @Column({ name: 'request_path', type: 'varchar', length: 300, nullable: true })
    requestPath?: string | null;

    @Column({ name: 'ip_address', type: 'varchar', length: 64, nullable: true })
    ipAddress?: string | null;

    @Column({ name: 'user_agent', type: 'varchar', length: 300, nullable: true })
    userAgent?: string | null;

    @Column({ name: 'created_at', type: 'timestamptz', nullable: false })
    createdAt!: Date;

    @BeforeInsert()
    onCreate() {
        if (!this.createdAt) {
            this.createdAt = new Date();
        }
    }
}
