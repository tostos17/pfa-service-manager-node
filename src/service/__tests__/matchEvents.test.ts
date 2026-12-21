import {
    computeActivePitchSquad,
    formatActionEventDescription,
    assertMatchCanRecordDetails,
    applyGoalScoreDelta
} from '../MatchService';
import { MatchActionType } from '../../model/MatchActionEvent';
import { Player } from '../../model/Player';
import { Substitution } from '../../model/Substitution';

const makePlayer = (id: number, firstName: string, lastName: string, jerseyNumber?: number): Player =>
    ({
        id,
        playerId: `P-${id}`,
        firstName,
        lastName,
        passportUrl: undefined,
        playerProfile: jerseyNumber !== undefined ? { position: 'MIDFIELDER', preferredJerseyNumber: jerseyNumber } : undefined
    } as unknown as Player);

describe('MatchService active pitch squad & action event helpers', () => {
    it('replaces subbed-out starter with subbed-in player in onPitchPlayers', () => {
        const p1 = makePlayer(1, 'Tobi', 'Ade', 9);
        const p2 = makePlayer(2, 'Chidi', 'Obi', 10);
        const p3 = makePlayer(3, 'Musa', 'Bello', 14);

        const sub1 = { id: 100, matchTime: '60', playerOut: p1, playerIn: p3 } as unknown as Substitution;

        const result = computeActivePitchSquad([p1, p2], [sub1]);

        expect(result.onPitchPlayers.map((p) => p.id)).toEqual([2, 3]);
        expect(result.onPitchPlayers.find((p) => p.id === 3)?.isSubstitute).toBe(true);
        expect(result.onPitchPlayers.find((p) => p.id === 2)?.isSubstitute).toBe(false);
        expect(result.substitutedOutPlayerIds).toEqual([1]);
        expect(result.startingLineupIds).toEqual([1, 2]);
    });

    it('handles chained substitutions (subbed-in player later subbed off) in order', () => {
        const p1 = makePlayer(1, 'Tobi', 'Ade', 9);
        const p2 = makePlayer(2, 'Chidi', 'Obi', 10);
        const p3 = makePlayer(3, 'Musa', 'Bello', 14);
        const p4 = makePlayer(4, 'Sadiq', 'Lawal', 17);

        const sub1 = { id: 10, matchTime: '55', playerOut: p1, playerIn: p3 } as unknown as Substitution;
        const sub2 = { id: 11, matchTime: '78', playerOut: p3, playerIn: p4 } as unknown as Substitution;

        // Pass out of order to verify chronological sorting by id
        const result = computeActivePitchSquad([p1, p2], [sub2, sub1]);

        expect(result.onPitchPlayers.map((p) => p.id)).toEqual([2, 4]);
        expect(result.substitutedOutPlayerIds.sort()).toEqual([1, 3]);
    });

    it('returns empty onPitchPlayers when no starting lineup was configured', () => {
        const p1 = makePlayer(1, 'Tobi', 'Ade', 9);
        const p3 = makePlayer(3, 'Musa', 'Bello', 14);
        const sub1 = { id: 10, matchTime: '60', playerOut: p1, playerIn: p3 } as unknown as Substitution;

        const result = computeActivePitchSquad([], [sub1]);

        expect(result.onPitchPlayers).toEqual([]);
        expect(result.startingLineupIds).toEqual([]);
    });

    it('formats action event descriptions for PFA Academy and Opponent', () => {
        expect(formatActionEventDescription(MatchActionType.MISSED_PENALTY, 'HOME', 'Tobi Ade')).toBe(
            'Missed Penalty by Tobi Ade (PFA Academy)'
        );
        expect(formatActionEventDescription(MatchActionType.MISSED_CHANCE, 'HOME', 'Chidi Obi')).toBe(
            'Missed Chance by Chidi Obi (PFA Academy)'
        );
        expect(formatActionEventDescription(MatchActionType.SHOT_ON_TARGET, 'HOME', 'Musa Bello')).toBe(
            'Shot on Target by Musa Bello (PFA Academy)'
        );
        expect(formatActionEventDescription(MatchActionType.SHOT_ON_TARGET, 'AWAY', null)).toBe(
            'Shot on Target for Opponent'
        );
        expect(formatActionEventDescription(MatchActionType.SAVE, 'HOME', 'Musa Bello')).toBe(
            'Save by Musa Bello (PFA Academy)'
        );
        expect(formatActionEventDescription(MatchActionType.SAVE, 'AWAY', null)).toBe(
            'Save for Opponent'
        );
    });
});

describe('MatchService post-match entry helpers', () => {
    it('allows recording details for live and concluded matches', () => {
        expect(() =>
            assertMatchCanRecordDetails({ status: 'FIRST_HALF', isLive: true, ended: false }, 'goal')
        ).not.toThrow();
        expect(() =>
            assertMatchCanRecordDetails({ status: 'COMPLETED', isLive: false, ended: true }, 'goal')
        ).not.toThrow();
    });

    it('rejects recording details for cancelled or unstarted scheduled matches', () => {
        expect(() =>
            assertMatchCanRecordDetails({ status: 'CANCELLED', isLive: false, ended: true }, 'goal')
        ).toThrow(/cancelled/i);
        expect(() =>
            assertMatchCanRecordDetails({ status: 'SCHEDULED', isLive: false, ended: false }, 'goal')
        ).toThrow(/live or mark it as completed/i);
    });

    it('calculates score deltas correctly for home/away and own goals', () => {
        // Home match, PFA goal scored
        expect(applyGoalScoreDelta({ isHomeMatch: true, homeTeamScore: 1, awayTeamScore: 0 }, false, 1)).toEqual({
            homeTeamScore: 2,
            awayTeamScore: 0
        });
        // Home match, PFA own goal
        expect(applyGoalScoreDelta({ isHomeMatch: true, homeTeamScore: 1, awayTeamScore: 0 }, true, 1)).toEqual({
            homeTeamScore: 1,
            awayTeamScore: 1
        });
        // Away match, PFA goal scored
        expect(applyGoalScoreDelta({ isHomeMatch: false, homeTeamScore: 2, awayTeamScore: 1 }, false, 1)).toEqual({
            homeTeamScore: 2,
            awayTeamScore: 2
        });
        // Away match, PFA own goal reverted (clamped >= 0)
        expect(applyGoalScoreDelta({ isHomeMatch: false, homeTeamScore: 0, awayTeamScore: 1 }, true, -1)).toEqual({
            homeTeamScore: 0,
            awayTeamScore: 1
        });
    });
});
