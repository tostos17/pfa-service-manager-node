import { Entity, PrimaryColumn, Column, OneToOne, JoinColumn, ManyToOne } from 'typeorm';
import { MatchEvent } from './MatchEvent';
import { Player } from './Player';

@Entity('events_corner')
export class CornerEvent {
    @PrimaryColumn({ type: 'bigint' })
    id!: number;

    @Column({ length: 50, nullable: false })
    team!: string; // HOME, AWAY

    @ManyToOne(() => Player, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'taker_id' })
    taker?: Player;

    @OneToOne(() => MatchEvent, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'id' })
    matchEvent!: MatchEvent;
}
