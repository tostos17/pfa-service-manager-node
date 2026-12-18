import { computeAssessmentMetrics, getPerformanceBand } from '../AssessmentService';

describe('Assessment Metrics Computation', () => {
    it('computes Technique, Insight, Speed averages, totalScore (/35), and overallAverage (/5)', () => {
        const result = computeAssessmentMetrics({
            ballControl: 4,
            passing: 5,
            scanning: 3,
            decision: 4,
            positionalPlay: 5,
            sprint: 4,
            agility: 3
        });

        expect(result.techniqueAvg).toBe(4.5);
        expect(result.insightAvg).toBe(4);
        expect(result.speedAvg).toBe(3.5);
        expect(result.totalScore).toBe(28);
        expect(result.overallAverage).toBe(4);
        expect(result.performanceBand).toBe('Proficient');
    });

    it('rejects scores outside the 1-5 integer range', () => {
        expect(() =>
            computeAssessmentMetrics({
                ballControl: 0,
                passing: 3,
                scanning: 3,
                decision: 3,
                positionalPlay: 3,
                sprint: 3,
                agility: 3
            })
        ).toThrow('Ball Control score must be a whole number between 1 and 5.');

        expect(() =>
            computeAssessmentMetrics({
                ballControl: 3,
                passing: 6,
                scanning: 3,
                decision: 3,
                positionalPlay: 3,
                sprint: 3,
                agility: 3
            })
        ).toThrow('Passing score must be a whole number between 1 and 5.');
    });

    it('maps average scores to the official 1-5 rating bands', () => {
        expect(getPerformanceBand(4.71)).toBe('Outstanding');
        expect(getPerformanceBand(3.85)).toBe('Proficient');
        expect(getPerformanceBand(3.0)).toBe('Competent');
        expect(getPerformanceBand(2.0)).toBe('Developing');
        expect(getPerformanceBand(1.2)).toBe('Needs Improvement');
    });
});
