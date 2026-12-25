import { AppDataSource } from '../config/database';
import { Term } from '../model/Term';
import { Session } from '../model/Session';
import { Category } from '../model/Category';
import { Centre } from '../model/Centre';
import { getEffectiveMatchDuration, parseMatchMinute } from './RankingsService';

export interface TeamPerformanceQuery {
    termId?: number;
    sessionId?: number;
    centreId?: number;
    categoryId?: number;
    matchType?: string; // ALL | COMPETITIVE | FRIENDLY
    dateFrom?: string;
    dateTo?: string;
    allTime?: boolean;
}

export interface WdlSplit {
    played: number;
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
    winRate: number;
    ppg: number;
}

export interface MatchOutcomeRecord {
    id: number;
    date: string;
    opponentName: string;
    categoryId: number | null;
    categoryName: string | null;
    centreId: number | null;
    centreName: string | null;
    matchType: string;
    isHome: boolean;
    pfaScore: number;
    oppScore: number;
    result: 'W' | 'D' | 'L';
    isPenaltyShootout: boolean;
    pfaPenalties: number;
    oppPenalties: number;
    halfDuration: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const safePct = (num: number, den: number): number => (den > 0 ? round1((num / den) * 100) : 0);
const safeAvg = (num: number, den: number): number => (den > 0 ? round2(num / den) : 0);

const toDateStr = (val?: string | Date | null): string => {
    if (!val) return '';
    if (typeof val === 'string') return val.slice(0, 10);
    return val.toISOString().slice(0, 10);
};

export const resolvePfaMatchOutcome = (raw: {
    id: number;
    date: string;
    opponentName: string;
    categoryId?: number | null;
    categoryName?: string | null;
    centreId?: number | null;
    centreName?: string | null;
    matchType: string;
    isHomeMatch: boolean;
    isAwayMatch: boolean;
    homeTeamScore: number;
    awayTeamScore: number;
    isPenaltyShootout?: boolean;
    homeTeamPenaltyScore?: number;
    awayTeamPenaltyScore?: number;
    halfDuration?: number;
}): MatchOutcomeRecord => {
    const isHome = raw.isHomeMatch || !raw.isAwayMatch;
    const pfaScore = Number(isHome ? raw.homeTeamScore : raw.awayTeamScore) || 0;
    const oppScore = Number(isHome ? raw.awayTeamScore : raw.homeTeamScore) || 0;
    const pfaPenalties = Number(isHome ? raw.homeTeamPenaltyScore : raw.awayTeamPenaltyScore) || 0;
    const oppPenalties = Number(isHome ? raw.awayTeamPenaltyScore : raw.homeTeamPenaltyScore) || 0;
    const result: 'W' | 'D' | 'L' = pfaScore > oppScore ? 'W' : pfaScore < oppScore ? 'L' : 'D';

    return {
        id: Number(raw.id),
        date: toDateStr(raw.date),
        opponentName: raw.opponentName || 'Opponent',
        categoryId: raw.categoryId ? Number(raw.categoryId) : null,
        categoryName: raw.categoryName || null,
        centreId: raw.centreId ? Number(raw.centreId) : null,
        centreName: raw.centreName || null,
        matchType: String(raw.matchType || 'FRIENDLY').toUpperCase(),
        isHome,
        pfaScore,
        oppScore,
        result,
        isPenaltyShootout: Boolean(raw.isPenaltyShootout || pfaPenalties > 0 || oppPenalties > 0),
        pfaPenalties,
        oppPenalties,
        halfDuration: Number(raw.halfDuration) || 45
    };
};

export const computeWdlSplit = (records: MatchOutcomeRecord[]): WdlSplit => {
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let goalsFor = 0;
    let goalsAgainst = 0;

    for (const r of records) {
        if (r.result === 'W') wins += 1;
        else if (r.result === 'D') draws += 1;
        else losses += 1;
        goalsFor += r.pfaScore;
        goalsAgainst += r.oppScore;
    }

    const played = records.length;
    const points = wins * 3 + draws;
    return {
        played,
        wins,
        draws,
        losses,
        goalsFor,
        goalsAgainst,
        winRate: safePct(wins, played),
        ppg: safeAvg(points, played)
    };
};

export const computeStreaks = (
    chronologicalAsc: MatchOutcomeRecord[]
): {
    currentStreak: { type: 'W' | 'D' | 'L' | null; count: number };
    unbeatenStreak: number;
    longestWinStreak: number;
} => {
    if (chronologicalAsc.length === 0) {
        return {
            currentStreak: { type: null, count: 0 },
            unbeatenStreak: 0,
            longestWinStreak: 0
        };
    }

    let longestWin = 0;
    let runningWin = 0;
    for (const r of chronologicalAsc) {
        if (r.result === 'W') {
            runningWin += 1;
            if (runningWin > longestWin) longestWin = runningWin;
        } else {
            runningWin = 0;
        }
    }

    const lastType = chronologicalAsc[chronologicalAsc.length - 1].result;
    let currentCount = 0;
    for (let i = chronologicalAsc.length - 1; i >= 0; i--) {
        if (chronologicalAsc[i].result === lastType) currentCount += 1;
        else break;
    }

    let unbeaten = 0;
    for (let i = chronologicalAsc.length - 1; i >= 0; i--) {
        if (chronologicalAsc[i].result !== 'L') unbeaten += 1;
        else break;
    }

    return {
        currentStreak: { type: lastType, count: currentCount },
        unbeatenStreak: unbeaten,
        longestWinStreak: longestWin
    };
};

export const inferMajorityCentreId = (centreIds: Array<number | null | undefined>): number | null => {
    const counts = new Map<number, number>();
    for (const cid of centreIds) {
        if (cid !== null && cid !== undefined && !isNaN(Number(cid))) {
            const key = Number(cid);
            counts.set(key, (counts.get(key) || 0) + 1);
        }
    }
    let bestId: number | null = null;
    let bestCount = 0;
    for (const [id, count] of counts.entries()) {
        if (count > bestCount) {
            bestCount = count;
            bestId = id;
        }
    }
    return bestId;
};

export class TeamPerformanceService {
    async ensureMatchCentreColumnExists(): Promise<void> {
        await AppDataSource.query(`
            ALTER TABLE matches
                ADD COLUMN IF NOT EXISTS centre_id BIGINT REFERENCES centres(id) ON DELETE SET NULL;
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_matches_centre_date
                ON matches (centre_id, date DESC);
        `);
    }

    async getOverview(query: TeamPerformanceQuery = {}) {
        const termRepo = AppDataSource.getRepository(Term);
        const sessionRepo = AppDataSource.getRepository(Session);
        const categoryRepo = AppDataSource.getRepository(Category);
        const centreRepo = AppDataSource.getRepository(Centre);

        const [allTerms, allSessions, allCategories, allCentres] = await Promise.all([
            termRepo.find({ relations: ['session'], order: { startDate: 'DESC', id: 'DESC' } }),
            sessionRepo.find({ order: { startDate: 'DESC', id: 'DESC' } }),
            categoryRepo.find({ order: { name: 'ASC' } }),
            centreRepo.find({ where: { isActive: true }, order: { id: 'ASC' } })
        ]);

        const centreMap = new Map<number, Centre>();
        allCentres.forEach((c) => centreMap.set(Number(c.id), c));

        // Resolve time scope
        let selectedTerm: Term | null = null;
        let previousTerm: Term | null = null;
        let selectedSession: Session | null = null;
        let startDate: string | null = null;
        let endDate: string | null = null;
        let scopeLabel = 'All Time';

        if (!query.allTime) {
            if (query.dateFrom || query.dateTo) {
                startDate = query.dateFrom || null;
                endDate = query.dateTo || null;
                scopeLabel = `${startDate || 'Start'} to ${endDate || 'Present'}`;
            } else if (query.sessionId) {
                selectedSession = allSessions.find((s) => Number(s.id) === Number(query.sessionId)) || null;
                if (selectedSession) {
                    startDate = toDateStr(selectedSession.startDate);
                    endDate = toDateStr(selectedSession.endDate);
                    scopeLabel = `Session: ${selectedSession.name}`;
                }
            } else if (query.termId) {
                selectedTerm = allTerms.find((t) => Number(t.id) === Number(query.termId)) || null;
            } else {
                selectedTerm = allTerms.find((t) => t.isCurrentActive) || allTerms[0] || null;
            }

            if (selectedTerm) {
                startDate = toDateStr(selectedTerm.startDate);
                endDate = toDateStr(selectedTerm.endDate);
                scopeLabel = selectedTerm.session
                    ? `${selectedTerm.name} (${selectedTerm.session.name})`
                    : selectedTerm.name;
                const termIdx = allTerms.findIndex((t) => Number(t.id) === Number(selectedTerm!.id));
                if (termIdx >= 0 && termIdx + 1 < allTerms.length) {
                    previousTerm = allTerms[termIdx + 1];
                }
            }
        }

        const filterCentreId =
            query.centreId !== undefined && !isNaN(Number(query.centreId)) ? Number(query.centreId) : null;
        const filterCategoryId =
            query.categoryId !== undefined && !isNaN(Number(query.categoryId)) ? Number(query.categoryId) : null;
        const filterMatchType =
            query.matchType && ['COMPETITIVE', 'FRIENDLY'].includes(query.matchType.toUpperCase())
                ? query.matchType.toUpperCase()
                : 'ALL';

        // 1. Fetch completed/live non-cancelled matches in date/category/type scope
        const matchParams: any[] = [];
        const matchWhere: string[] = [
            "UPPER(COALESCE(m.status, '')) <> 'CANCELLED'",
            "(m.ended = true OR UPPER(COALESCE(m.status, '')) = 'COMPLETED' OR m.started = true)"
        ];
        if (startDate) {
            matchParams.push(startDate);
            matchWhere.push(`m.date >= $${matchParams.length}`);
        }
        if (endDate) {
            matchParams.push(endDate);
            matchWhere.push(`m.date <= $${matchParams.length}`);
        }
        if (filterCategoryId !== null) {
            matchParams.push(filterCategoryId);
            matchWhere.push(`m.category_id = $${matchParams.length}`);
        }
        if (filterMatchType !== 'ALL') {
            matchParams.push(filterMatchType);
            matchWhere.push(`UPPER(COALESCE(m.match_type, '')) = $${matchParams.length}`);
        }

        const rawMatches: any[] = await AppDataSource.query(
            `
            SELECT
                m.id,
                m.date,
                m.opponent_name AS "opponentName",
                m.category_id AS "categoryId",
                cat.name AS "categoryName",
                m.centre_id AS "centreId",
                c.name AS "centreName",
                m.match_type AS "matchType",
                m.is_home_match AS "isHomeMatch",
                m.is_away_match AS "isAwayMatch",
                m.home_team_score AS "homeTeamScore",
                m.away_team_score AS "awayTeamScore",
                m.is_penalty_shootout AS "isPenaltyShootout",
                m.home_team_penalty_score AS "homeTeamPenaltyScore",
                m.away_team_penalty_score AS "awayTeamPenaltyScore",
                m.half_duration AS "halfDuration",
                m.ended,
                m.is_live AS "isLive",
                m.status,
                m.current_half_start AS "currentHalfStart"
            FROM matches m
            LEFT JOIN categories cat ON cat.id = m.category_id
            LEFT JOIN centres c ON c.id = m.centre_id
            WHERE ${matchWhere.join(' AND ')}
            ORDER BY m.date ASC, m.id ASC
            `,
            matchParams
        );

        const allScopedMatchIds = rawMatches.map((m) => Number(m.id));

        // Fetch lineups & substitutions for all scoped matches (used for both centre inference & squad rotation)
        const [lineupRows, subRows] =
            allScopedMatchIds.length > 0
                ? await Promise.all([
                      AppDataSource.query(
                          `
                          SELECT msl.match_id AS "matchId", msl.player_id AS "playerId", p.centre_id AS "centreId"
                          FROM match_starting_lineup msl
                          JOIN players p ON p.id = msl.player_id
                          WHERE msl.match_id = ANY($1::bigint[])
                          `,
                          [allScopedMatchIds]
                      ),
                      AppDataSource.query(
                          `
                          SELECT sub.match_id AS "matchId", sub.match_time AS "matchTime",
                                 sub.player_in_id AS "playerInId", sub.player_out_id AS "playerOutId"
                          FROM substitutions sub
                          WHERE sub.match_id = ANY($1::bigint[])
                          ORDER BY sub.id ASC
                          `,
                          [allScopedMatchIds]
                      )
                  ])
                : [[], []];

        // Infer centre for legacy matches where matches.centre_id is NULL
        const lineupsByMatch = new Map<number, Array<{ playerId: number; centreId: number | null }>>();
        for (const r of lineupRows) {
            const mid = Number(r.matchId);
            if (!lineupsByMatch.has(mid)) lineupsByMatch.set(mid, []);
            lineupsByMatch.get(mid)!.push({
                playerId: Number(r.playerId),
                centreId: r.centreId ? Number(r.centreId) : null
            });
        }

        const subsByMatch = new Map<
            number,
            Array<{ matchTime: string; playerInId: number; playerOutId: number }>
        >();
        for (const s of subRows) {
            const mid = Number(s.matchId);
            if (!subsByMatch.has(mid)) subsByMatch.set(mid, []);
            subsByMatch.get(mid)!.push({
                matchTime: s.matchTime,
                playerInId: Number(s.playerInId),
                playerOutId: Number(s.playerOutId)
            });
        }

        const enrichedMatchesAllCentres = rawMatches.map((m) => {
            const mid = Number(m.id);
            let resolvedCentreId: number | null = m.centreId ? Number(m.centreId) : null;
            if (resolvedCentreId === null) {
                const lineup = lineupsByMatch.get(mid) || [];
                resolvedCentreId = inferMajorityCentreId(lineup.map((l) => l.centreId));
            }
            const resolvedCentreName =
                m.centreName || (resolvedCentreId ? centreMap.get(resolvedCentreId)?.name || null : null);

            return {
                raw: m,
                outcome: resolvePfaMatchOutcome({
                    ...m,
                    centreId: resolvedCentreId,
                    centreName: resolvedCentreName
                })
            };
        });

        const filteredMatches =
            filterCentreId !== null
                ? enrichedMatchesAllCentres.filter((m) => m.outcome.centreId === filterCentreId)
                : enrichedMatchesAllCentres;

        const filteredMatchIds = filteredMatches.map((m) => m.outcome.id);
        const outcomesAsc = filteredMatches.map((m) => m.outcome);
        const matchDurationMap = new Map<number, number>();
        const matchHalfMap = new Map<number, number>();
        for (const item of filteredMatches) {
            const subs = subsByMatch.get(item.outcome.id) || [];
            matchDurationMap.set(
                item.outcome.id,
                getEffectiveMatchDuration({
                    halfDuration: item.outcome.halfDuration,
                    ended: Boolean(item.raw.ended),
                    isLive: Boolean(item.raw.isLive),
                    status: item.raw.status,
                    currentHalfStart: item.raw.currentHalfStart,
                    substitutions: subs
                })
            );
            matchHalfMap.set(item.outcome.id, item.outcome.halfDuration);
        }

        // 2. Parallel queries for tactical events, active roster, training, assessments, physicals
        const [
            goalRows,
            actionRows,
            cornerRows,
            freekickRows,
            cardRows,
            concededStateRows,
            activePlayerRows,
            trainingSessionRows,
            trainingAttendanceRows,
            assessmentCurrentRows,
            assessmentPreviousRows,
            physicalRows
        ] = await Promise.all([
            filteredMatchIds.length > 0
                ? AppDataSource.query(
                      `
                      SELECT g.match_id AS "matchId", g.match_time AS "matchTime",
                             g.scorer_id AS "scorerId", g.assist_player_id AS "assistPlayerId",
                             g.is_freekick AS "isFreekick", g.is_penalty AS "isPenalty", g.is_own_goal AS "isOwnGoal"
                      FROM goals g
                      WHERE g.match_id = ANY($1::bigint[])
                      `,
                      [filteredMatchIds]
                  )
                : Promise.resolve([]),
            filteredMatchIds.length > 0
                ? AppDataSource.query(
                      `
                      SELECT ea.action_type AS "actionType", ea.team
                      FROM events_action ea
                      JOIN match_events me ON me.id = ea.id
                      WHERE me.match_id = ANY($1::bigint[])
                      `,
                      [filteredMatchIds]
                  )
                : Promise.resolve([]),
            filteredMatchIds.length > 0
                ? AppDataSource.query(
                      `
                      SELECT ec.team
                      FROM events_corner ec
                      JOIN match_events me ON me.id = ec.id
                      WHERE me.match_id = ANY($1::bigint[])
                      `,
                      [filteredMatchIds]
                  )
                : Promise.resolve([]),
            filteredMatchIds.length > 0
                ? AppDataSource.query(
                      `
                      SELECT ef.team, ef.dangerous_position AS "dangerousPosition"
                      FROM events_freekick ef
                      JOIN match_events me ON me.id = ef.id
                      WHERE me.match_id = ANY($1::bigint[])
                      `,
                      [filteredMatchIds]
                  )
                : Promise.resolve([]),
            filteredMatchIds.length > 0
                ? AppDataSource.query(
                      `
                      SELECT ec.card_type AS "cardType", ec.team
                      FROM events_card ec
                      JOIN match_events me ON me.id = ec.id
                      WHERE me.match_id = ANY($1::bigint[])
                      `,
                      [filteredMatchIds]
                  )
                : Promise.resolve([]),
            filteredMatchIds.length > 0
                ? AppDataSource.query(
                      `
                      SELECT me.match_id AS "matchId", me.match_time AS "matchTime", es.state_name AS "stateName"
                      FROM events_generic es
                      JOIN match_events me ON me.id = es.id
                      WHERE me.match_id = ANY($1::bigint[])
                        AND UPPER(es.state_name) = 'GOAL CONCEDED'
                      `,
                      [filteredMatchIds]
                  )
                : Promise.resolve([]),
            AppDataSource.query(
                `
                SELECT p.id, p.player_id AS "playerId",
                       p.first_name AS "firstName", p.last_name AS "lastName",
                       p.centre_id AS "centreId", c.name AS "centreName",
                       pp.category_id AS "categoryId", COALESCE(cat.name, 'GENERAL') AS "categoryName",
                       pp.position
                FROM players p
                JOIN player_profiles pp ON pp.player_id = p.id
                LEFT JOIN categories cat ON cat.id = pp.category_id
                LEFT JOIN centres c ON c.id = p.centre_id
                WHERE UPPER(COALESCE(p.status, 'ACTIVE')) = 'ACTIVE' AND pp.active = true
                `
            ),
            (() => {
                const params: any[] = [];
                const where: string[] = [];
                if (startDate) {
                    params.push(startDate);
                    where.push(`ts.session_date >= $${params.length}`);
                }
                if (endDate) {
                    params.push(endDate);
                    where.push(`ts.session_date <= $${params.length}`);
                }
                const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
                return AppDataSource.query(
                    `
                    SELECT ts.id, ts.centre_id AS "centreId", ts.scope, ts.status, ts.session_date AS date
                    FROM training_sessions ts
                    ${whereSql}
                    `,
                    params
                );
            })(),
            (() => {
                const params: any[] = [];
                const where: string[] = [];
                if (startDate) {
                    params.push(startDate);
                    where.push(`ts.session_date >= $${params.length}`);
                }
                if (endDate) {
                    params.push(endDate);
                    where.push(`ts.session_date <= $${params.length}`);
                }
                const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
                return AppDataSource.query(
                    `
                    SELECT ta.attendee_type AS "attendeeType", ta.status,
                           ta.player_id AS "playerId", ta.coach_id AS "coachId",
                           COALESCE(p.centre_id, co.centre_id, ts.centre_id) AS "centreId",
                           pp.category_id AS "categoryId"
                    FROM training_attendance ta
                    JOIN training_sessions ts ON ts.id = ta.session_id
                    LEFT JOIN players p ON p.id = ta.player_id
                    LEFT JOIN player_profiles pp ON pp.player_id = p.id
                    LEFT JOIN coaches co ON co.id = ta.coach_id
                    ${whereSql}
                    `,
                    params
                );
            })(),
            (() => {
                const params: any[] = [];
                const where: string[] = [];
                if (selectedTerm) {
                    params.push(Number(selectedTerm.id));
                    where.push(`pa.term_id = $${params.length}`);
                } else {
                    if (startDate) {
                        params.push(startDate);
                        where.push(`pa.assessment_date >= $${params.length}`);
                    }
                    if (endDate) {
                        params.push(endDate);
                        where.push(`pa.assessment_date <= $${params.length}`);
                    }
                }
                const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
                return AppDataSource.query(
                    `
                    SELECT pa.player_id AS "playerId", pa.centre_id AS "centreId",
                           pp.category_id AS "categoryId",
                           COALESCE(pa.category_name, cat.name, 'GENERAL') AS "categoryName",
                           pa.ball_control AS "ballControl", pa.passing,
                           pa.scanning, pa.decision, pa.positional_play AS "positionalPlay",
                           pa.sprint, pa.agility, pa.total_score AS "totalScore",
                           pa.overall_average AS "overallAverage"
                    FROM player_assessments pa
                    LEFT JOIN player_profiles pp ON pp.player_id = pa.player_id
                    LEFT JOIN categories cat ON cat.id = pp.category_id
                    ${whereSql}
                    `,
                    params
                );
            })(),
            previousTerm
                ? AppDataSource.query(
                      `
                      SELECT pa.player_id AS "playerId", pa.centre_id AS "centreId",
                             pp.category_id AS "categoryId",
                             pa.ball_control AS "ballControl", pa.passing,
                             pa.scanning, pa.decision, pa.positional_play AS "positionalPlay",
                             pa.sprint, pa.agility, pa.total_score AS "totalScore",
                             pa.overall_average AS "overallAverage"
                      FROM player_assessments pa
                      LEFT JOIN player_profiles pp ON pp.player_id = pa.player_id
                      WHERE pa.term_id = $1
                      `,
                      [Number(previousTerm.id)]
                  )
                : Promise.resolve([]),
            (() => {
                const params: any[] = [];
                const where: string[] = [];
                if (startDate) {
                    params.push(startDate);
                    where.push(`pr.recorded_date >= $${params.length}`);
                }
                if (endDate) {
                    params.push(endDate);
                    where.push(`pr.recorded_date <= $${params.length}`);
                }
                const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
                return AppDataSource.query(
                    `
                    SELECT pr.player_id AS "playerId", pr.centre_id AS "centreId",
                           pp.category_id AS "categoryId",
                           COALESCE(cat.name, 'GENERAL') AS "categoryName",
                           pr.height_cm AS "heightCm", pr.weight_kg AS "weightKg",
                           pr.speed_kmh AS "speedKmh", pr.recorded_date AS "recordedDate"
                    FROM player_physical_records pr
                    LEFT JOIN player_profiles pp ON pp.player_id = pr.player_id
                    LEFT JOIN categories cat ON cat.id = pp.category_id
                    ${whereSql}
                    ORDER BY pr.recorded_date DESC, pr.id DESC
                    `,
                    params
                );
            })()
        ]);

        // ─── PILLAR 1: MATCH RESULTS & FORM ────────────────────────────────────
        const overallWdl = computeWdlSplit(outcomesAsc);
        const streaks = computeStreaks(outcomesAsc);
        const cleanSheets = outcomesAsc.filter((m) => m.oppScore === 0).length;
        const failedToScore = outcomesAsc.filter((m) => m.pfaScore === 0).length;
        const shootoutMatches = outcomesAsc.filter((m) => m.isPenaltyShootout);
        const shootoutsWon = shootoutMatches.filter((m) => m.pfaPenalties > m.oppPenalties).length;
        const shootoutsLost = shootoutMatches.filter((m) => m.pfaPenalties < m.oppPenalties).length;

        // Opponent H2H
        const oppMap = new Map<string, MatchOutcomeRecord[]>();
        for (const o of outcomesAsc) {
            const key = o.opponentName.trim() || 'Opponent';
            if (!oppMap.has(key)) oppMap.set(key, []);
            oppMap.get(key)!.push(o);
        }
        const opponentsH2H = Array.from(oppMap.entries())
            .map(([opponentName, recs]) => {
                const split = computeWdlSplit(recs);
                return {
                    opponentName,
                    ...split,
                    goalDiff: split.goalsFor - split.goalsAgainst,
                    lastPlayed: recs[recs.length - 1].date
                };
            })
            .sort((a, b) => b.played - a.played || b.winRate - a.winRate);

        // By Category
        const catMatchMap = new Map<string, { categoryId: number | null; categoryName: string; recs: MatchOutcomeRecord[] }>();
        for (const o of outcomesAsc) {
            const key = o.categoryName || 'General';
            if (!catMatchMap.has(key)) {
                catMatchMap.set(key, { categoryId: o.categoryId, categoryName: key, recs: [] });
            }
            catMatchMap.get(key)!.recs.push(o);
        }
        const byCategory = Array.from(catMatchMap.values())
            .map((entry) => ({
                categoryId: entry.categoryId,
                categoryName: entry.categoryName,
                ...computeWdlSplit(entry.recs)
            }))
            .sort((a, b) => b.played - a.played);

        // ─── PILLAR 2: TACTICAL & MATCH ANALYTICS ──────────────────────────────
        let shotsOnTargetFor = 0;
        let shotsOnTargetAgainst = 0;
        let missedChancesFor = 0;
        let missedChancesAgainst = 0;
        let penaltiesMissed = 0;
        let savesFor = 0;
        let savesAgainst = 0;

        for (const a of actionRows) {
            const type = String(a.actionType || '').toUpperCase();
            const isPfa = String(a.team || 'HOME').toUpperCase() === 'HOME';
            if (type === 'SHOT_ON_TARGET') {
                if (isPfa) shotsOnTargetFor += 1;
                else shotsOnTargetAgainst += 1;
            } else if (type === 'MISSED_CHANCE') {
                if (isPfa) missedChancesFor += 1;
                else missedChancesAgainst += 1;
            } else if (type === 'MISSED_PENALTY') {
                if (isPfa) penaltiesMissed += 1;
            } else if (type === 'SAVE') {
                if (isPfa) savesFor += 1;
                else savesAgainst += 1;
            }
        }

        let cornersFor = 0;
        let cornersAgainst = 0;
        for (const c of cornerRows) {
            if (String(c.team || 'HOME').toUpperCase() === 'HOME') cornersFor += 1;
            else cornersAgainst += 1;
        }

        let freekicksFor = 0;
        let freekicksAgainst = 0;
        let dangerousFreekicksFor = 0;
        let dangerousFreekicksAgainst = 0;
        for (const f of freekickRows) {
            const isPfa = String(f.team || 'HOME').toUpperCase() === 'HOME';
            if (isPfa) {
                freekicksFor += 1;
                if (f.dangerousPosition) dangerousFreekicksFor += 1;
            } else {
                freekicksAgainst += 1;
                if (f.dangerousPosition) dangerousFreekicksAgainst += 1;
            }
        }

        let yellowCardsFor = 0;
        let redCardsFor = 0;
        let yellowCardsAgainst = 0;
        let redCardsAgainst = 0;
        for (const c of cardRows) {
            const isPfa = String(c.team || 'HOME').toUpperCase() === 'HOME';
            const isRed = String(c.cardType || '').toUpperCase() === 'RED';
            if (isPfa) {
                if (isRed) redCardsFor += 1;
                else yellowCardsFor += 1;
            } else {
                if (isRed) redCardsAgainst += 1;
                else yellowCardsAgainst += 1;
            }
        }

        let penaltyGoals = 0;
        let freekickGoals = 0;
        let openPlayGoals = 0;
        let ownGoalsConceded = 0;
        let assistedGoals = 0;
        let unassistedGoals = 0;
        let firstHalfGoalsFor = 0;
        let secondHalfGoalsFor = 0;
        let firstHalfGoalsAgainst = 0;
        let secondHalfGoalsAgainst = 0;
        const scorerGoalCounts = new Map<number, number>();
        const subInByMatch = new Map<number, Set<number>>();
        for (const mid of filteredMatchIds) {
            const set = new Set<number>();
            (subsByMatch.get(mid) || []).forEach((s) => set.add(s.playerInId));
            subInByMatch.set(mid, set);
        }
        let substituteGoals = 0;
        let substituteAssists = 0;

        for (const g of goalRows) {
            const mid = Number(g.matchId);
            const halfDur = matchHalfMap.get(mid) || 45;
            const minute = parseMatchMinute(g.matchTime);
            const isFirstHalf = minute <= halfDur;

            if (g.isOwnGoal) {
                ownGoalsConceded += 1;
                if (isFirstHalf) firstHalfGoalsAgainst += 1;
                else secondHalfGoalsAgainst += 1;
                continue;
            }

            if (isFirstHalf) firstHalfGoalsFor += 1;
            else secondHalfGoalsFor += 1;

            if (g.isPenalty) penaltyGoals += 1;
            else if (g.isFreekick) freekickGoals += 1;
            else openPlayGoals += 1;

            if (g.assistPlayerId) assistedGoals += 1;
            else unassistedGoals += 1;

            const scorerId = Number(g.scorerId);
            if (!isNaN(scorerId)) {
                scorerGoalCounts.set(scorerId, (scorerGoalCounts.get(scorerId) || 0) + 1);
                if (subInByMatch.get(mid)?.has(scorerId)) substituteGoals += 1;
            }
            if (g.assistPlayerId && subInByMatch.get(mid)?.has(Number(g.assistPlayerId))) {
                substituteAssists += 1;
            }
        }

        for (const cs of concededStateRows) {
            const mid = Number(cs.matchId);
            const halfDur = matchHalfMap.get(mid) || 45;
            const minute = parseMatchMinute(cs.matchTime);
            if (minute <= halfDur) firstHalfGoalsAgainst += 1;
            else secondHalfGoalsAgainst += 1;
        }

        const totalLoggedPfaGoals = openPlayGoals + penaltyGoals + freekickGoals;
        const topScorerGoals =
            scorerGoalCounts.size > 0 ? Math.max(...Array.from(scorerGoalCounts.values())) : 0;

        // ─── PILLAR 3: SQUAD ROTATION, MINUTES & BENCH IMPACT ──────────────────
        const scopedActivePlayers = activePlayerRows.filter((p: any) => {
            if (filterCentreId !== null && Number(p.centreId) !== filterCentreId) return false;
            if (filterCategoryId !== null && Number(p.categoryId) !== filterCategoryId) return false;
            return true;
        });

        const playerMinutes = new Map<number, number>();
        const playerCaps = new Map<number, number>();
        let totalSubstitutions = 0;
        const firstSubMinutes: number[] = [];

        for (const mid of filteredMatchIds) {
            const dur = matchDurationMap.get(mid) || 90;
            const starters = lineupsByMatch.get(mid) || [];
            const subs = subsByMatch.get(mid) || [];
            totalSubstitutions += subs.length;
            if (subs.length > 0) {
                const subMins = subs.map((s) => parseMatchMinute(s.matchTime)).filter((m) => m > 0);
                if (subMins.length > 0) firstSubMinutes.push(Math.min(...subMins));
            }

            const appeared = new Set<number>();
            const subOutMin = new Map<number, number>();
            const subInMin = new Map<number, number>();
            for (const s of subs) {
                const m = Math.min(dur, parseMatchMinute(s.matchTime));
                if (!subOutMin.has(s.playerOutId)) subOutMin.set(s.playerOutId, m);
                if (!subInMin.has(s.playerInId)) subInMin.set(s.playerInId, m);
            }

            for (const st of starters) {
                appeared.add(st.playerId);
                const outM = subOutMin.has(st.playerId) ? subOutMin.get(st.playerId)! : dur;
                playerMinutes.set(st.playerId, (playerMinutes.get(st.playerId) || 0) + Math.max(0, outM));
            }
            for (const [inId, inM] of subInMin.entries()) {
                if (!appeared.has(inId)) {
                    appeared.add(inId);
                    const outM = subOutMin.has(inId) ? subOutMin.get(inId)! : dur;
                    playerMinutes.set(inId, (playerMinutes.get(inId) || 0) + Math.max(0, outM - inM));
                }
            }
            for (const pid of appeared) {
                playerCaps.set(pid, (playerCaps.get(pid) || 0) + 1);
            }
        }

        const activeMinutesList = scopedActivePlayers
            .map((p: any) => ({
                id: Number(p.id),
                playerId: p.playerId,
                fullName: `${p.firstName} ${p.lastName}`.trim(),
                categoryName: p.categoryName,
                centreName: p.centreName || null,
                position: p.position || null,
                caps: playerCaps.get(Number(p.id)) || 0,
                minutes: playerMinutes.get(Number(p.id)) || 0
            }))
            .sort((a: any, b: any) => b.minutes - a.minutes);

        const playersWithCaps = activeMinutesList.filter((p: any) => p.caps > 0);
        const zeroCapPlayers = activeMinutesList.filter((p: any) => p.caps === 0);
        const totalActiveMins = activeMinutesList.reduce((sum: number, p: any) => sum + p.minutes, 0);
        const top5 = playersWithCaps.slice(0, 5);
        const bottom5 = playersWithCaps.length > 5 ? playersWithCaps.slice(-5) : playersWithCaps;
        const top5AvgMinutes = safeAvg(
            top5.reduce((s: number, p: any) => s + p.minutes, 0),
            top5.length
        );
        const bottom5AvgMinutes = safeAvg(
            bottom5.reduce((s: number, p: any) => s + p.minutes, 0),
            bottom5.length
        );

        // ─── PILLAR 4: TRAINING OPERATIONS & ATTENDANCE ────────────────────────
        const scopedSessions = trainingSessionRows.filter((ts: any) => {
            if (filterCentreId === null) return true;
            return String(ts.scope || 'CENTRE').toUpperCase() === 'ALL_CENTRES' || Number(ts.centreId) === filterCentreId;
        });
        const scopedAttendance = trainingAttendanceRows.filter((ta: any) => {
            if (filterCentreId !== null && Number(ta.centreId) !== filterCentreId) return false;
            if (
                filterCategoryId !== null &&
                String(ta.attendeeType || 'PLAYER').toUpperCase() === 'PLAYER' &&
                Number(ta.categoryId) !== filterCategoryId
            ) {
                return false;
            }
            return true;
        });

        const playerAttRows = scopedAttendance.filter(
            (r: any) => String(r.attendeeType || 'PLAYER').toUpperCase() === 'PLAYER'
        );
        const coachAttRows = scopedAttendance.filter(
            (r: any) => String(r.attendeeType || '').toUpperCase() === 'COACH'
        );

        const countStatus = (rows: any[], target: string) =>
            rows.filter((r) => String(r.status || '').toUpperCase() === target).length;

        const pPresent = countStatus(playerAttRows, 'PRESENT');
        const pAbsent = countStatus(playerAttRows, 'ABSENT');
        const pExcused = countStatus(playerAttRows, 'EXCUSED');
        const pInjured = countStatus(playerAttRows, 'INJURED');

        const cPresent = countStatus(coachAttRows, 'PRESENT');
        const cAbsent = countStatus(coachAttRows, 'ABSENT');
        const cExcused = countStatus(coachAttRows, 'EXCUSED');

        // ─── PILLAR 5: TECHNICAL, TACTICAL & PHYSICAL DEVELOPMENT ──────────────
        const filterAssessmentRows = (rows: any[]) =>
            rows.filter((r) => {
                if (filterCentreId !== null && Number(r.centreId) !== filterCentreId) return false;
                if (filterCategoryId !== null && Number(r.categoryId) !== filterCategoryId) return false;
                return true;
            });

        const curAssess = filterAssessmentRows(assessmentCurrentRows);
        const prevAssess = filterAssessmentRows(assessmentPreviousRows);

        const summarizeAssessments = (rows: any[]) => {
            if (rows.length === 0) return null;
            const n = rows.length;
            const avgField = (field: string) =>
                round2(rows.reduce((s, r) => s + Number(r[field] || 0), 0) / n);
            const ballControl = avgField('ballControl');
            const passing = avgField('passing');
            const scanning = avgField('scanning');
            const decision = avgField('decision');
            const positionalPlay = avgField('positionalPlay');
            const sprint = avgField('sprint');
            const agility = avgField('agility');
            const techniqueAvg = round2((ballControl + passing) / 2);
            const insightAvg = round2((scanning + decision + positionalPlay) / 3);
            const speedAvg = round2((sprint + agility) / 2);
            const overallAvg = avgField('overallAverage');
            return {
                techniqueAvg,
                insightAvg,
                speedAvg,
                overallAvg,
                subMetrics: { ballControl, passing, scanning, decision, positionalPlay, sprint, agility }
            };
        };

        const currentAssessSummary = summarizeAssessments(curAssess);
        const previousAssessSummary = summarizeAssessments(prevAssess);
        const evaluatedPlayerIds = new Set(curAssess.map((r: any) => Number(r.playerId)));

        let strongestPillar: string | null = null;
        let weakestPillar: string | null = null;
        let weakestSubMetric: { name: string; score: number } | null = null;
        if (currentAssessSummary) {
            const pillars = [
                { name: 'Technique', val: currentAssessSummary.techniqueAvg },
                { name: 'Game Insight', val: currentAssessSummary.insightAvg },
                { name: 'Speed & Agility', val: currentAssessSummary.speedAvg }
            ].sort((a, b) => b.val - a.val);
            strongestPillar = pillars[0].name;
            weakestPillar = pillars[pillars.length - 1].name;

            const subs = Object.entries(currentAssessSummary.subMetrics)
                .map(([name, score]) => ({ name, score }))
                .sort((a, b) => a.score - b.score);
            weakestSubMetric = subs[0];
        }

        // Assessment breakdown by category
        const assessByCatMap = new Map<string, any[]>();
        for (const r of curAssess) {
            const key = r.categoryName || 'GENERAL';
            if (!assessByCatMap.has(key)) assessByCatMap.set(key, []);
            assessByCatMap.get(key)!.push(r);
        }
        const assessmentsByCategory = Array.from(assessByCatMap.entries()).map(([categoryName, rows]) => {
            const summary = summarizeAssessments(rows)!;
            return {
                categoryName,
                count: rows.length,
                techniqueAvg: summary.techniqueAvg,
                insightAvg: summary.insightAvg,
                speedAvg: summary.speedAvg,
                overallAvg: summary.overallAvg
            };
        });

        // Attendance-to-Performance Correlation
        const playerAttStats = new Map<number, { present: number; total: number }>();
        for (const r of playerAttRows) {
            if (!r.playerId) continue;
            const pid = Number(r.playerId);
            const cur = playerAttStats.get(pid) || { present: 0, total: 0 };
            cur.total += 1;
            if (String(r.status || '').toUpperCase() === 'PRESENT') cur.present += 1;
            playerAttStats.set(pid, cur);
        }
        const playerAssessAvg = new Map<number, number>();
        const playerAssessSums = new Map<number, { sum: number; count: number }>();
        for (const r of curAssess) {
            const pid = Number(r.playerId);
            const cur = playerAssessSums.get(pid) || { sum: 0, count: 0 };
            cur.sum += Number(r.overallAverage || 0);
            cur.count += 1;
            playerAssessSums.set(pid, cur);
        }
        for (const [pid, v] of playerAssessSums.entries()) {
            playerAssessAvg.set(pid, round2(v.sum / v.count));
        }

        const buildCohort = (label: string, minPct: number, maxPct: number) => {
            const pids: number[] = [];
            for (const [pid, st] of playerAttStats.entries()) {
                const rate = (st.present / st.total) * 100;
                if (rate >= minPct && rate <= maxPct) pids.push(pid);
            }
            const assessedScores = pids
                .map((pid) => playerAssessAvg.get(pid))
                .filter((v): v is number => v !== undefined);
            const totalCapsInCohort = pids.reduce((s, pid) => s + (playerCaps.get(pid) || 0), 0);
            return {
                cohort: label,
                playerCount: pids.length,
                avgAssessmentScore:
                    assessedScores.length > 0
                        ? round2(assessedScores.reduce((s, v) => s + v, 0) / assessedScores.length)
                        : null,
                avgCaps: safeAvg(totalCapsInCohort, pids.length)
            };
        };

        const attendanceCorrelation = [
            buildCohort('High (≥80%)', 80, 100),
            buildCohort('Moderate (60–79%)', 60, 79.99),
            buildCohort('Low (<60%)', 0, 59.99)
        ];

        // Physical records (latest per player within scope)
        const scopedPhysical = physicalRows.filter((r: any) => {
            if (filterCentreId !== null && Number(r.centreId) !== filterCentreId) return false;
            if (filterCategoryId !== null && Number(r.categoryId) !== filterCategoryId) return false;
            return true;
        });
        const latestPhysByPlayer = new Map<
            number,
            { categoryName: string; heightCm: number | null; weightKg: number | null; speedKmh: number | null }
        >();
        let peakSpeedKmh: number | null = null;
        for (const r of scopedPhysical) {
            const pid = Number(r.playerId);
            const speed = r.speedKmh !== null && r.speedKmh !== undefined ? Number(r.speedKmh) : null;
            if (speed !== null && (peakSpeedKmh === null || speed > peakSpeedKmh)) {
                peakSpeedKmh = speed;
            }
            const cur = latestPhysByPlayer.get(pid) || {
                categoryName: r.categoryName || 'GENERAL',
                heightCm: null,
                weightKg: null,
                speedKmh: null
            };
            if (cur.heightCm === null && r.heightCm !== null && r.heightCm !== undefined) {
                cur.heightCm = Number(r.heightCm);
            }
            if (cur.weightKg === null && r.weightKg !== null && r.weightKg !== undefined) {
                cur.weightKg = Number(r.weightKg);
            }
            if (cur.speedKmh === null && speed !== null) {
                cur.speedKmh = speed;
            }
            latestPhysByPlayer.set(pid, cur);
        }

        const physValues = Array.from(latestPhysByPlayer.values());
        const avgNonNull = (nums: Array<number | null>) => {
            const valid = nums.filter((v): v is number => v !== null);
            return valid.length > 0 ? round1(valid.reduce((s, v) => s + v, 0) / valid.length) : null;
        };

        const physByCatMap = new Map<string, typeof physValues>();
        for (const v of physValues) {
            if (!physByCatMap.has(v.categoryName)) physByCatMap.set(v.categoryName, []);
            physByCatMap.get(v.categoryName)!.push(v);
        }
        const physicalByCategory = Array.from(physByCatMap.entries()).map(([categoryName, list]) => {
            const speeds = list.map((i) => i.speedKmh).filter((v): v is number => v !== null);
            return {
                categoryName,
                playerCount: list.length,
                avgHeightCm: avgNonNull(list.map((i) => i.heightCm)),
                avgWeightKg: avgNonNull(list.map((i) => i.weightKg)),
                avgSpeedKmh: avgNonNull(list.map((i) => i.speedKmh)),
                peakSpeedKmh: speeds.length > 0 ? round1(Math.max(...speeds)) : null
            };
        });

        // ─── PILLAR 6: MULTI-CENTRE EXECUTIVE SCORECARD ────────────────────────
        const centreScorecards = allCentres.map((centre) => {
            const cid = Number(centre.id);
            const cActivePlayers = activePlayerRows.filter(
                (p: any) =>
                    Number(p.centreId) === cid &&
                    (filterCategoryId === null || Number(p.categoryId) === filterCategoryId)
            );
            const cMatches = enrichedMatchesAllCentres
                .filter((m) => m.outcome.centreId === cid)
                .map((m) => m.outcome);
            const cWdl = computeWdlSplit(cMatches);

            const cPlayerAtt = trainingAttendanceRows.filter(
                (r: any) =>
                    Number(r.centreId) === cid &&
                    String(r.attendeeType || 'PLAYER').toUpperCase() === 'PLAYER' &&
                    (filterCategoryId === null || Number(r.categoryId) === filterCategoryId)
            );
            const cCoachAtt = trainingAttendanceRows.filter(
                (r: any) =>
                    Number(r.centreId) === cid &&
                    String(r.attendeeType || '').toUpperCase() === 'COACH'
            );
            const cSessions = trainingSessionRows.filter(
                (ts: any) =>
                    String(ts.scope || 'CENTRE').toUpperCase() === 'ALL_CENTRES' || Number(ts.centreId) === cid
            );
            const cAssess = assessmentCurrentRows.filter(
                (a: any) =>
                    Number(a.centreId) === cid &&
                    (filterCategoryId === null || Number(a.categoryId) === filterCategoryId)
            );
            const cAssessedIds = new Set(cAssess.map((a: any) => Number(a.playerId)));
            const cPhysSpeeds = physicalRows
                .filter(
                    (pr: any) =>
                        Number(pr.centreId) === cid &&
                        pr.speedKmh !== null &&
                        pr.speedKmh !== undefined &&
                        (filterCategoryId === null || Number(pr.categoryId) === filterCategoryId)
                )
                .map((pr: any) => Number(pr.speedKmh));

            return {
                centreId: cid,
                centreCode: centre.code,
                centreName: centre.name,
                activePlayers: cActivePlayers.length,
                matchesPlayed: cWdl.played,
                wins: cWdl.wins,
                draws: cWdl.draws,
                losses: cWdl.losses,
                winRate: cWdl.winRate,
                goalsFor: cWdl.goalsFor,
                goalsAgainst: cWdl.goalsAgainst,
                trainingSessionsCount: cSessions.length,
                playerAttendanceRate: safePct(countStatus(cPlayerAtt, 'PRESENT'), cPlayerAtt.length),
                injuryRate: safePct(countStatus(cPlayerAtt, 'INJURED'), cPlayerAtt.length),
                coachAttendanceRate: safePct(countStatus(cCoachAtt, 'PRESENT'), cCoachAtt.length),
                avgAssessmentScore:
                    cAssess.length > 0
                        ? round2(cAssess.reduce((s: number, a: any) => s + Number(a.overallAverage || 0), 0) / cAssess.length)
                        : null,
                assessmentCoverageRate: safePct(cAssessedIds.size, cActivePlayers.length),
                avgSpeedKmh:
                    cPhysSpeeds.length > 0
                        ? round1(cPhysSpeeds.reduce((s: number, v: number) => s + v, 0) / cPhysSpeeds.length)
                        : null
            };
        });

        return {
            meta: {
                scopeLabel,
                startDate,
                endDate,
                termId: selectedTerm ? Number(selectedTerm.id) : null,
                previousTermName: previousTerm ? previousTerm.name : null,
                sessionId: selectedSession ? Number(selectedSession.id) : null,
                centreId: filterCentreId,
                categoryId: filterCategoryId,
                matchType: filterMatchType,
                filters: {
                    terms: allTerms.slice(0, 15).map((t) => ({
                        id: Number(t.id),
                        name: t.name,
                        sessionName: t.session?.name || null,
                        isCurrentActive: t.isCurrentActive,
                        startDate: toDateStr(t.startDate),
                        endDate: toDateStr(t.endDate)
                    })),
                    sessions: allSessions.slice(0, 8).map((s) => ({
                        id: Number(s.id),
                        name: s.name,
                        isCurrentActive: Boolean(s.isActive)
                    })),
                    categories: allCategories.map((c) => ({ id: Number(c.id), name: c.name })),
                    centres: allCentres.map((c) => ({ id: Number(c.id), code: c.code, name: c.name }))
                }
            },
            matchResults: {
                ...overallWdl,
                points: overallWdl.wins * 3 + overallWdl.draws,
                goalDifference: overallWdl.goalsFor - overallWdl.goalsAgainst,
                avgGoalsFor: safeAvg(overallWdl.goalsFor, overallWdl.played),
                avgGoalsAgainst: safeAvg(overallWdl.goalsAgainst, overallWdl.played),
                cleanSheets,
                cleanSheetRate: safePct(cleanSheets, overallWdl.played),
                failedToScore,
                failedToScoreRate: safePct(failedToScore, overallWdl.played),
                ...streaks,
                penaltyShootouts: {
                    total: shootoutMatches.length,
                    won: shootoutsWon,
                    lost: shootoutsLost
                },
                recentForm: [...outcomesAsc].reverse().slice(0, 10),
                splits: {
                    competitive: computeWdlSplit(outcomesAsc.filter((m) => m.matchType === 'COMPETITIVE')),
                    friendly: computeWdlSplit(outcomesAsc.filter((m) => m.matchType === 'FRIENDLY')),
                    home: computeWdlSplit(outcomesAsc.filter((m) => m.isHome)),
                    away: computeWdlSplit(outcomesAsc.filter((m) => !m.isHome))
                },
                opponentsH2H,
                byCategory
            },
            tactical: {
                finishing: {
                    shotsOnTargetFor,
                    shotsOnTargetAgainst,
                    missedChancesFor,
                    missedChancesAgainst,
                    shotConversionRate: safePct(overallWdl.goalsFor, shotsOnTargetFor),
                    penaltiesScored: penaltyGoals,
                    penaltiesMissed,
                    penaltyConversionRate: safePct(penaltyGoals, penaltyGoals + penaltiesMissed)
                },
                setPieces: {
                    cornersFor,
                    cornersAgainst,
                    freekicksFor,
                    freekicksAgainst,
                    dangerousFreekicksFor,
                    dangerousFreekicksAgainst,
                    openPlayGoals,
                    freekickGoals,
                    penaltyGoals,
                    ownGoalsConceded,
                    setPieceGoalShare: safePct(freekickGoals + penaltyGoals, totalLoggedPfaGoals)
                },
                goalkeeping: {
                    savesFor,
                    savesAgainst,
                    savesPerMatch: safeAvg(savesFor, overallWdl.played),
                    savePercentage: safePct(savesFor, savesFor + overallWdl.goalsAgainst),
                    shotsOnTargetFacedPerMatch: safeAvg(shotsOnTargetAgainst, overallWdl.played)
                },
                scoringTiming: {
                    firstHalfGoalsFor,
                    secondHalfGoalsFor,
                    firstHalfGoalsAgainst,
                    secondHalfGoalsAgainst
                },
                teamPlay: {
                    assistedGoals,
                    unassistedGoals,
                    assistShare: safePct(assistedGoals, totalLoggedPfaGoals),
                    uniqueGoalscorers: scorerGoalCounts.size,
                    topGoalDependencyRate: safePct(topScorerGoals, totalLoggedPfaGoals)
                },
                discipline: {
                    yellowCardsFor,
                    redCardsFor,
                    yellowCardsAgainst,
                    redCardsAgainst,
                    cardsPerMatchFor: safeAvg(yellowCardsFor + redCardsFor, overallWdl.played),
                    cardsPerMatchAgainst: safeAvg(yellowCardsAgainst + redCardsAgainst, overallWdl.played)
                }
            },
            squadRotation: {
                activeRosterCount: scopedActivePlayers.length,
                playersWithCapsCount: playersWithCaps.length,
                utilizationRate: safePct(playersWithCaps.length, scopedActivePlayers.length),
                zeroCapPlayersCount: zeroCapPlayers.length,
                avgMinutesPerActivePlayer: safeAvg(totalActiveMins, scopedActivePlayers.length),
                top5AvgMinutes,
                bottom5AvgMinutes,
                minutesEquityRatio: top5AvgMinutes > 0 ? round2(bottom5AvgMinutes / top5AvgMinutes) : 0,
                benchImpact: {
                    totalSubstitutions,
                    avgFirstSubMinute:
                        firstSubMinutes.length > 0
                            ? round1(firstSubMinutes.reduce((s, v) => s + v, 0) / firstSubMinutes.length)
                            : null,
                    substituteGoals,
                    substituteAssists
                },
                zeroCapPlayers: zeroCapPlayers.slice(0, 25)
            },
            training: {
                totalSessions: scopedSessions.length,
                concludedSessions: scopedSessions.filter((s: any) => String(s.status || '').toUpperCase() === 'COMPLETED').length,
                scheduledSessions: scopedSessions.filter((s: any) => String(s.status || '').toUpperCase() !== 'COMPLETED').length,
                playerAttendance: {
                    totalRecords: playerAttRows.length,
                    present: pPresent,
                    absent: pAbsent,
                    excused: pExcused,
                    injured: pInjured,
                    attendanceRate: safePct(pPresent, playerAttRows.length),
                    injuryRate: safePct(pInjured, playerAttRows.length)
                },
                coachAttendance: {
                    totalRecords: coachAttRows.length,
                    present: cPresent,
                    absent: cAbsent,
                    excused: cExcused,
                    attendanceRate: safePct(cPresent, coachAttRows.length)
                },
                attendanceCorrelation
            },
            development: {
                assessments: {
                    totalEvaluations: curAssess.length,
                    evaluatedPlayersCount: evaluatedPlayerIds.size,
                    activeRosterCount: scopedActivePlayers.length,
                    coverageRate: safePct(evaluatedPlayerIds.size, scopedActivePlayers.length),
                    currentTerm: currentAssessSummary,
                    previousTerm: previousAssessSummary,
                    deltas:
                        currentAssessSummary && previousAssessSummary
                            ? {
                                  technique: round2(currentAssessSummary.techniqueAvg - previousAssessSummary.techniqueAvg),
                                  insight: round2(currentAssessSummary.insightAvg - previousAssessSummary.insightAvg),
                                  speed: round2(currentAssessSummary.speedAvg - previousAssessSummary.speedAvg),
                                  overall: round2(currentAssessSummary.overallAvg - previousAssessSummary.overallAvg)
                              }
                            : null,
                    strongestPillar,
                    weakestPillar,
                    weakestSubMetric,
                    byCategory: assessmentsByCategory
                },
                physical: {
                    measuredPlayersCount: latestPhysByPlayer.size,
                    coverageRate: safePct(latestPhysByPlayer.size, scopedActivePlayers.length),
                    avgHeightCm: avgNonNull(physValues.map((v) => v.heightCm)),
                    avgWeightKg: avgNonNull(physValues.map((v) => v.weightKg)),
                    avgSpeedKmh: avgNonNull(physValues.map((v) => v.speedKmh)),
                    peakSpeedKmh: peakSpeedKmh !== null ? round1(peakSpeedKmh) : null,
                    byCategory: physicalByCategory
                }
            },
            centres: centreScorecards
        };
    }
}

export const teamPerformanceService = new TeamPerformanceService();
