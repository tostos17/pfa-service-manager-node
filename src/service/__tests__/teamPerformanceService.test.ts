import { AppDataSource } from '../../config/database';
import {
    computeStreaks,
    computeWdlSplit,
    inferMajorityCentreId,
    resolvePfaMatchOutcome,
    teamPerformanceService
} from '../TeamPerformanceService';
import { Term } from '../../model/Term';
import { Session } from '../../model/Session';
import { Category } from '../../model/Category';
import { Centre } from '../../model/Centre';

describe('TeamPerformanceService helpers & aggregation', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('resolves home and away match scores and penalty shootouts accurately', () => {
        const homeWin = resolvePfaMatchOutcome({
            id: 1,
            date: '2026-10-05',
            opponentName: 'Eagles FA',
            matchType: 'COMPETITIVE',
            isHomeMatch: true,
            isAwayMatch: false,
            homeTeamScore: 3,
            awayTeamScore: 1
        });
        expect(homeWin.pfaScore).toBe(3);
        expect(homeWin.oppScore).toBe(1);
        expect(homeWin.result).toBe('W');
        expect(homeWin.isHome).toBe(true);

        const awayLoss = resolvePfaMatchOutcome({
            id: 2,
            date: '2026-10-12',
            opponentName: 'Lions FA',
            matchType: 'FRIENDLY',
            isHomeMatch: false,
            isAwayMatch: true,
            homeTeamScore: 2,
            awayTeamScore: 1
        });
        expect(awayLoss.pfaScore).toBe(1);
        expect(awayLoss.oppScore).toBe(2);
        expect(awayLoss.result).toBe('L');
        expect(awayLoss.isHome).toBe(false);
    });

    test('computes WDL splits, win rate, PPG, and streaks correctly', () => {
        const matches = [
            resolvePfaMatchOutcome({ id: 1, date: '2026-10-01', opponentName: 'A', matchType: 'COMPETITIVE', isHomeMatch: true, isAwayMatch: false, homeTeamScore: 2, awayTeamScore: 0 }),
            resolvePfaMatchOutcome({ id: 2, date: '2026-10-08', opponentName: 'B', matchType: 'COMPETITIVE', isHomeMatch: true, isAwayMatch: false, homeTeamScore: 1, awayTeamScore: 2 }),
            resolvePfaMatchOutcome({ id: 3, date: '2026-10-15', opponentName: 'C', matchType: 'FRIENDLY', isHomeMatch: true, isAwayMatch: false, homeTeamScore: 1, awayTeamScore: 1 }),
            resolvePfaMatchOutcome({ id: 4, date: '2026-10-22', opponentName: 'D', matchType: 'COMPETITIVE', isHomeMatch: true, isAwayMatch: false, homeTeamScore: 4, awayTeamScore: 0 }),
            resolvePfaMatchOutcome({ id: 5, date: '2026-10-29', opponentName: 'E', matchType: 'COMPETITIVE', isHomeMatch: true, isAwayMatch: false, homeTeamScore: 2, awayTeamScore: 1 })
        ];

        const split = computeWdlSplit(matches);
        expect(split).toMatchObject({
            played: 5,
            wins: 3,
            draws: 1,
            losses: 1,
            goalsFor: 10,
            goalsAgainst: 4,
            winRate: 60,
            ppg: 2
        });

        const streaks = computeStreaks(matches);
        expect(streaks.currentStreak).toEqual({ type: 'W', count: 2 });
        expect(streaks.unbeatenStreak).toBe(3);
        expect(streaks.longestWinStreak).toBe(2);
    });

    test('infers majority centre ID for legacy matches without explicit centre_id', () => {
        expect(inferMajorityCentreId([1, 2, 1, 1, null])).toBe(1);
        expect(inferMajorityCentreId([null, undefined])).toBeNull();
    });

    test('aggregates all 6 management performance pillars cleanly', async () => {
        const mockTerms = [
            { id: 2, name: 'Development Phase', startDate: '2026-09-01', endDate: '2026-12-20', isCurrentActive: true, session: { name: '2026/2027' } },
            { id: 1, name: 'Foundation Phase', startDate: '2026-05-01', endDate: '2026-08-31', isCurrentActive: false, session: { name: '2026/2027' } }
        ];
        const mockSessions = [{ id: 1, name: '2026/2027', startDate: '2026-05-01', endDate: '2026-12-20', isActive: true }];
        const mockCategories = [{ id: 1, name: 'U15' }];
        const mockCentres = [{ id: 1, code: 'OWU', name: 'Owutu Centre', isActive: true }];

        jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
            if (entity === Term) return { find: jest.fn().mockResolvedValue(mockTerms) } as any;
            if (entity === Session) return { find: jest.fn().mockResolvedValue(mockSessions) } as any;
            if (entity === Category) return { find: jest.fn().mockResolvedValue(mockCategories) } as any;
            if (entity === Centre) return { find: jest.fn().mockResolvedValue(mockCentres) } as any;
            return {} as any;
        });

        jest.spyOn(AppDataSource, 'query')
            // 1. rawMatches
            .mockResolvedValueOnce([
                {
                    id: 100,
                    date: '2026-10-10',
                    opponentName: 'Rivals FC',
                    categoryId: 1,
                    categoryName: 'U15',
                    centreId: 1,
                    centreName: 'Owutu Centre',
                    matchType: 'COMPETITIVE',
                    isHomeMatch: true,
                    isAwayMatch: false,
                    homeTeamScore: 2,
                    awayTeamScore: 0,
                    isPenaltyShootout: false,
                    homeTeamPenaltyScore: 0,
                    awayTeamPenaltyScore: 0,
                    halfDuration: 45,
                    ended: true,
                    isLive: false,
                    status: 'COMPLETED',
                    currentHalfStart: null
                }
            ])
            // 2. lineups
            .mockResolvedValueOnce([{ matchId: 100, playerId: 10, centreId: 1 }])
            // 3. subs
            .mockResolvedValueOnce([{ matchId: 100, matchTime: '60', playerInId: 11, playerOutId: 10 }])
            // 4. goals
            .mockResolvedValueOnce([
                { matchId: 100, matchTime: '22', scorerId: 10, assistPlayerId: null, isFreekick: false, isPenalty: false, isOwnGoal: false },
                { matchId: 100, matchTime: '75', scorerId: 11, assistPlayerId: 10, isFreekick: true, isPenalty: false, isOwnGoal: false }
            ])
            // 5. actions
            .mockResolvedValueOnce([
                { actionType: 'SHOT_ON_TARGET', team: 'HOME' },
                { actionType: 'SHOT_ON_TARGET', team: 'HOME' },
                { actionType: 'SHOT_ON_TARGET', team: 'HOME' },
                { actionType: 'SHOT_ON_TARGET', team: 'HOME' },
                { actionType: 'SAVE', team: 'HOME' },
                { actionType: 'SAVE', team: 'HOME' }
            ])
            // 6. corners
            .mockResolvedValueOnce([{ team: 'HOME' }, { team: 'AWAY' }])
            // 7. freekicks
            .mockResolvedValueOnce([{ team: 'HOME', dangerousPosition: true }])
            // 8. cards
            .mockResolvedValueOnce([{ cardType: 'YELLOW', team: 'HOME' }])
            // 9. conceded states
            .mockResolvedValueOnce([])
            // 10. active players (player 10, 11 played; player 12 has 0 caps)
            .mockResolvedValueOnce([
                { id: 10, playerId: 'p-10', firstName: 'Tunde', lastName: 'Ade', centreId: 1, centreName: 'Owutu Centre', categoryId: 1, categoryName: 'U15', position: 'FORWARD' },
                { id: 11, playerId: 'p-11', firstName: 'Chidi', lastName: 'Obi', centreId: 1, centreName: 'Owutu Centre', categoryId: 1, categoryName: 'U15', position: 'MIDFIELDER' },
                { id: 12, playerId: 'p-12', firstName: 'Seyi', lastName: 'Bello', centreId: 1, centreName: 'Owutu Centre', categoryId: 1, categoryName: 'U15', position: 'DEFENDER' }
            ])
            // 11. training sessions
            .mockResolvedValueOnce([{ id: 50, centreId: 1, scope: 'CENTRE', status: 'COMPLETED', date: '2026-10-08' }])
            // 12. training attendance
            .mockResolvedValueOnce([
                { attendeeType: 'PLAYER', status: 'PRESENT', playerId: 10, coachId: null, centreId: 1, categoryId: 1 },
                { attendeeType: 'PLAYER', status: 'INJURED', playerId: 12, coachId: null, centreId: 1, categoryId: 1 },
                { attendeeType: 'COACH', status: 'PRESENT', playerId: null, coachId: 5, centreId: 1, categoryId: null }
            ])
            // 13. current term assessments
            .mockResolvedValueOnce([
                { playerId: 10, centreId: 1, categoryId: 1, categoryName: 'U15', ballControl: 5, passing: 4, scanning: 4, decision: 4, positionalPlay: 4, sprint: 5, agility: 4, totalScore: 30, overallAverage: 4.29 }
            ])
            // 14. previous term assessments
            .mockResolvedValueOnce([
                { playerId: 10, centreId: 1, categoryId: 1, ballControl: 4, passing: 3, scanning: 3, decision: 3, positionalPlay: 3, sprint: 4, agility: 4, totalScore: 24, overallAverage: 3.43 }
            ])
            // 15. physical records
            .mockResolvedValueOnce([
                { playerId: 10, centreId: 1, categoryId: 1, categoryName: 'U15', heightCm: 170, weightKg: 60, speedKmh: 28.5, recordedDate: '2026-10-05' }
            ]);

        const overview = await teamPerformanceService.getOverview({});

        expect(overview.matchResults.wins).toBe(1);
        expect(overview.matchResults.cleanSheets).toBe(1);
        expect(overview.tactical.finishing.shotConversionRate).toBe(50);
        expect(overview.tactical.goalkeeping.savePercentage).toBe(100);
        expect(overview.tactical.scoringTiming.firstHalfGoalsFor).toBe(1);
        expect(overview.tactical.scoringTiming.secondHalfGoalsFor).toBe(1);
        expect(overview.squadRotation.utilizationRate).toBe(66.7);
        expect(overview.squadRotation.zeroCapPlayersCount).toBe(1);
        expect(overview.squadRotation.benchImpact.substituteGoals).toBe(1);
        expect(overview.training.playerAttendance.attendanceRate).toBe(50);
        expect(overview.training.playerAttendance.injuryRate).toBe(50);
        expect(overview.training.coachAttendance.attendanceRate).toBe(100);
        expect(overview.development.assessments.deltas?.overall).toBe(0.86);
        expect(overview.development.physical.peakSpeedKmh).toBe(28.5);
        expect(overview.centres).toHaveLength(1);
        expect(overview.centres[0].winRate).toBe(100);
    });
});
