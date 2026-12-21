import { Entity, PrimaryColumn, Column } from 'typeorm';

@Entity('analytics_daily_metrics')
export class AnalyticsDailyMetric {
    @PrimaryColumn({ name: 'stat_date', type: 'date' })
    statDate!: string;

    @PrimaryColumn({ name: 'metric_type', length: 32 })
    metricType!: string;

    @PrimaryColumn({ name: 'metric_key', length: 160 })
    metricKey!: string;

    @Column({ name: 'hit_count', type: 'int', default: 0 })
    hitCount!: number;

    @Column({ name: 'updated_at', type: 'timestamp with time zone', default: () => 'CURRENT_TIMESTAMP' })
    updatedAt!: Date;
}
