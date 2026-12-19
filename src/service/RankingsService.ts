import { AppDataSource } from '../config/database';
import { Term } from '../model/Term';
import { Player } from '../model/Player';
import { Match } from '../model/Match';
import { Goal } from '../model/Goal';
import { TrainingSession } from '../model/TrainingSession';
import { TrainingAttendance } from '../model/TrainingAttendance';

export interface RankedPlayerBase {
    playerDbId: number;
    playerId: string;
    playerName: string;
    jerseyNumber: number | null;
    position: string | null;
    categoryId: number | null;
    categoryName: string | null;
    centreId: number | null;
    centreCode: string | null;
    centreName: string | null;
    passportUrl: string | null;
}

export interface ScorerRankingItem extends RankedPlayerBase {
    rank: number;
    goals: number;
    penalties: number;
    freekicks: number;
    matchesPlayed: number;
}

export interface AssistRankingItem extends RankedPlayerBase {
    rank: number;
    assists: number;
    goals: number;
    matchesPlayed: number;
}

export interface TrainingConsistencyRankingItem extends RankedPlayerBase {
    rank: number;
    sessionsAttended: number;
    eligibleSessions: number;
    attendanceRate: number;
}

export interface MinutesPlayedRankingItem extends RankedPlayerBase {
    rank: number;
    minutesPlayed: number;
    matchesPlayed: number;
    starts: number;
    subAppearances: number;
}

const toDateStr = (val?: string | Date | null): string => {
    if (!val) return '';
    if (typeof val === 'string') return val.substring(0, 10);
    return val.toISOString().substring(0, 10);
};

export const parseMatchMinute = (rawTime?: string | null): number => {
    if (!rawTime) return 0;
    const str = String(rawTime).trim().toUpperCase();
    if (str === 'HT') return 45;
    if (str === 'FT' || str === 'PEN') return 90;
    const basePart = str.split('+')[0];
    const parsed = parseInt(basePart.replace(/[^0-9]/g, ''), 10);
    return isNaN(parsed) ? 0 : Math.max(0, parsed);
};

export const getEffectiveMatchDuration = (
    match: Pick<Match, 'halfDuration' | 'ended' | 'isLive' | 'status' | 'currentHalfStart'> & {
        substitutions?: Array<{ matchTime?: string }>;
    },
    nowMs = Date.now()
): number => {
    const halfDur = Math.max(1, Number(match.halfDuration) || 45);
    const regulationDuration = halfDur * 2;

    if (match.ended || match.status === 'COMPLETED') {
        const maxSubMinute = (match.substitutions || []).reduce(
            (max, s) => Math.max(max, parseMatchMinute(s.matchTime)),
            0
        );
        return Math.max(regulationDuration, maxSubMinute);
    }

    if (match.isLive) {
        if (match.status === 'HALFTIME') return halfDur;
        if (match.currentHalfStart) {
            const startMs = new Date(match.currentHalfStart).getTime();
            if (!isNaN(startMs)) {
                const elapsed = Math.max(1, Math.floor((nowMs - startMs) / 60000));
                if (match.status === 'SECOND_HALF') {
                    return Math.min(regulationDuration, halfDur + elapsed);
                }
                return Math.min(halfDur, elapsed);
            }
        }
        return match.status === 'SECOND_HALF' ? halfDur : 1;
    }

    return regulationDuration;
};

export const calculateMatchMinutesByPlayer = (
    match: Pick<Match, 'halfDuration' | 'ended' | 'isLive' | 'status' | 'currentHalfStart' | 'startingLineup' | 'substitutions'>,
    nowMs = Date.now()
): Map<number, { minutes: number; started: boolean; subbedIn: boolean }> => {
    const result = new Map<number, { minutes: number; started: boolean; subbedIn: boolean }>();
    const matchDuration = getEffectiveMatchDuration(match, nowMs);

    const onPitchSince = new Map<number, number>();
    const ensureRecord = (playerId: number) => {
        let rec = result.get(playerId);
        if (!rec) {
            rec = { minutes: 0, started: false, subbedIn: false };
            result.set(playerId, rec);
        }
        return rec;
    };

    for (const starter of match.startingLineup || []) {
        const pid = Number(starter.id);
        const rec = ensureRecord(pid);
        rec.started = true;
        onPitchSince.set(pid, 0);
    }

    const orderedSubs = [...(match.substitutions || [])].sort((a, b) => {
        const minDiff = parseMatchMinute(a.matchTime) - parseMatchMinute(b.matchTime);
        if (minDiff !== 0) return minDiff;
        return Number(a.id || 0) - Number(b.id || 0);
    });

    for (const sub of orderedSubs) {
        const subMinute = Math.min(matchDuration, Math.max(0, parseMatchMinute(sub.matchTime)));

        if (sub.playerOut) {
            const outId = Number(sub.playerOut.id);
            const rec = ensureRecord(outId);
            if (onPitchSince.has(outId)) {
                const enteredAt = onPitchSince.get(outId)!;
                rec.minutes += Math.max(0, subMinute - enteredAt);
                onPitchSince.delete(outId);
            } else if ((match.startingLineup || []).length === 0) {
                // Fallback when starting lineup was not pre-configured
                rec.started = true;
                rec.minutes += subMinute;
            }
        }

        if (sub.playerIn) {
            const inId = Number(sub.playerIn.id);
            const rec = ensureRecord(inId);
            rec.subbedIn = true;
            if (!onPitchSince.has(inId)) {
                onPitchSince.set(inId, subMinute);
            }
        }
    }

    for (const [pid, enteredAt] of onPitchSince.entries()) {
        const rec = ensureRecord(pid);
        const remaining = matchDuration - enteredAt;
        // Credit at least 1 minute for a stoppage-time appearance when matchDuration > 0
        rec.minutes += remaining > 0 ? remaining : matchDuration > 0 ? 1 : 0;
    }

    return result;
};

const toRankedPlayerBase = (player: Player): RankedPlayerBase => {
    const profile = player.playerProfile;
    return {
        playerDbId: Number(player.id),
        playerId: player.playerId,
        playerName: `${player.firstName} ${player.lastName}`.trim(),
        jerseyNumber: profile?.preferredJerseyNumber ?? null,
        position: profile?.position ?? null,
        categoryId: profile?.category ? Number(profile.category.id) : null,
        categoryName: profile?.category ? profile.category.name : null,
        centreId: player.centre ? Number(player.centre.id) : null,
        centreCode: player.centre ? player.centre.code : null,
        centreName: player.centre ? player.centre.name : null,
        passportUrl: player.passportUrl || null
    };
};

const assignCompetitionRanks = <T extends { rank: number }>(
    items: T[],
    getValue: (item: T) => number
): T[] => {
    let prevValue: number | null = null;
    let currentRank = 0;
    return items.map((item, idx) => {
        const val = getValue(item);
        if (prevValue === null || val !== prevValue) {
            currentRank = idx + 1;
            prevValue = val;
        }
        return { ...item, rank: currentRank };
    });
};

export interface BuildTermlyRankingsInput {
    players: Player[];
    matches: Match[];
    goals: Goal[];
    trainingAttendances: TrainingAttendance[];
    totalSessionsByCentre: Map<number, number>;
    allCentresSessionCount: number;
    nowMs?: number;
}

export const buildTermlyRankings = (input: BuildTermlyRankingsInput) => {
    const {
        players,
        matches,
        goals,
        trainingAttendances,
        totalSessionsByCentre,
        allCentresSessionCount,
        nowMs = Date.now()
    } = input;

    const playerBaseMap = new Map<number, RankedPlayerBase>();
    for (const p of players) {
        playerBaseMap.set(Number(p.id), toRankedPlayerBase(p));
    }

    const goalStats = new Map<number, { goals: number; penalties: number; freekicks: number }>();
    const assistStats = new Map<number, number>();
    const minuteStats = new Map<number, { minutes: number; matches: number; starts: number; subs: number }>();
    const attendanceSessions = new Map<number, Set<number>>();

    // 1. Goals & Assists
    for (const goal of goals) {
        if (goal.isOwnGoal) continue;
        if (goal.scorer) {
            const scorerId = Number(goal.scorer.id);
            if (!playerBaseMap.has(scorerId)) {
                playerBaseMap.set(scorerId, toRankedPlayerBase(goal.scorer));
            }
            const cur = goalStats.get(scorerId) || { goals: 0, penalties: 0, freekicks: 0 };
            cur.goals += 1;
            if (goal.isPenalty) cur.penalties += 1;
            if (goal.isFreekick) cur.freekicks += 1;
            goalStats.set(scorerId, cur);
        }

        if (goal.assistPlayer) {
            const assistId = Number(goal.assistPlayer.id);
            if (!playerBaseMap.has(assistId)) {
                playerBaseMap.set(assistId, toRankedPlayerBase(goal.assistPlayer));
            }
            assistStats.set(assistId, (assistStats.get(assistId) || 0) + 1);
        }
    }

    // 2. Match Minutes Played
    for (const match of matches) {
        const matchMinutes = calculateMatchMinutesByPlayer(match, nowMs);
        for (const [pid, info] of matchMinutes.entries()) {
            const cur = minuteStats.get(pid) || { minutes: 0, matches: 0, starts: 0, subs: 0 };
            cur.minutes += info.minutes;
            cur.matches += 1;
            if (info.started) cur.starts += 1;
            if (info.subbedIn && !info.started) cur.subs += 1;
            minuteStats.set(pid, cur);
        }
    }

    // 3. Training Sessions Attended
    for (const att of trainingAttendances) {
        if (!att.player || !att.trainingSession) continue;
        const pid = Number(att.player.id);
        if (!playerBaseMap.has(pid)) {
            playerBaseMap.set(pid, toRankedPlayerBase(att.player));
        }
        let sessionSet = attendanceSessions.get(pid);
        if (!sessionSet) {
            sessionSet = new Set<number>();
            attendanceSessions.set(pid, sessionSet);
        }
        sessionSet.add(Number(att.trainingSession.id));
    }

    const allPlayers = Array.from(playerBaseMap.values());

    // Build & sort Top Scorers
    const rawScorers: ScorerRankingItem[] = allPlayers.map((base) => {
        const gs = goalStats.get(base.playerDbId) || { goals: 0, penalties: 0, freekicks: 0 };
        const ms = minuteStats.get(base.playerDbId);
        return {
            ...base,
            rank: 0,
            goals: gs.goals,
            penalties: gs.penalties,
            freekicks: gs.freekicks,
            matchesPlayed: ms?.matches || 0
        };
    });
    rawScorers.sort((a, b) => {
        if (b.goals !== a.goals) return b.goals - a.goals;
        const assistsDiff = (assistStats.get(b.playerDbId) || 0) - (assistStats.get(a.playerDbId) || 0);
        if (assistsDiff !== 0) return assistsDiff;
        return a.playerName.localeCompare(b.playerName);
    });
    const topScorers = assignCompetitionRanks(rawScorers, (item) => item.goals);

    // Build & sort Top Assists
    const rawAssists: AssistRankingItem[] = allPlayers.map((base) => {
        const assists = assistStats.get(base.playerDbId) || 0;
        const gs = goalStats.get(base.playerDbId);
        const ms = minuteStats.get(base.playerDbId);
        return {
            ...base,
            rank: 0,
            assists,
            goals: gs?.goals || 0,
            matchesPlayed: ms?.matches || 0
        };
    });
    rawAssists.sort((a, b) => {
        if (b.assists !== a.assists) return b.assists - a.assists;
        if (b.goals !== a.goals) return b.goals - a.goals;
        return a.playerName.localeCompare(b.playerName);
    });
    const topAssists = assignCompetitionRanks(rawAssists, (item) => item.assists);

    // Build & sort Training Consistency (Attendance)
    const rawAttendance: TrainingConsistencyRankingItem[] = allPlayers.map((base) => {
        const sessionsAttended = attendanceSessions.get(base.playerDbId)?.size || 0;
        const centreSessions = base.centreId ? totalSessionsByCentre.get(base.centreId) || 0 : 0;
        const eligibleSessions = centreSessions + allCentresSessionCount;
        const attendanceRate =
            eligibleSessions > 0 ? Math.min(100, Math.round((sessionsAttended / eligibleSessions) * 100)) : 0;
        return {
            ...base,
            rank: 0,
            sessionsAttended,
            eligibleSessions,
            attendanceRate
        };
    });
    rawAttendance.sort((a, b) => {
        if (b.sessionsAttended !== a.sessionsAttended) return b.sessionsAttended - a.sessionsAttended;
        if (b.attendanceRate !== a.attendanceRate) return b.attendanceRate - a.attendanceRate;
        return a.playerName.localeCompare(b.playerName);
    });
    const trainingConsistency = assignCompetitionRanks(rawAttendance, (item) => item.sessionsAttended);

    // Build & sort Most Minutes Played
    const rawMinutes: MinutesPlayedRankingItem[] = allPlayers.map((base) => {
        const ms = minuteStats.get(base.playerDbId) || { minutes: 0, matches: 0, starts: 0, subs: 0 };
        return {
            ...base,
            rank: 0,
            minutesPlayed: ms.minutes,
            matchesPlayed: ms.matches,
            starts: ms.starts,
            subAppearances: ms.subs
        };
    });
    rawMinutes.sort((a, b) => {
        if (b.minutesPlayed !== a.minutesPlayed) return b.minutesPlayed - a.minutesPlayed;
        if (b.matchesPlayed !== a.matchesPlayed) return b.matchesPlayed - a.matchesPlayed;
        return a.playerName.localeCompare(b.playerName);
    });
    const mostMinutesPlayed = assignCompetitionRanks(rawMinutes, (item) => item.minutesPlayed);

    return {
        topScorers,
        topAssists,
        trainingConsistency,
        mostMinutesPlayed
    };
};

export class RankingsService {
    async getTermlyRankings(options: { termId?: number; centreId?: number; categoryId?: number } = {}) {
        const termRepo = AppDataSource.getRepository(Term);
        const playerRepo = AppDataSource.getRepository(Player);
        const matchRepo = AppDataSource.getRepository(Match);
        const goalRepo = AppDataSource.getRepository(Goal);
        const trainingSessionRepo = AppDataSource.getRepository(TrainingSession);
        const trainingAttendanceRepo = AppDataSource.getRepository(TrainingAttendance);

        const allTerms = await termRepo.find({
            relations: ['session'],
            order: { startDate: 'DESC', id: 'DESC' }
        });

        let selectedTerm: Term | undefined;
        if (options.termId !== undefined && !isNaN(options.termId)) {
            selectedTerm = allTerms.find((t) => Number(t.id) === Number(options.termId));
        }
        if (!selectedTerm) {
            selectedTerm = allTerms.find((t) => t.isCurrentActive);
        }
        if (!selectedTerm && allTerms.length > 0) {
            const today = new Date().toISOString().substring(0, 10);
            selectedTerm =
                allTerms.find((t) => toDateStr(t.startDate) <= today && toDateStr(t.endDate) >= today) || allTerms[0];
        }

        const availableTerms = allTerms.map((t) => ({
            id: Number(t.id),
            name: t.name,
            sessionName: t.session?.name || '',
            displayName: t.session?.name ? `${t.session.name} — ${t.name}` : t.name,
            startDate: toDateStr(t.startDate),
            endDate: toDateStr(t.endDate),
            isCurrentActive: Boolean(t.isCurrentActive)
        }));

        // Load players (filtered optionally by centreId / categoryId)
        const playerQb = playerRepo
            .createQueryBuilder('player')
            .leftJoinAndSelect('player.playerProfile', 'profile')
            .leftJoinAndSelect('profile.category', 'category')
            .leftJoinAndSelect('player.centre', 'centre')
            .where("player.status = 'ACTIVE' OR player.status IS NULL");

        if (options.centreId !== undefined && !isNaN(options.centreId)) {
            playerQb.andWhere('centre.id = :centreId', { centreId: options.centreId });
        }
        if (options.categoryId !== undefined && !isNaN(options.categoryId)) {
            playerQb.andWhere('category.id = :categoryId', { categoryId: options.categoryId });
        }
        const players = await playerQb.getMany();
        const allowedPlayerIds = new Set(players.map((p) => Number(p.id)));
        const hasPlayerFilter =
            (options.centreId !== undefined && !isNaN(options.centreId)) ||
            (options.categoryId !== undefined && !isNaN(options.categoryId));

        if (!selectedTerm) {
            return {
                activeTerm: null,
                availableTerms,
                summary: {
                    totalPlayers: players.length,
                    totalMatches: 0,
                    totalGoals: 0,
                    totalAssists: 0,
                    totalTrainingSessions: 0
                },
                rankings: buildTermlyRankings({
                    players,
                    matches: [],
                    goals: [],
                    trainingAttendances: [],
                    totalSessionsByCentre: new Map(),
                    allCentresSessionCount: 0
                })
            };
        }

        const startDate = toDateStr(selectedTerm.startDate);
        const endDate = toDateStr(selectedTerm.endDate);

        // Fetch matches in the term date range
        const matches = await matchRepo
            .createQueryBuilder('match')
            .leftJoinAndSelect('match.startingLineup', 'startingLineup')
            .leftJoinAndSelect('startingLineup.playerProfile', 'starterProfile')
            .leftJoinAndSelect('starterProfile.category', 'starterCategory')
            .leftJoinAndSelect('startingLineup.centre', 'starterCentre')
            .leftJoinAndSelect('match.substitutions', 'substitutions')
            .leftJoinAndSelect('substitutions.playerIn', 'playerIn')
            .leftJoinAndSelect('playerIn.playerProfile', 'inProfile')
            .leftJoinAndSelect('inProfile.category', 'inCategory')
            .leftJoinAndSelect('playerIn.centre', 'inCentre')
            .leftJoinAndSelect('substitutions.playerOut', 'playerOut')
            .leftJoinAndSelect('playerOut.playerProfile', 'outProfile')
            .leftJoinAndSelect('outProfile.category', 'outCategory')
            .leftJoinAndSelect('playerOut.centre', 'outCentre')
            .where('match.started = true')
            .andWhere("match.status != 'CANCELLED'")
            .andWhere('match.date >= :startDate AND match.date <= :endDate', { startDate, endDate })
            .getMany();

        // Fetch goals (with scorer & assistPlayer) for matches in the term
        const rawGoals = await goalRepo
            .createQueryBuilder('goal')
            .leftJoinAndSelect('goal.match', 'match')
            .leftJoinAndSelect('goal.scorer', 'scorer')
            .leftJoinAndSelect('scorer.playerProfile', 'scorerProfile')
            .leftJoinAndSelect('scorerProfile.category', 'scorerCategory')
            .leftJoinAndSelect('scorer.centre', 'scorerCentre')
            .leftJoinAndSelect('goal.assistPlayer', 'assistPlayer')
            .leftJoinAndSelect('assistPlayer.playerProfile', 'assistProfile')
            .leftJoinAndSelect('assistProfile.category', 'assistCategory')
            .leftJoinAndSelect('assistPlayer.centre', 'assistCentre')
            .where('goal.isOwnGoal = false')
            .andWhere("match.status != 'CANCELLED'")
            .andWhere('match.date >= :startDate AND match.date <= :endDate', { startDate, endDate })
            .getMany();

        // Fetch non-cancelled training sessions in the term
        const termSessions = await trainingSessionRepo
            .createQueryBuilder('ts')
            .leftJoinAndSelect('ts.centre', 'centre')
            .where("ts.status != 'CANCELLED'")
            .andWhere('ts.date >= :startDate AND ts.date <= :endDate', { startDate, endDate })
            .getMany();

        const totalSessionsByCentre = new Map<number, number>();
        let allCentresSessionCount = 0;
        for (const s of termSessions) {
            if (s.scope === 'ALL_CENTRES') {
                allCentresSessionCount += 1;
            } else if (s.centre) {
                const cid = Number(s.centre.id);
                totalSessionsByCentre.set(cid, (totalSessionsByCentre.get(cid) || 0) + 1);
            }
        }

        // Fetch PRESENT player training attendance records in the term
        const rawAttendances = await trainingAttendanceRepo
            .createQueryBuilder('ta')
            .leftJoinAndSelect('ta.trainingSession', 'ts')
            .leftJoinAndSelect('ta.player', 'player')
            .leftJoinAndSelect('player.playerProfile', 'playerProfile')
            .leftJoinAndSelect('playerProfile.category', 'playerCategory')
            .leftJoinAndSelect('player.centre', 'playerCentre')
            .where("ta.attendeeType = 'PLAYER'")
            .andWhere("ta.status = 'PRESENT'")
            .andWhere("ts.status != 'CANCELLED'")
            .andWhere('ts.date >= :startDate AND ts.date <= :endDate', { startDate, endDate })
            .getMany();

        // If filtered by centre/category, scope events to those players
        const goals = hasPlayerFilter
            ? rawGoals.filter(
                  (g) =>
                      (g.scorer && allowedPlayerIds.has(Number(g.scorer.id))) ||
                      (g.assistPlayer && allowedPlayerIds.has(Number(g.assistPlayer.id)))
              )
            : rawGoals;

        const attendances = hasPlayerFilter
            ? rawAttendances.filter((a) => a.player && allowedPlayerIds.has(Number(a.player.id)))
            : rawAttendances;

        const rankings = buildTermlyRankings({
            players,
            matches,
            goals,
            trainingAttendances: attendances,
            totalSessionsByCentre,
            allCentresSessionCount
        });

        // If centre/category filter was applied, ensure only matching players appear in lists
        const filterRanking = <T extends RankedPlayerBase>(list: T[]): T[] => {
            if (!hasPlayerFilter) return list;
            return list.filter((item) => allowedPlayerIds.has(item.playerDbId));
        };

        const filteredRankings = {
            topScorers: assignCompetitionRanks(filterRanking(rankings.topScorers), (x) => x.goals),
            topAssists: assignCompetitionRanks(filterRanking(rankings.topAssists), (x) => x.assists),
            trainingConsistency: assignCompetitionRanks(
                filterRanking(rankings.trainingConsistency),
                (x) => x.sessionsAttended
            ),
            mostMinutesPlayed: assignCompetitionRanks(
                filterRanking(rankings.mostMinutesPlayed),
                (x) => x.minutesPlayed
            )
        };

        const totalGoals = filteredRankings.topScorers.reduce((sum, p) => sum + p.goals, 0);
        const totalAssists = filteredRankings.topAssists.reduce((sum, p) => sum + p.assists, 0);

        return {
            activeTerm: {
                id: Number(selectedTerm.id),
                name: selectedTerm.name,
                sessionName: selectedTerm.session?.name || '',
                displayName: selectedTerm.session?.name
                    ? `${selectedTerm.session.name} — ${selectedTerm.name}`
                    : selectedTerm.name,
                startDate,
                endDate,
                isCurrentActive: Boolean(selectedTerm.isCurrentActive)
            },
            availableTerms,
            summary: {
                totalPlayers: filteredRankings.topScorers.length,
                totalMatches: matches.length,
                totalGoals,
                totalAssists,
                totalTrainingSessions: termSessions.length
            },
            rankings: filteredRankings
        };
    }
}

export const rankingsService = new RankingsService();
