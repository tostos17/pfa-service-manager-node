import {
    validatePhysicalMetricsInput,
    validateRecordedDate,
    computeBmi,
    buildPlayerDevelopmentSummary,
    PhysicalRecordDto
} from '../PhysicalMetricService';

const makeRecord = (overrides: Partial<PhysicalRecordDto> & { id: number; recordedDate: string }): PhysicalRecordDto => ({
    id: overrides.id,
    playerDbId: 101,
    playerId: 'PFA-101',
    playerName: 'Samuel Adeyemi',
    category: 'U13',
    centreId: 1,
    centreCode: 'OWU',
    centreName: 'Owutu Centre',
    recordedDate: overrides.recordedDate,
    recordedByName: overrides.recordedByName ?? 'Coach Musa',
    weightKg: overrides.weightKg ?? null,
    heightCm: overrides.heightCm ?? null,
    speedKmh: overrides.speedKmh ?? null,
    bmi: computeBmi(overrides.weightKg ?? null, overrides.heightCm ?? null),
    notes: overrides.notes ?? null,
    createdAt: new Date('2026-01-01T10:00:00Z')
});

describe('Physical Metric Validation & Independent Measurement Support', () => {
    it('accepts weight alone without height or speed', () => {
        const result = validatePhysicalMetricsInput({ weightKg: 48.356 });
        expect(result).toEqual({ weightKg: 48.36, heightCm: null, speedKmh: null });
    });

    it('accepts height alone without weight or speed', () => {
        const result = validatePhysicalMetricsInput({ heightCm: '154.5', weightKg: '', speedKmh: null });
        expect(result).toEqual({ weightKg: null, heightCm: 154.5, speedKmh: null });
    });

    it('accepts speed alone (including fallback `speed` field)', () => {
        const result = validatePhysicalMetricsInput({ speed: 24.75 });
        expect(result).toEqual({ weightKg: null, heightCm: null, speedKmh: 24.75 });
    });

    it('accepts partial combinations or all three measurements together', () => {
        expect(validatePhysicalMetricsInput({ weightKg: 51, heightCm: 160 })).toEqual({
            weightKg: 51,
            heightCm: 160,
            speedKmh: null
        });

        expect(validatePhysicalMetricsInput({ weightKg: 51.2, heightCm: 160.5, speedKmh: 25.4 })).toEqual({
            weightKg: 51.2,
            heightCm: 160.5,
            speedKmh: 25.4
        });
    });

    it('rejects submissions when all three metrics are omitted or blank', () => {
        expect(() => validatePhysicalMetricsInput({})).toThrow(
            'Please provide at least one measurement (weight, height, or speed).'
        );
        expect(() => validatePhysicalMetricsInput({ weightKg: '', heightCm: null, speedKmh: undefined })).toThrow(
            'Please provide at least one measurement (weight, height, or speed).'
        );
    });

    it('rejects out-of-range or non-numeric measurement values', () => {
        expect(() => validatePhysicalMetricsInput({ weightKg: 0 })).toThrow('Weight (kg)');
        expect(() => validatePhysicalMetricsInput({ weightKg: 300 })).toThrow('Weight (kg)');
        expect(() => validatePhysicalMetricsInput({ heightCm: -10 })).toThrow('Height (cm)');
        expect(() => validatePhysicalMetricsInput({ heightCm: 280 })).toThrow('Height (cm)');
        expect(() => validatePhysicalMetricsInput({ speedKmh: 60 })).toThrow('Speed (km/h)');
        expect(() => validatePhysicalMetricsInput({ speedKmh: 'fast' })).toThrow('Speed (km/h)');
    });

    it('validates recordedDate strictly as a valid YYYY-MM-DD calendar date', () => {
        expect(validateRecordedDate('2026-09-15')).toBe('2026-09-15');
        expect(() => validateRecordedDate('')).toThrow('Measurement date is required.');
        expect(() => validateRecordedDate('15/09/2026')).toThrow('YYYY-MM-DD');
        expect(() => validateRecordedDate('2026-02-30')).toThrow('not a valid calendar date');
    });
});

describe('Player Physical Development Timeline Aggregation', () => {
    it('tracks independent timelines for weight, height, and speed taken on different dates', () => {
        // Deliberately unsorted input to verify chronological ordering
        const records: PhysicalRecordDto[] = [
            makeRecord({ id: 4, recordedDate: '2026-06-10', speedKmh: 25.5, notes: '30m sprint' }),
            makeRecord({ id: 1, recordedDate: '2026-01-10', weightKg: 42.0, heightCm: 148.0 }),
            makeRecord({ id: 3, recordedDate: '2026-04-05', weightKg: 43.5 }),
            makeRecord({ id: 2, recordedDate: '2026-02-14', speedKmh: 23.0 }),
            makeRecord({ id: 5, recordedDate: '2026-07-01', heightCm: 152.0, weightKg: 45.0 })
        ];

        const summary = buildPlayerDevelopmentSummary(records);

        expect(summary.totalRecords).toBe(5);
        expect(summary.lastRecordedDate).toBe('2026-07-01');
        // Latest BMI uses latest weight (45.0) and latest height (152.0): 45 / (1.52^2) = 19.477 -> 19.5
        expect(summary.latestBmi).toBe(19.5);

        // Weight series: 3 independent entries
        expect(summary.series.weight.map((p) => p.date)).toEqual(['2026-01-10', '2026-04-05', '2026-07-01']);
        expect(summary.metrics.weight.count).toBe(3);
        expect(summary.metrics.weight.baseline).toEqual({ value: 42, date: '2026-01-10', recordId: 1 });
        expect(summary.metrics.weight.previous).toEqual({ value: 43.5, date: '2026-04-05', recordId: 3 });
        expect(summary.metrics.weight.latest).toEqual({ value: 45, date: '2026-07-01', recordId: 5 });
        expect(summary.metrics.weight.changeFromPrevious).toBe(1.5);
        expect(summary.metrics.weight.changeFromBaseline).toBe(3);
        expect(summary.metrics.weight.percentChangeFromBaseline).toBe(7.1);

        // Height series: 2 entries
        expect(summary.series.height.map((p) => p.value)).toEqual([148, 152]);
        expect(summary.metrics.height.changeFromBaseline).toBe(4);
        expect(summary.metrics.height.min).toBe(148);
        expect(summary.metrics.height.max).toBe(152);

        // Speed series: 2 entries on totally separate dates from height/weight
        expect(summary.series.speed.map((p) => p.date)).toEqual(['2026-02-14', '2026-06-10']);
        expect(summary.metrics.speed.latest?.value).toBe(25.5);
        expect(summary.metrics.speed.changeFromPrevious).toBe(2.5);
        expect(summary.metrics.speed.changeFromBaseline).toBe(2.5);

        // Full records array returned newest-first for UI table display
        expect(summary.records.map((r) => r.id)).toEqual([5, 4, 3, 2, 1]);
    });

    it('handles players with zero or single measurements gracefully', () => {
        const empty = buildPlayerDevelopmentSummary([]);
        expect(empty.totalRecords).toBe(0);
        expect(empty.latestBmi).toBeNull();
        expect(empty.metrics.weight.latest).toBeNull();
        expect(empty.metrics.height.latest).toBeNull();
        expect(empty.metrics.speed.latest).toBeNull();

        const singleSpeed = buildPlayerDevelopmentSummary([
            makeRecord({ id: 9, recordedDate: '2026-05-01', speedKmh: 22.4 })
        ]);
        expect(singleSpeed.totalRecords).toBe(1);
        expect(singleSpeed.latestBmi).toBeNull();
        expect(singleSpeed.metrics.speed.latest?.value).toBe(22.4);
        expect(singleSpeed.metrics.speed.changeFromPrevious).toBeNull();
        expect(singleSpeed.metrics.speed.changeFromBaseline).toBeNull();
        expect(singleSpeed.metrics.weight.count).toBe(0);
    });
});
