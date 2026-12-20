import { Entity, PrimaryColumn, Column, OneToOne, JoinColumn, ManyToOne } from 'typeorm';
import { MatchEvent } from './MatchEvent';
import { Player } from './Player';

export enum MatchActionType {
    MISSED_PENALTY = 'MISSED_PENALTY',
    MISSED_CHANCE = 'MISSED_CHANCE',
    SHOT_ON_TARGET = 'SHOT_ON_TARGET',
    SAVE = 'SAVE'
}

export const ALLOWED_MATCH_ACTION_TYPES = Object.values(MatchActionType);

@Entity('events_action')
export class MatchActionEvent {
    @PrimaryColumn({ type: 'bigint' })
    id!: number;

    @Column({ name: 'action_type', length: 50, nullable: false })
    actionType!: string; // MISSED_PENALTY, MISSED_CHANCE, SHOT_ON_TARGET, SAVE

    @Column({ length: 50, nullable: false })
    team!: string; // HOME, AWAY

    @ManyToOne(() => Player, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'player_id' })
    player?: Player;

    @OneToOne(() => MatchEvent, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'id' })
    matchEvent!: MatchEvent;
}
