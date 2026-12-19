import { buildTermlyRankings, calculateMatchMinutesByPlayer, parseMatchMinute } from '../RankingsService';
import { Player } from '../../model/Player';
import { Match } from '../../model/Match';
import { Goal } from '../../model/Goal';
import { TrainingAttendance } from '../../model/TrainingAttendance';

const makePlayer = (id: number, firstName: string, lastName: string, centreId = 1): Player =>
    ({
        id,
        playerId: `PFA-${id}`,
        firstName,
        lastName,
        status: 'ACTIVE',
        centre: { id: centreId, code: centreId === 1 ? 'OWU' : 'AGB', name: centreId === 1 ? 'Owutu Centre' : 'Agbede Centre' },
        playerProfile: {
            position: 'FORWARD',
            preferredJerseyNumber: id + 6,
            category: { id: 1, name: 'U15' }
        }
    } as unknown as Player);

describe('RankingsService calculations', () => {
    it('parses match minutes including stoppage time', () => {
        expect(parseMatchMinute('23')).toBe(23);
        expect(parseMatchMinute('45+2')).toBe(45);
        expect(parseMatchMinute("67'")).toBe(67);
        expect(parseMatchMinute('HT')).toBe(45);
        expect(parseMatchMinute('FT')).toBe(90);
    });

    it('calculates exact match minutes for starters, subbed-off players, and substitutes', () => {
        const p1 = makePlayer(1, 'Tobi', 'Ade');
        const p2 = makePlayer(2, 'Chidi', 'Obi');
        const p3 = makePlayer(3, 'Musa', 'Bello');
        const p4 = makePlayer(4, 'Sadiq', 'Lawal');

        const match = {
            halfDuration: 40, // 80-minute youth match
            ended: true,
            isLive: false,
            status: 'COMPLETED',
            startingLineup: [p1, p2],
            substitutions: [
                { id: 1, matchTime: '55', playerOut: p1, playerIn: p3 },
                { id: 2, matchTime: '70', playerOut: p3, playerIn: p4 }
            ]
        } as unknown as Match;

        const mins = calculateMatchMinutesByPlayer(match);
        expect(mins.get(1)?.minutes).toBe(55); // starter subbed off at 55'
        expect(mins.get(2)?.minutes).toBe(80); // played full 80 mins
        expect(mins.get(3)?.minutes).toBe(15); // subbed in at 55', out at 70'
        expect(mins.get(4)?.minutes).toBe(10); // subbed in at 70', finished at 80'
    });

    it('builds all four termly rankings in descending order including zero-stat players', () => {
        const p1 = makePlayer(1, 'Tobi', 'Ade', 1);
        const p2 = makePlayer(2, 'Chidi', 'Obi', 1);
        const p3 = makePlayer(3, 'Musa', 'Bello', 1);

        const match = {
            halfDuration: 45,
            ended: true,
            isLive: false,
            status: 'COMPLETED',
            startingLineup: [p1, p2],
            substitutions: [{ id: 1, matchTime: '60', playerOut: p1, playerIn: p3 }]
        } as unknown as Match;

        const goals = [
            { id: 1, scorer: p1, assistPlayer: p2, isOwnGoal: false, isPenalty: false, isFreekick: false },
            { id: 2, scorer: p1, assistPlayer: p2, isOwnGoal: false, isPenalty: true, isFreekick: false },
            { id: 3, scorer: p3, assistPlayer: p1, isOwnGoal: false, isPenalty: false, isFreekick: false },
            // Own goal must be excluded from both scorer and assist counts
            { id: 4, scorer: p2, assistPlayer: p3, isOwnGoal: true, isPenalty: false, isFreekick: false }
        ] as unknown as Goal[];

        const attendances = [
            { id: 1, player: p3, trainingSession: { id: 10 }, status: 'PRESENT', attendeeType: 'PLAYER' },
            { id: 2, player: p3, trainingSession: { id: 11 }, status: 'PRESENT', attendeeType: 'PLAYER' },
            { id: 3, player: p3, trainingSession: { id: 12 }, status: 'PRESENT', attendeeType: 'PLAYER' },
            { id: 4, player: p2, trainingSession: { id: 10 }, status: 'PRESENT', attendeeType: 'PLAYER' },
            { id: 5, player: p2, trainingSession: { id: 11 }, status: 'PRESENT', attendeeType: 'PLAYER' }
        ] as unknown as TrainingAttendance[];

        const rankings = buildTermlyRankings({
            players: [p1, p2, p3],
            matches: [match],
            goals,
            trainingAttendances: attendances,
            totalSessionsByCentre: new Map([[1, 3]]),
            allCentresSessionCount: 1
        });

        // Top Scorers: p1 (2), p3 (1), p2 (0)
        expect(rankings.topScorers.map((r) => [r.playerDbId, r.goals])).toEqual([
            [1, 2],
            [3, 1],
            [2, 0]
        ]);

        // Top Assists: p2 (2), p1 (1), p3 (0)
        expect(rankings.topAssists.map((r) => [r.playerDbId, r.assists])).toEqual([
            [2, 2],
            [1, 1],
            [3, 0]
        ]);

        // Training Consistency: p3 (3/4 = 75%), p2 (2/4 = 50%), p1 (0/4 = 0%)
        expect(rankings.trainingConsistency.map((r) => [r.playerDbId, r.sessionsAttended, r.attendanceRate])).toEqual([
            [3, 3, 75],
            [2, 2, 50],
            [1, 0, 0]
        ]);

        // Most Minutes Played: p2 (90), p1 (60), p3 (30)
        expect(rankings.mostMinutesPlayed.map((r) => [r.playerDbId, r.minutesPlayed])).toEqual([
            [2, 90],
            [1, 60],
            [3, 30]
        ]);
    });
});
