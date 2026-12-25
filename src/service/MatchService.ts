import { AppDataSource } from '../config/database';
import { Match, MatchType } from '../model/Match';
import { Category } from '../model/Category';
import { Centre } from '../model/Centre';
import { Player } from '../model/Player';
import { MatchEvent } from '../model/MatchEvent';
import { MatchStateEvent } from '../model/MatchStateEvent';
import { CardEvent } from '../model/CardEvent';
import { CornerEvent } from '../model/CornerEvent';
import { FreekickEvent } from '../model/FreekickEvent';
import { ALLOWED_MATCH_ACTION_TYPES, MatchActionEvent, MatchActionType } from '../model/MatchActionEvent';
import { Goal } from '../model/Goal';
import { Substitution } from '../model/Substitution';
import { MatchPhoto } from '../model/MatchPhoto';
import { MatchVideo } from '../model/MatchVideo';

export interface ActiveLineupPlayerDto {
    id: number;
    playerId: string;
    firstName: string;
    lastName: string;
    position: string | null;
    jerseyNumber: number | null;
    photoUrl: string | null;
    isSubstitute: boolean;
}

const mapPlayerToLineupDto = (player: Player, isSubstitute = false): ActiveLineupPlayerDto => {
    const profile = player.playerProfile;
    return {
        id: Number(player.id),
        playerId: player.playerId,
        firstName: player.firstName,
        lastName: player.lastName,
        position: profile?.position ?? null,
        jerseyNumber: profile ? profile.preferredJerseyNumber : null,
        photoUrl: player.passportUrl || null,
        isSubstitute
    };
};

export const computeActivePitchSquad = (
    startingLineup: Player[] = [],
    substitutions: Substitution[] = []
): {
    onPitchPlayers: ActiveLineupPlayerDto[];
    substitutedOutPlayerIds: number[];
    startingLineupIds: number[];
} => {
    const onPitchMap = new Map<number, ActiveLineupPlayerDto>();
    const substitutedOutIds = new Set<number>();
    const startingLineupIds: number[] = [];

    for (const player of startingLineup) {
        const pid = Number(player.id);
        startingLineupIds.push(pid);
        onPitchMap.set(pid, mapPlayerToLineupDto(player, false));
    }

    if (startingLineupIds.length === 0) {
        return {
            onPitchPlayers: [],
            substitutedOutPlayerIds: [],
            startingLineupIds: []
        };
    }

    const orderedSubs = [...substitutions].sort((a, b) => Number(a.id || 0) - Number(b.id || 0));
    for (const sub of orderedSubs) {
        if (sub.playerOut) {
            const outId = Number(sub.playerOut.id);
            onPitchMap.delete(outId);
            substitutedOutIds.add(outId);
        }
        if (sub.playerIn) {
            const inId = Number(sub.playerIn.id);
            onPitchMap.set(inId, mapPlayerToLineupDto(sub.playerIn, true));
            substitutedOutIds.delete(inId);
        }
    }

    return {
        onPitchPlayers: Array.from(onPitchMap.values()),
        substitutedOutPlayerIds: Array.from(substitutedOutIds),
        startingLineupIds
    };
};

export type TimelineEventSource = 'GOAL' | 'SUBSTITUTION' | 'CARD' | 'CORNER' | 'FREEKICK' | 'ACTION' | 'STATE';

export const assertMatchCanRecordDetails = (
    match: Pick<Match, 'status' | 'isLive' | 'ended'>,
    actionLabel: string
): void => {
    if (match.status === 'CANCELLED') {
        throw new Error(`Cannot record ${actionLabel}. Match has been cancelled.`);
    }
    if (!match.isLive && !match.ended) {
        throw new Error(`Cannot record ${actionLabel}. Start the match live or mark it as completed first.`);
    }
};

export const applyGoalScoreDelta = (
    match: Pick<Match, 'isHomeMatch' | 'homeTeamScore' | 'awayTeamScore'>,
    isOwnGoal: boolean,
    direction: 1 | -1
): { homeTeamScore: number; awayTeamScore: number } => {
    let home = Number(match.homeTeamScore || 0);
    let away = Number(match.awayTeamScore || 0);

    if (match.isHomeMatch) {
        if (!isOwnGoal) {
            home = Math.max(0, home + direction);
        } else {
            away = Math.max(0, away + direction);
        }
    } else {
        if (!isOwnGoal) {
            away = Math.max(0, away + direction);
        } else {
            home = Math.max(0, home + direction);
        }
    }

    return { homeTeamScore: home, awayTeamScore: away };
};

export const formatActionEventDescription = (actionType: string, team: string, playerName?: string | null): string => {
    const teamName = team && team.toUpperCase() === 'HOME' ? 'PFA Academy' : 'Opponent';
    const labelMap: Record<string, string> = {
        [MatchActionType.MISSED_PENALTY]: 'Missed Penalty',
        [MatchActionType.MISSED_CHANCE]: 'Missed Chance',
        [MatchActionType.SHOT_ON_TARGET]: 'Shot on Target',
        [MatchActionType.SAVE]: 'Save'
    };
    const label = labelMap[actionType.toUpperCase()] || actionType;
    if (playerName && playerName.trim()) {
        return `${label} by ${playerName.trim()} (${teamName})`;
    }
    return `${label} for ${teamName}`;
};

export class MatchService {
    async createMatch(matchData: any, categoryId?: number, centreId?: number | null) {
        const matchRepository = AppDataSource.getRepository(Match);
        const categoryRepository = AppDataSource.getRepository(Category);
        const centreRepository = AppDataSource.getRepository(Centre);

        const parsedHalfDuration =
            matchData.halfDuration !== undefined &&
            matchData.halfDuration !== null &&
            matchData.halfDuration !== '' &&
            !isNaN(Number(matchData.halfDuration))
                ? parseInt(String(matchData.halfDuration), 10)
                : undefined;

        let match: Match;
        if (matchData.id) {
            match = await matchRepository.findOneOrFail({ where: { id: matchData.id } });
            match.opponentName = matchData.opponentName;
            match.date = matchData.date;
            match.time = matchData.time;
            match.venue = matchData.venue;
            match.isHomeMatch = matchData.isHomeMatch;
            match.isAwayMatch = matchData.isAwayMatch;
            match.type = matchData.type;
            if (parsedHalfDuration !== undefined) {
                match.halfDuration = parsedHalfDuration;
            }
        } else {
            match = matchRepository.create({
                ...matchData,
                halfDuration: parsedHalfDuration ?? 45
            } as Match);
        }

        if (categoryId) {
            const category = await categoryRepository.findOne({ where: { id: categoryId } });
            if (!category) {
                throw new Error(`Category not found with ID: ${categoryId}`);
            }
            match.category = category;
        } else {
            match.category = undefined;
        }

        if (centreId !== undefined) {
            if (centreId === null || isNaN(Number(centreId))) {
                match.centre = null;
            } else {
                const centre = await centreRepository.findOne({ where: { id: Number(centreId) } });
                if (!centre) {
                    throw new Error(`Centre not found with ID: ${centreId}`);
                }
                match.centre = centre;
            }
        }

        return await matchRepository.save(match);
    }

    async getMatchById(id: number) {
        const matchRepository = AppDataSource.getRepository(Match);
        const match = await matchRepository.findOne({
            where: { id },
            relations: ['category', 'centre', 'photos', 'videos']
        });
        if (!match) {
            throw new Error(`Match data records not found for ID: ${id}`);
        }
        return match;
    }

    async getAllMatches() {
        const matchRepository = AppDataSource.getRepository(Match);
        return await matchRepository.find({ relations: ['category', 'centre', 'photos', 'videos'] });
    }

    async getLiveMatches() {
        const matchRepository = AppDataSource.getRepository(Match);
        return await matchRepository.find({ where: { isLive: true }, relations: ['category', 'centre', 'photos', 'videos'] });
    }

    async startMatch(matchId: number) {
        const match = await this.getMatchById(matchId);
        match.started = true;
        match.isLive = true;
        match.status = 'FIRST_HALF';
        match.currentHalfStart = new Date();

        await AppDataSource.transaction(async (transactionManager) => {
            const matchEventRepository = transactionManager.getRepository(MatchEvent);
            const stateEventRepository = transactionManager.getRepository(MatchStateEvent);

            const baseEvent = matchEventRepository.create({
                match,
                matchTime: '0',
                eventType: 'GENERIC'
            });
            const savedBaseEvent = await matchEventRepository.save(baseEvent);

            const stateEvent = stateEventRepository.create({
                id: Number(savedBaseEvent.id),
                stateName: '1ST_HALF_STARTED',
                matchEvent: savedBaseEvent
            });
            await stateEventRepository.save(stateEvent);

            await transactionManager.getRepository(Match).save(match);
        });

        return match;
    }

    async updateStartingLineup(matchId: number, playerIds: number[]) {
        const match = await this.getMatchById(matchId);
        const players: Player[] = [];
        const playerRepository = AppDataSource.getRepository(Player);

        for (const pid of playerIds) {
            const player = await playerRepository.findOne({ where: { id: pid } });
            if (player) {
                players.push(player);
            }
        }

        match.startingLineup = players;
        return await AppDataSource.getRepository(Match).save(match);
    }

    async recordGoal(
        matchId: number,
        goalData: any,
        scorerPlayerId: number,
        assistPlayerId?: number,
        updateScore: boolean = true
    ) {
        const match = await this.getMatchById(matchId);
        assertMatchCanRecordDetails(match, 'goal');

        const isOwnGoal = goalData.isOwnGoal === true || goalData.isOwnGoal === 'true';
        const playerRepo = AppDataSource.getRepository(Player);
        const scorer = await playerRepo.findOne({ where: { id: scorerPlayerId } });
        if (!scorer) {
            throw new Error(`Player not found with ID: ${scorerPlayerId}`);
        }

        let assistPlayer: Player | undefined;
        if (!isOwnGoal && assistPlayerId !== undefined && !isNaN(assistPlayerId) && Number(assistPlayerId) > 0) {
            if (Number(assistPlayerId) === Number(scorerPlayerId)) {
                throw new Error('Assist player cannot be the same as the goal scorer.');
            }
            const foundAssist = await playerRepo.findOne({ where: { id: assistPlayerId } });
            if (!foundAssist) {
                throw new Error(`Assist player not found with ID: ${assistPlayerId}`);
            }
            assistPlayer = foundAssist;
        }

        await AppDataSource.transaction(async (transactionManager) => {
            const goalRepository = transactionManager.getRepository(Goal);

            const goal = goalRepository.create({
                match,
                scorer,
                assistPlayer,
                matchTime: String(goalData.matchTime ?? '0').trim() || '0',
                count: goalData.count,
                isFreekick: goalData.isFreekick === true || goalData.isFreekick === 'true',
                isPenalty: goalData.isPenalty === true || goalData.isPenalty === 'true',
                isOwnGoal
            });

            if (updateScore) {
                const nextScores = applyGoalScoreDelta(match, goal.isOwnGoal, 1);
                match.homeTeamScore = nextScores.homeTeamScore;
                match.awayTeamScore = nextScores.awayTeamScore;
                await transactionManager.getRepository(Match).save(match);
            }

            await goalRepository.save(goal);
        });
    }

    async recordSubstitution(matchId: number, subData: any, playerInId: number, playerOutId: number) {
        const match = await this.getMatchById(matchId);
        assertMatchCanRecordDetails(match, 'substitution');

        const playerIn = await AppDataSource.getRepository(Player).findOne({ where: { id: playerInId } });
        const playerOut = await AppDataSource.getRepository(Player).findOne({ where: { id: playerOutId } });

        if (!playerIn || !playerOut) {
            throw new Error('Incoming or Outgoing player not found.');
        }

        await AppDataSource.transaction(async (transactionManager) => {
            const subRepository = transactionManager.getRepository(Substitution);
            const sub = subRepository.create({
                match,
                matchTime: String(subData.matchTime ?? '0').trim() || '0',
                playerIn,
                playerOut
            });
            await subRepository.save(sub);
        });
    }

    async recordGenericEvent(matchId: number, eventData: any) {
        const match = await this.getMatchById(matchId);
        assertMatchCanRecordDetails(match, 'event');

        await AppDataSource.transaction(async (transactionManager) => {
            const matchEventRepository = transactionManager.getRepository(MatchEvent);
            const baseEvent = matchEventRepository.create({
                match,
                matchTime: String(eventData.matchTime ?? '0').trim() || '0',
                eventType: 'GENERIC'
            });
            const savedBaseEvent = await matchEventRepository.save(baseEvent);

            const stateEventRepository = transactionManager.getRepository(MatchStateEvent);
            const stateEvent = stateEventRepository.create({
                id: Number(savedBaseEvent.id),
                stateName: eventData.stateName || 'GENERIC_EVENT',
                matchEvent: savedBaseEvent
            });
            await stateEventRepository.save(stateEvent);
        });
    }

    async finalizeOfflineMatch(
        matchId: number,
        options: {
            homeTeamScore?: number;
            awayTeamScore?: number;
            halfDuration?: number;
            homeTeamPenaltyScore?: number;
            awayTeamPenaltyScore?: number;
        } = {}
    ) {
        const match = await this.getMatchById(matchId);
        if (match.status === 'CANCELLED') {
            throw new Error('Cannot enter results for a cancelled match.');
        }

        if (options.homeTeamScore !== undefined && !isNaN(Number(options.homeTeamScore))) {
            match.homeTeamScore = Math.max(0, Math.floor(Number(options.homeTeamScore)));
        }
        if (options.awayTeamScore !== undefined && !isNaN(Number(options.awayTeamScore))) {
            match.awayTeamScore = Math.max(0, Math.floor(Number(options.awayTeamScore)));
        }
        if (options.homeTeamPenaltyScore !== undefined && !isNaN(Number(options.homeTeamPenaltyScore))) {
            match.homeTeamPenaltyScore = Math.max(0, Math.floor(Number(options.homeTeamPenaltyScore)));
        }
        if (options.awayTeamPenaltyScore !== undefined && !isNaN(Number(options.awayTeamPenaltyScore))) {
            match.awayTeamPenaltyScore = Math.max(0, Math.floor(Number(options.awayTeamPenaltyScore)));
        }
        if (options.halfDuration !== undefined && !isNaN(Number(options.halfDuration))) {
            const dur = Math.floor(Number(options.halfDuration));
            if (dur < 1 || dur > 120) {
                throw new Error('Half duration must be between 1 and 120 minutes.');
            }
            match.halfDuration = dur;
        }

        match.started = true;
        match.isLive = false;
        match.ended = true;
        match.isExtraTime = false;
        match.isPenaltyShootout = false;
        match.status = 'COMPLETED';
        match.currentHalfStart = undefined;

        await AppDataSource.transaction(async (transactionManager) => {
            await transactionManager.getRepository(Match).save(match);

            const existingConcluded = await transactionManager
                .getRepository(MatchStateEvent)
                .findOne({
                    where: {
                        stateName: 'MATCH_CONCLUDED',
                        matchEvent: { match: { id: matchId } }
                    },
                    relations: ['matchEvent']
                });

            if (!existingConcluded) {
                const matchEventRepository = transactionManager.getRepository(MatchEvent);
                const stateEventRepository = transactionManager.getRepository(MatchStateEvent);

                const baseEvent = matchEventRepository.create({
                    match,
                    matchTime: 'FT',
                    eventType: 'GENERIC'
                });
                const savedBaseEvent = await matchEventRepository.save(baseEvent);

                const endEvent = stateEventRepository.create({
                    id: Number(savedBaseEvent.id),
                    stateName: 'MATCH_CONCLUDED',
                    matchEvent: savedBaseEvent
                });
                await stateEventRepository.save(endEvent);
            }
        });

        return match;
    }

    async endMatch(matchId: number) {
        const match = await this.getMatchById(matchId);

        if (match.type === MatchType.COMPETITIVE && match.homeTeamScore === match.awayTeamScore) {
            if (!match.isExtraTime && !match.isPenaltyShootout) {
                match.isExtraTime = true;
                await AppDataSource.transaction(async (transactionManager) => {
                    const matchEventRepository = transactionManager.getRepository(MatchEvent);
                    const stateEventRepository = transactionManager.getRepository(MatchStateEvent);

                    const baseEvent = matchEventRepository.create({ match, matchTime: '90', eventType: 'GENERIC' });
                    const savedBaseEvent = await matchEventRepository.save(baseEvent);

                    const etEvent = stateEventRepository.create({
                        id: Number(savedBaseEvent.id),
                        stateName: 'EXTRA_TIME_STARTED',
                        matchEvent: savedBaseEvent
                    });
                    await stateEventRepository.save(etEvent);
                    await transactionManager.getRepository(Match).save(match);
                });
                return match;
            }

            if (match.isExtraTime && !match.isPenaltyShootout) {
                match.isExtraTime = false;
                match.isPenaltyShootout = true;
                await AppDataSource.transaction(async (transactionManager) => {
                    const matchEventRepository = transactionManager.getRepository(MatchEvent);
                    const stateEventRepository = transactionManager.getRepository(MatchStateEvent);

                    const baseEvent = matchEventRepository.create({ match, matchTime: '120', eventType: 'GENERIC' });
                    const savedBaseEvent = await matchEventRepository.save(baseEvent);

                    const penEvent = stateEventRepository.create({
                        id: Number(savedBaseEvent.id),
                        stateName: 'PENALTY_SHOOTOUT_STARTED',
                        matchEvent: savedBaseEvent
                    });
                    await stateEventRepository.save(penEvent);
                    await transactionManager.getRepository(Match).save(match);
                });
                return match;
            }
        }

        match.isLive = false;
        match.ended = true;
        match.isExtraTime = false;
        match.isPenaltyShootout = false;
        match.status = 'COMPLETED';
        match.currentHalfStart = undefined;

        await AppDataSource.transaction(async (transactionManager) => {
            const matchEventRepository = transactionManager.getRepository(MatchEvent);
            const stateEventRepository = transactionManager.getRepository(MatchStateEvent);

            const baseEvent = matchEventRepository.create({
                match,
                matchTime: match.isPenaltyShootout ? 'PEN' : 'FT',
                eventType: 'GENERIC'
            });
            const savedBaseEvent = await matchEventRepository.save(baseEvent);

            const endEvent = stateEventRepository.create({
                id: Number(savedBaseEvent.id),
                stateName: 'MATCH_CONCLUDED',
                matchEvent: savedBaseEvent
            });
            await stateEventRepository.save(endEvent);
            await transactionManager.getRepository(Match).save(match);
        });

        return match;
    }

    async recordPenaltyScore(matchId: number, homePenalties: number, awayPenalties: number) {
        const match = await this.getMatchById(matchId);
        assertMatchCanRecordDetails(match, 'penalty score');
        if (match.isLive && !match.isPenaltyShootout) {
            throw new Error('Cannot log shootout tallies unless match status is explicitly set to penalty shootout.');
        }
        if (!Number.isFinite(homePenalties) || homePenalties < 0 || !Number.isFinite(awayPenalties) || awayPenalties < 0) {
            throw new Error('Penalty scores must be non-negative numbers.');
        }
        match.homeTeamPenaltyScore = Math.floor(homePenalties);
        match.awayTeamPenaltyScore = Math.floor(awayPenalties);
        return await AppDataSource.getRepository(Match).save(match);
    }

    async getMatchTimeline(matchId: number) {
        const match = await AppDataSource.getRepository(Match).findOneOrFail({
            where: { id: matchId },
            relations: ['goalsScored', 'goalsScored.scorer', 'goalsScored.assistPlayer', 'substitutions', 'substitutions.playerIn', 'substitutions.playerOut']
        });

        const timeline: any[] = [];

        if (match.goalsScored) {
            for (const goal of match.goalsScored) {
                const scorerName = goal.scorer ? `${goal.scorer.firstName} ${goal.scorer.lastName}` : 'Unknown';
                const assistName = goal.assistPlayer ? `${goal.assistPlayer.firstName} ${goal.assistPlayer.lastName}` : null;
                let desc = (goal.isOwnGoal ? 'Own Goal' : goal.isPenalty ? 'Penalty Goal' : goal.isFreekick ? 'Freekick Goal' : 'Goal')
                    + ` scored by ${scorerName}`;
                if (assistName && !goal.isOwnGoal) {
                    desc += ` (Assist: ${assistName})`;
                }

                timeline.push({
                    eventId: Number(goal.id),
                    eventSource: 'GOAL' as TimelineEventSource,
                    type: 'GOAL',
                    matchTime: goal.matchTime,
                    description: desc,
                    primaryPlayerId: goal.scorer ? Number(goal.scorer.id) : null,
                    primaryPlayerName: scorerName,
                    secondaryPlayerId: goal.assistPlayer && !goal.isOwnGoal ? Number(goal.assistPlayer.id) : null,
                    secondaryPlayerName: !goal.isOwnGoal ? assistName : null
                });
            }
        }

        if (match.substitutions) {
            for (const sub of match.substitutions) {
                const pInName = sub.playerIn ? `${sub.playerIn.firstName} ${sub.playerIn.lastName}` : 'Unknown';
                const pOutName = sub.playerOut ? `${sub.playerOut.firstName} ${sub.playerOut.lastName}` : 'Unknown';
                const desc = `Substitution: In - ${pInName}, Out - ${pOutName}`;

                timeline.push({
                    eventId: Number(sub.id),
                    eventSource: 'SUBSTITUTION' as TimelineEventSource,
                    type: 'SUBSTITUTION',
                    matchTime: sub.matchTime,
                    description: desc,
                    primaryPlayerId: sub.playerIn ? Number(sub.playerIn.id) : null,
                    primaryPlayerName: pInName,
                    secondaryPlayerId: sub.playerOut ? Number(sub.playerOut.id) : null,
                    secondaryPlayerName: pOutName
                });
            }
        }

        const stateEvents = await AppDataSource.getRepository(MatchStateEvent).find({
            where: { matchEvent: { match: { id: matchId } } },
            relations: ['matchEvent']
        });
        for (const se of stateEvents) {
            timeline.push({
                eventId: Number(se.matchEvent.id),
                eventSource: 'STATE' as TimelineEventSource,
                type: 'STATE_CHANGE',
                matchTime: se.matchEvent.matchTime,
                description: se.stateName,
                primaryPlayerId: null,
                primaryPlayerName: null
            });
        }

        const cardEvents = await AppDataSource.getRepository(CardEvent).find({
            where: { matchEvent: { match: { id: matchId } } },
            relations: ['matchEvent', 'player']
        });
        for (const ce of cardEvents) {
            const type = `CARD_${ce.cardType.toUpperCase()}`;
            const cardName = ce.cardType.toUpperCase() === 'YELLOW' ? 'Yellow Card' : 'Red Card';
            const teamName = ce.team.toUpperCase() === 'HOME' ? 'PFA Academy' : 'Opponent';
            let desc = '';
            let pName = 'Unknown';
            if (ce.player) {
                pName = `${ce.player.firstName} ${ce.player.lastName}`;
                desc = `${cardName} issued to ${pName} (${teamName})`;
            } else {
                desc = `${cardName} issued to ${teamName} player`;
            }

            timeline.push({
                eventId: Number(ce.matchEvent.id),
                eventSource: 'CARD' as TimelineEventSource,
                type,
                matchTime: ce.matchEvent.matchTime,
                description: desc,
                primaryPlayerId: ce.player ? Number(ce.player.id) : null,
                primaryPlayerName: pName
            });
        }

        const cornerEvents = await AppDataSource.getRepository(CornerEvent).find({
            where: { matchEvent: { match: { id: matchId } } },
            relations: ['matchEvent', 'taker']
        });
        for (const co of cornerEvents) {
            const teamName = co.team.toUpperCase() === 'HOME' ? 'PFA Academy' : 'Opponent';
            let desc = '';
            let pName = '';
            if (co.taker) {
                pName = `${co.taker.firstName} ${co.taker.lastName}`;
                desc = `Corner kick for ${teamName} taken by ${pName}`;
            } else {
                desc = `Corner kick for ${teamName}`;
            }
            timeline.push({
                eventId: Number(co.matchEvent.id),
                eventSource: 'CORNER' as TimelineEventSource,
                type: 'CORNER',
                matchTime: co.matchEvent.matchTime,
                description: desc,
                primaryPlayerId: co.taker ? Number(co.taker.id) : null,
                primaryPlayerName: pName || null
            });
        }

        const freekickEvents = await AppDataSource.getRepository(FreekickEvent).find({
            where: { matchEvent: { match: { id: matchId } } },
            relations: ['matchEvent', 'taker']
        });
        for (const fk of freekickEvents) {
            const teamName = fk.team && fk.team.toUpperCase() === 'HOME' ? 'PFA Academy' : 'Opponent';
            let desc = '';
            let pName = '';
            if (fk.taker) {
                pName = `${fk.taker.firstName} ${fk.taker.lastName}`;
                desc = `Freekick for ${teamName} taken by ${pName}`;
            } else {
                desc = `Freekick for ${teamName}`;
            }

            timeline.push({
                eventId: Number(fk.matchEvent.id),
                eventSource: 'FREEKICK' as TimelineEventSource,
                type: 'FREEKICK',
                matchTime: fk.matchEvent.matchTime,
                description: desc,
                primaryPlayerId: fk.taker ? Number(fk.taker.id) : null,
                primaryPlayerName: pName || null
            });
        }

        const actionEvents = await AppDataSource.getRepository(MatchActionEvent).find({
            where: { matchEvent: { match: { id: matchId } } },
            relations: ['matchEvent', 'player']
        });
        for (const ae of actionEvents) {
            const pName = ae.player ? `${ae.player.firstName} ${ae.player.lastName}` : '';
            timeline.push({
                eventId: Number(ae.matchEvent.id),
                eventSource: 'ACTION' as TimelineEventSource,
                type: ae.actionType.toUpperCase(),
                matchTime: ae.matchEvent.matchTime,
                description: formatActionEventDescription(ae.actionType, ae.team, pName || null),
                primaryPlayerId: ae.player ? Number(ae.player.id) : null,
                primaryPlayerName: pName || null
            });
        }

        timeline.sort((e1, e2) => this.compareMatchTime(e1.matchTime, e2.matchTime));

        return {
            matchId,
            timeline
        };
    }

    async getMatchLineupDetails(matchId: number) {
        const match = await AppDataSource.getRepository(Match).findOneOrFail({
            where: { id: matchId },
            relations: ['startingLineup', 'startingLineup.playerProfile']
        });

        return match.startingLineup.map((player) => {
            const profile = player.playerProfile;
            return {
                id: Number(player.id),
                playerId: player.playerId,
                firstName: player.firstName,
                lastName: player.lastName,
                position: profile?.position ?? null,
                jerseyNumber: profile ? profile.preferredJerseyNumber : null,
                photoUrl: player.passportUrl || null
            };
        });
    }

    async getMatchActiveLineup(matchId: number) {
        const match = await AppDataSource.getRepository(Match).findOneOrFail({
            where: { id: matchId },
            relations: [
                'startingLineup',
                'startingLineup.playerProfile',
                'substitutions',
                'substitutions.playerIn',
                'substitutions.playerIn.playerProfile',
                'substitutions.playerOut',
                'substitutions.playerOut.playerProfile'
            ]
        });

        const squad = computeActivePitchSquad(match.startingLineup || [], match.substitutions || []);
        return {
            matchId: Number(match.id),
            ...squad
        };
    }

    async deleteMatchTimelineItem(
        matchId: number,
        eventSource: string,
        eventId: number,
        updateScore: boolean = false
    ) {
        const match = await this.getMatchById(matchId);
        if (match.status === 'CANCELLED') {
            throw new Error('Cannot delete events for a cancelled match.');
        }

        const source = String(eventSource || '').toUpperCase() as TimelineEventSource;

        await AppDataSource.transaction(async (transactionManager) => {
            if (source === 'GOAL') {
                const goalRepo = transactionManager.getRepository(Goal);
                const goal = await goalRepo.findOne({
                    where: { id: eventId, match: { id: matchId } }
                });
                if (!goal) {
                    throw new Error(`Goal event #${eventId} not found for match #${matchId}.`);
                }
                if (updateScore) {
                    const nextScores = applyGoalScoreDelta(match, Boolean(goal.isOwnGoal), -1);
                    match.homeTeamScore = nextScores.homeTeamScore;
                    match.awayTeamScore = nextScores.awayTeamScore;
                    await transactionManager.getRepository(Match).save(match);
                }
                await goalRepo.remove(goal);
                return;
            }

            if (source === 'SUBSTITUTION') {
                const subRepo = transactionManager.getRepository(Substitution);
                const sub = await subRepo.findOne({
                    where: { id: eventId, match: { id: matchId } }
                });
                if (!sub) {
                    throw new Error(`Substitution event #${eventId} not found for match #${matchId}.`);
                }
                await subRepo.remove(sub);
                return;
            }

            if (
                source === 'CARD' ||
                source === 'CORNER' ||
                source === 'FREEKICK' ||
                source === 'ACTION' ||
                source === 'STATE'
            ) {
                const eventRepo = transactionManager.getRepository(MatchEvent);
                const baseEvent = await eventRepo.findOne({
                    where: { id: eventId, match: { id: matchId } }
                });
                if (!baseEvent) {
                    throw new Error(`Match event #${eventId} not found for match #${matchId}.`);
                }
                await eventRepo.remove(baseEvent);
                return;
            }

            throw new Error(`Unsupported timeline event source "${eventSource}".`);
        });

        return await this.getMatchById(matchId);
    }

    async updateMatchScore(
        matchId: number,
        homeTeamScore: number,
        awayTeamScore: number,
        matchTime?: string,
        logEvent: boolean = true
    ) {
        const match = await this.getMatchById(matchId);
        const oldHome = match.homeTeamScore;
        const oldAway = match.awayTeamScore;

        const isHomeOpponent = !match.isHomeMatch;

        let opponentScoreIncreased = false;
        let opponentScoreDecreased = false;

        if (isHomeOpponent) {
            if (homeTeamScore > oldHome) opponentScoreIncreased = true;
            if (homeTeamScore < oldHome) opponentScoreDecreased = true;
        } else {
            if (awayTeamScore > oldAway) opponentScoreIncreased = true;
            if (awayTeamScore < oldAway) opponentScoreDecreased = true;
        }

        match.homeTeamScore = Math.max(0, Math.floor(homeTeamScore));
        match.awayTeamScore = Math.max(0, Math.floor(awayTeamScore));

        await AppDataSource.transaction(async (transactionManager) => {
            await transactionManager.getRepository(Match).save(match);

            if (logEvent && (opponentScoreIncreased || opponentScoreDecreased)) {
                const eventRepository = transactionManager.getRepository(MatchEvent);
                const stateEventRepository = transactionManager.getRepository(MatchStateEvent);

                const time = matchTime || '0';

                const matchEvent = eventRepository.create({
                    match,
                    matchTime: time,
                    eventType: 'GENERIC'
                });
                const savedEvent = await eventRepository.save(matchEvent);

                const stateEvent = stateEventRepository.create({
                    id: Number(savedEvent.id),
                    stateName: opponentScoreIncreased ? 'Goal Conceded' : 'Opponent Goal Disallowed',
                    matchEvent: savedEvent
                });
                await stateEventRepository.save(stateEvent);
            }
        });

        return match;
    }

    async updateHalfDuration(id: number, duration: number) {
        const match = await this.getMatchById(id);
        if (match.status === 'CANCELLED') {
            throw new Error('Cannot change half duration for a cancelled match.');
        }
        if (match.isLive) {
            throw new Error('Cannot change half duration while match is live.');
        }
        if (!Number.isFinite(duration) || duration < 1 || duration > 120) {
            throw new Error('Half duration must be between 1 and 120 minutes.');
        }
        match.halfDuration = Math.floor(duration);
        return await AppDataSource.getRepository(Match).save(match);
    }

    async transitionToHalftime(matchId: number) {
        const match = await this.getMatchById(matchId);
        if (!match.isLive || match.status !== 'FIRST_HALF') {
            throw new Error('Cannot transition to halftime. Match is not in 1st half.');
        }
        match.status = 'HALFTIME';
        match.currentHalfStart = undefined;

        await AppDataSource.transaction(async (transactionManager) => {
            const matchEventRepository = transactionManager.getRepository(MatchEvent);
            const stateEventRepository = transactionManager.getRepository(MatchStateEvent);

            const baseEvent = matchEventRepository.create({
                match,
                matchTime: String(match.halfDuration),
                eventType: 'GENERIC'
            });
            const savedBaseEvent = await matchEventRepository.save(baseEvent);

            const stateEvent = stateEventRepository.create({
                id: Number(savedBaseEvent.id),
                stateName: 'HALFTIME',
                matchEvent: savedBaseEvent
            });
            await stateEventRepository.save(stateEvent);
            await transactionManager.getRepository(Match).save(match);
        });

        return match;
    }

    async startSecondHalf(matchId: number) {
        const match = await this.getMatchById(matchId);
        if (!match.isLive || match.status !== 'HALFTIME') {
            throw new Error('Cannot start 2nd half. Match is not in halftime.');
        }
        match.status = 'SECOND_HALF';
        match.currentHalfStart = new Date();

        await AppDataSource.transaction(async (transactionManager) => {
            const matchEventRepository = transactionManager.getRepository(MatchEvent);
            const stateEventRepository = transactionManager.getRepository(MatchStateEvent);

            const baseEvent = matchEventRepository.create({
                match,
                matchTime: String(match.halfDuration),
                eventType: 'GENERIC'
            });
            const savedBaseEvent = await matchEventRepository.save(baseEvent);

            const stateEvent = stateEventRepository.create({
                id: Number(savedBaseEvent.id),
                stateName: '2ND_HALF_STARTED',
                matchEvent: savedBaseEvent
            });
            await stateEventRepository.save(stateEvent);
            await transactionManager.getRepository(Match).save(match);
        });

        return match;
    }

    async recordCard(matchId: number, cardType: string, playerId: number | undefined, team: string, matchTime: string) {
        const match = await this.getMatchById(matchId);
        assertMatchCanRecordDetails(match, 'card');

        await AppDataSource.transaction(async (transactionManager) => {
            const matchEventRepository = transactionManager.getRepository(MatchEvent);
            const cardEventRepository = transactionManager.getRepository(CardEvent);

            const baseEvent = matchEventRepository.create({
                match,
                matchTime,
                eventType: 'CARD'
            });
            const savedBaseEvent = await matchEventRepository.save(baseEvent);

            let player;
            if (playerId) {
                player = await transactionManager.getRepository(Player).findOne({ where: { id: playerId } });
                if (!player) {
                    throw new Error(`Player not found with ID: ${playerId}`);
                }
            }

            const cardEvent = cardEventRepository.create({
                id: Number(savedBaseEvent.id),
                cardType,
                team,
                player,
                matchEvent: savedBaseEvent
            });
            await cardEventRepository.save(cardEvent);
        });
    }

    async recordCorner(matchId: number, team: string, matchTime: string, takerPlayerId?: number) {
        const match = await this.getMatchById(matchId);
        assertMatchCanRecordDetails(match, 'corner');

        await AppDataSource.transaction(async (transactionManager) => {
            const matchEventRepository = transactionManager.getRepository(MatchEvent);
            const cornerEventRepository = transactionManager.getRepository(CornerEvent);

            const baseEvent = matchEventRepository.create({
                match,
                matchTime,
                eventType: 'CORNER'
            });
            const savedBaseEvent = await matchEventRepository.save(baseEvent);

            let taker;
            if (takerPlayerId) {
                taker = await transactionManager.getRepository(Player).findOne({ where: { id: takerPlayerId } });
                if (!taker) {
                    throw new Error(`Taker player not found with ID: ${takerPlayerId}`);
                }
            }

            const cornerEvent = cornerEventRepository.create({
                id: Number(savedBaseEvent.id),
                team,
                taker,
                matchEvent: savedBaseEvent
            });
            await cornerEventRepository.save(cornerEvent);
        });
    }

    async recordActionEvent(matchId: number, actionType: string, team: string, matchTime: string, playerId?: number) {
        const normalizedType = String(actionType || '').toUpperCase().trim() as MatchActionType;
        if (!ALLOWED_MATCH_ACTION_TYPES.includes(normalizedType)) {
            throw new Error(
                `Unsupported match event type "${actionType}". Supported types: ${ALLOWED_MATCH_ACTION_TYPES.join(', ')}`
            );
        }

        const match = await this.getMatchById(matchId);
        assertMatchCanRecordDetails(match, 'match event');

        await AppDataSource.transaction(async (transactionManager) => {
            const matchEventRepository = transactionManager.getRepository(MatchEvent);
            const actionEventRepository = transactionManager.getRepository(MatchActionEvent);

            const baseEvent = matchEventRepository.create({
                match,
                matchTime,
                eventType: normalizedType
            });
            const savedBaseEvent = await matchEventRepository.save(baseEvent);

            let player;
            if (playerId) {
                player = await transactionManager.getRepository(Player).findOne({ where: { id: playerId } });
                if (!player) {
                    throw new Error(`Player not found with ID: ${playerId}`);
                }
            }

            const actionEvent = actionEventRepository.create({
                id: Number(savedBaseEvent.id),
                actionType: normalizedType,
                team: team || 'HOME',
                player,
                matchEvent: savedBaseEvent
            });
            await actionEventRepository.save(actionEvent);
        });
    }

    async recordFreekick(matchId: number, team: string, matchTime: string, takerPlayerId?: number) {
        const match = await this.getMatchById(matchId);
        assertMatchCanRecordDetails(match, 'freekick');

        await AppDataSource.transaction(async (transactionManager) => {
            const matchEventRepository = transactionManager.getRepository(MatchEvent);
            const freekickEventRepository = transactionManager.getRepository(FreekickEvent);

            const baseEvent = matchEventRepository.create({
                match,
                matchTime,
                eventType: 'FREEKICK'
            });
            const savedBaseEvent = await matchEventRepository.save(baseEvent);

            let taker;
            if (takerPlayerId) {
                taker = await transactionManager.getRepository(Player).findOne({ where: { id: takerPlayerId } });
                if (!taker) {
                    throw new Error(`Taker player not found with ID: ${takerPlayerId}`);
                }
            }

            const fkEvent = freekickEventRepository.create({
                id: Number(savedBaseEvent.id),
                dangerousPosition: false,
                team,
                taker,
                matchEvent: savedBaseEvent
            });
            await freekickEventRepository.save(fkEvent);
        });
    }

    private compareMatchTime(t1: string, t2: string): number {
        if (!t1) return !t2 ? 0 : -1;
        if (!t2) return 1;
        if (t1 === t2) return 0;

        const t1Final = t1.toUpperCase() === 'FT' || t1.toUpperCase() === 'PEN';
        const t2Final = t2.toUpperCase() === 'FT' || t2.toUpperCase() === 'PEN';
        if (t1Final && !t2Final) return 1;
        if (!t1Final && t2Final) return -1;
        if (t1Final && t2Final) return t1.localeCompare(t2);

        try {
            const val1 = this.parseMinutes(t1);
            const val2 = this.parseMinutes(t2);
            if (val1 !== val2) {
                return val1 - val2;
            }
            return this.parseStoppage(t1) - this.parseStoppage(t2);
        } catch (e) {
            return t1.localeCompare(t2);
        }
    }

    async cancelMatch(matchId: number) {
        const match = await this.getMatchById(matchId);
        if (match.started || match.ended || match.status !== 'SCHEDULED') {
            throw new Error('Only upcoming (SCHEDULED) matches that have not started can be cancelled.');
        }
        match.status = 'CANCELLED';
        match.ended = true;
        return await AppDataSource.getRepository(Match).save(match);
    }

    private parseMinutes(time: string): number {
        const base = time.split('+')[0];
        return parseInt(base.replace(/[^0-9]/g, ''));
    }

    private parseStoppage(time: string): number {
        if (!time.includes('+')) return 0;
        const stoppage = time.split('+')[1];
        return parseInt(stoppage.replace(/[^0-9]/g, ''));
    }
}

export const matchService = new MatchService();
