import { EntityManager } from 'typeorm';
import { AppDataSource } from '../config/database';
import { PlayerPhysicalRecord } from '../model/PlayerPhysicalRecord';
import { Player } from '../model/Player';
import { PlayerProfile } from '../model/PlayerProfile';
import { User } from '../model/User';
import { AppError } from '../error/AppError';
import { centreService } from './CentreService';

export interface PhysicalMetricValuesInput {
    weightKg?: number | string | null;
    heightCm?: number | string | null;
    speedKmh?: number | string | null;
    speed?: number | string | null;
}

export interface CreatePhysicalRecordPayload extends PhysicalMetricValuesInput {
    playerId: number | string;
    recordedDate: string;
    recordedByName?: string;
    notes?: string | null;
}

export interface PhysicalRecordDto {
    id: number;
    playerDbId: number | null;
    playerId: string | null;
    playerName: string;
    category: string;
    centreId: number | null;
    centreCode: string | null;
    centreName: string | null;
    recordedDate: string;
    recordedByName: string;
    weightKg: number | null;
    heightCm: number | null;
    speedKmh: number | null;
    bmi: number | null;
    notes: string | null;
    createdAt: Date;
}

export interface MetricDataPoint {
    id: number;
    date: string;
    value: number;
    notes: string | null;
    recordedByName: string;
}

export interface MetricSummary {
    count: number;
    latest: { value: number; date: string; recordId: number } | null;
    previous: { value: number; date: string; recordId: number } | null;
    baseline: { value: number; date: string; recordId: number } | null;
    changeFromPrevious: number | null;
    changeFromBaseline: number | null;
    percentChangeFromBaseline: number | null;
    min: number | null;
    max: number | null;
}

export interface PlayerDevelopmentSummary {
    totalRecords: number;
    lastRecordedDate: string | null;
    latestBmi: number | null;
    metrics: {
        weight: MetricSummary;
        height: MetricSummary;
        speed: MetricSummary;
    };
    series: {
        weight: MetricDataPoint[];
        height: MetricDataPoint[];
        speed: MetricDataPoint[];
    };
    records: PhysicalRecordDto[];
}

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const round2 = (val: number): number => Math.round(val * 100) / 100;
const round1 = (val: number): number => Math.round(val * 10) / 10;

export function parseOptionalMetric(
    raw: number | string | null | undefined,
    label: string,
    minExclusive: number,
    maxInclusive: number
): number | null {
    if (raw === undefined || raw === null) return null;
    if (typeof raw === 'string' && raw.trim() === '') return null;

    const num = Number(raw);
    if (!Number.isFinite(num) || num <= minExclusive || num > maxInclusive) {
        throw new AppError(
            `${label} must be a valid number greater than ${minExclusive} and at most ${maxInclusive}.`,
            400,
            'Bad Request'
        );
    }
    return round2(num);
}

export function validateRecordedDate(raw: string | undefined | null): string {
    if (!raw || typeof raw !== 'string') {
        throw new AppError('Measurement date is required.', 400, 'Bad Request');
    }
    const trimmed = raw.trim();
    if (!DATE_REGEX.test(trimmed)) {
        throw new AppError('Measurement date must be in YYYY-MM-DD format.', 400, 'Bad Request');
    }
    const [year, month, day] = trimmed.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (
        parsed.getUTCFullYear() !== year ||
        parsed.getUTCMonth() + 1 !== month ||
        parsed.getUTCDate() !== day
    ) {
        throw new AppError('Measurement date is not a valid calendar date.', 400, 'Bad Request');
    }
    return trimmed;
}

export function validatePhysicalMetricsInput(input: PhysicalMetricValuesInput): {
    weightKg: number | null;
    heightCm: number | null;
    speedKmh: number | null;
} {
    const rawSpeed = input.speedKmh !== undefined ? input.speedKmh : input.speed;

    const weightKg = parseOptionalMetric(input.weightKg, 'Weight (kg)', 0, 250);
    const heightCm = parseOptionalMetric(input.heightCm, 'Height (cm)', 0, 260);
    const speedKmh = parseOptionalMetric(rawSpeed, 'Speed (km/h)', 0, 50);

    if (weightKg === null && heightCm === null && speedKmh === null) {
        throw new AppError(
            'Please provide at least one measurement (weight, height, or speed).',
            400,
            'Bad Request'
        );
    }

    return { weightKg, heightCm, speedKmh };
}

export function computeBmi(weightKg: number | null | undefined, heightCm: number | null | undefined): number | null {
    if (weightKg === null || weightKg === undefined || heightCm === null || heightCm === undefined) {
        return null;
    }
    const w = Number(weightKg);
    const h = Number(heightCm);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
        return null;
    }
    const heightM = h / 100;
    return round1(w / (heightM * heightM));
}

function compareRecordsAsc(a: PhysicalRecordDto, b: PhysicalRecordDto): number {
    if (a.recordedDate !== b.recordedDate) {
        return a.recordedDate < b.recordedDate ? -1 : 1;
    }
    return a.id - b.id;
}

function buildMetricSummary(
    sortedAsc: PhysicalRecordDto[],
    field: 'weightKg' | 'heightCm' | 'speedKmh'
): { summary: MetricSummary; series: MetricDataPoint[] } {
    const series: MetricDataPoint[] = [];

    for (const rec of sortedAsc) {
        const val = rec[field];
        if (val !== null && val !== undefined && Number.isFinite(Number(val))) {
            series.push({
                id: rec.id,
                date: rec.recordedDate,
                value: round2(Number(val)),
                notes: rec.notes,
                recordedByName: rec.recordedByName
            });
        }
    }

    if (series.length === 0) {
        return {
            series,
            summary: {
                count: 0,
                latest: null,
                previous: null,
                baseline: null,
                changeFromPrevious: null,
                changeFromBaseline: null,
                percentChangeFromBaseline: null,
                min: null,
                max: null
            }
        };
    }

    const baselinePoint = series[0];
    const latestPoint = series[series.length - 1];
    const previousPoint = series.length >= 2 ? series[series.length - 2] : null;

    const changeFromPrevious = previousPoint ? round2(latestPoint.value - previousPoint.value) : null;
    const changeFromBaseline = series.length >= 2 ? round2(latestPoint.value - baselinePoint.value) : null;
    const percentChangeFromBaseline =
        series.length >= 2 && baselinePoint.value > 0
            ? round1(((latestPoint.value - baselinePoint.value) / baselinePoint.value) * 100)
            : null;

    let min = series[0].value;
    let max = series[0].value;
    for (const pt of series) {
        if (pt.value < min) min = pt.value;
        if (pt.value > max) max = pt.value;
    }

    return {
        series,
        summary: {
            count: series.length,
            latest: { value: latestPoint.value, date: latestPoint.date, recordId: latestPoint.id },
            previous: previousPoint
                ? { value: previousPoint.value, date: previousPoint.date, recordId: previousPoint.id }
                : null,
            baseline: { value: baselinePoint.value, date: baselinePoint.date, recordId: baselinePoint.id },
            changeFromPrevious,
            changeFromBaseline,
            percentChangeFromBaseline,
            min,
            max
        }
    };
}

export function buildPlayerDevelopmentSummary(records: PhysicalRecordDto[]): PlayerDevelopmentSummary {
    const sortedAsc = [...records].sort(compareRecordsAsc);
    const sortedDesc = [...sortedAsc].reverse();

    const weight = buildMetricSummary(sortedAsc, 'weightKg');
    const height = buildMetricSummary(sortedAsc, 'heightCm');
    const speed = buildMetricSummary(sortedAsc, 'speedKmh');

    const latestBmi = computeBmi(weight.summary.latest?.value ?? null, height.summary.latest?.value ?? null);

    return {
        totalRecords: sortedDesc.length,
        lastRecordedDate: sortedDesc.length > 0 ? sortedDesc[0].recordedDate : null,
        latestBmi,
        metrics: {
            weight: weight.summary,
            height: height.summary,
            speed: speed.summary
        },
        series: {
            weight: weight.series,
            height: height.series,
            speed: speed.series
        },
        records: sortedDesc
    };
}

export class PhysicalMetricService {
    private tableEnsured = false;

    async ensureTableExists(): Promise<void> {
        if (this.tableEnsured || !AppDataSource.isInitialized) return;
        await AppDataSource.query(`
            CREATE TABLE IF NOT EXISTS player_physical_records (
                id                  BIGSERIAL PRIMARY KEY,
                player_id           BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
                centre_id           BIGINT NOT NULL REFERENCES centres(id) ON DELETE RESTRICT,
                recorded_date       DATE NOT NULL,
                recorded_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
                recorded_by_name    VARCHAR(120),
                weight_kg           NUMERIC(6, 2) CHECK (weight_kg IS NULL OR (weight_kg > 0 AND weight_kg <= 250)),
                height_cm           NUMERIC(6, 2) CHECK (height_cm IS NULL OR (height_cm > 0 AND height_cm <= 260)),
                speed_kmh           NUMERIC(6, 2) CHECK (speed_kmh IS NULL OR (speed_kmh > 0 AND speed_kmh <= 50)),
                notes               TEXT,
                created_at          TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at          TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT chk_physical_at_least_one_metric CHECK (
                    weight_kg IS NOT NULL OR height_cm IS NOT NULL OR speed_kmh IS NOT NULL
                )
            )
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_physical_records_player_date
                ON player_physical_records (player_id, recorded_date DESC, id DESC)
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_physical_records_centre_date
                ON player_physical_records (centre_id, recorded_date DESC)
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_physical_records_date
                ON player_physical_records (recorded_date DESC)
        `);
        this.tableEnsured = true;
    }

    private async resolveRecorder(
        userId?: number,
        providedName?: string
    ): Promise<{ user: User | null; name: string }> {
        if (!userId) {
            return { user: null, name: providedName?.trim() || 'Academy Coach' };
        }
        const user = await AppDataSource.getRepository(User).findOne({
            where: { id: userId },
            relations: ['coach', 'director', 'admin']
        });

        if (providedName && providedName.trim()) {
            return { user, name: providedName.trim() };
        }

        if (user?.coach) {
            return { user, name: `${user.coach.firstName} ${user.coach.lastName}`.trim() };
        }
        if (user?.director) {
            return { user, name: `${user.director.firstName} ${user.director.lastName}`.trim() };
        }
        if (user?.admin) {
            return { user, name: `${user.admin.firstName} ${user.admin.lastName}`.trim() };
        }
        return { user, name: user?.username || 'Academy Coach' };
    }

    private async findPlayerByIdentifier(identifier: number | string, manager?: EntityManager): Promise<Player | null> {
        const playerRepo = manager ? manager.getRepository(Player) : AppDataSource.getRepository(Player);
        const relations = ['centre', 'playerProfile', 'playerProfile.category'];

        let player = await playerRepo.findOne({
            where: { playerId: String(identifier) },
            relations
        });

        if (!player) {
            const numId = Number(identifier);
            if (!isNaN(numId) && Number.isInteger(numId)) {
                player = await playerRepo.findOne({
                    where: { id: numId },
                    relations
                });
            }
        }
        return player;
    }

    private async syncLatestProfileBiometrics(playerDbId: number, manager?: EntityManager): Promise<void> {
        const recordRepo = manager
            ? manager.getRepository(PlayerPhysicalRecord)
            : AppDataSource.getRepository(PlayerPhysicalRecord);
        const profileRepo = manager
            ? manager.getRepository(PlayerProfile)
            : AppDataSource.getRepository(PlayerProfile);

        const profile = await profileRepo.findOne({ where: { player_id: playerDbId } });
        if (!profile) return;

        const latestWeight = await recordRepo
            .createQueryBuilder('r')
            .where('r.player_id = :playerId', { playerId: playerDbId })
            .andWhere('r.weight_kg IS NOT NULL')
            .orderBy('r.recorded_date', 'DESC')
            .addOrderBy('r.id', 'DESC')
            .getOne();

        const latestHeight = await recordRepo
            .createQueryBuilder('r')
            .where('r.player_id = :playerId', { playerId: playerDbId })
            .andWhere('r.height_cm IS NOT NULL')
            .orderBy('r.recorded_date', 'DESC')
            .addOrderBy('r.id', 'DESC')
            .getOne();

        let dirty = false;
        if (latestWeight && latestWeight.weightKg !== null && latestWeight.weightKg !== undefined) {
            const val = Number(latestWeight.weightKg);
            if (Number(profile.weightKg) !== val) {
                profile.weightKg = val;
                dirty = true;
            }
        }
        if (latestHeight && latestHeight.heightCm !== null && latestHeight.heightCm !== undefined) {
            const val = Number(latestHeight.heightCm);
            if (Number(profile.heightCm) !== val) {
                profile.heightCm = val;
                dirty = true;
            }
        }

        if (dirty) {
            await profileRepo.save(profile);
        }
    }

    mapToDto(record: PlayerPhysicalRecord): PhysicalRecordDto {
        const weightKg =
            record.weightKg !== null && record.weightKg !== undefined ? round2(Number(record.weightKg)) : null;
        const heightCm =
            record.heightCm !== null && record.heightCm !== undefined ? round2(Number(record.heightCm)) : null;
        const speedKmh =
            record.speedKmh !== null && record.speedKmh !== undefined ? round2(Number(record.speedKmh)) : null;

        return {
            id: Number(record.id),
            playerDbId: record.player ? Number(record.player.id) : null,
            playerId: record.player ? record.player.playerId : null,
            playerName: record.player ? `${record.player.firstName} ${record.player.lastName}`.trim() : 'Unknown',
            category: record.player?.playerProfile?.category?.name || 'GENERAL',
            centreId: record.centre ? Number(record.centre.id) : null,
            centreCode: record.centre ? record.centre.code : null,
            centreName: record.centre ? record.centre.name : null,
            recordedDate: record.recordedDate,
            recordedByName: record.recordedByName || 'Academy Coach',
            weightKg,
            heightCm,
            speedKmh,
            bmi: computeBmi(weightKg, heightCm),
            notes: record.notes || null,
            createdAt: record.createdAt
        };
    }

    async getEligiblePlayers(filter: { centreId?: number; category?: string }) {
        await this.ensureTableExists();
        const qb = AppDataSource.getRepository(Player)
            .createQueryBuilder('player')
            .leftJoinAndSelect('player.centre', 'centre')
            .leftJoinAndSelect('player.playerProfile', 'profile')
            .leftJoinAndSelect('profile.category', 'category')
            .where("UPPER(COALESCE(player.status, 'ACTIVE')) = 'ACTIVE'")
            .orderBy('player.firstName', 'ASC')
            .addOrderBy('player.lastName', 'ASC');

        if (filter.centreId !== undefined && !isNaN(filter.centreId)) {
            qb.andWhere('centre.id = :centreId', { centreId: filter.centreId });
        }

        if (filter.category && filter.category.trim() !== '') {
            qb.andWhere("UPPER(COALESCE(category.name, '')) = :cat", {
                cat: filter.category.trim().toUpperCase()
            });
        }

        const players = await qb.getMany();
        if (players.length === 0) return [];

        const playerIds = players.map((p) => Number(p.id));
        const allRecords = await AppDataSource.getRepository(PlayerPhysicalRecord)
            .createQueryBuilder('r')
            .leftJoinAndSelect('r.player', 'player')
            .leftJoinAndSelect('r.centre', 'centre')
            .where('player.id IN (:...playerIds)', { playerIds })
            .orderBy('r.recordedDate', 'ASC')
            .addOrderBy('r.id', 'ASC')
            .getMany();

        const grouped = new Map<number, PhysicalRecordDto[]>();
        for (const r of allRecords) {
            const pid = Number(r.player.id);
            const list = grouped.get(pid) || [];
            list.push(this.mapToDto(r));
            grouped.set(pid, list);
        }

        return players.map((p) => {
            const pid = Number(p.id);
            const summary = buildPlayerDevelopmentSummary(grouped.get(pid) || []);
            return {
                id: pid,
                playerId: p.playerId,
                firstName: p.firstName,
                lastName: p.lastName,
                fullName: `${p.firstName} ${p.lastName}`.trim(),
                category: p.playerProfile?.category?.name || 'GENERAL',
                centreId: p.centre ? Number(p.centre.id) : null,
                centreCode: p.centre ? p.centre.code : null,
                centreName: p.centre ? p.centre.name : null,
                latestWeightKg: summary.metrics.weight.latest?.value ?? null,
                latestHeightCm: summary.metrics.height.latest?.value ?? null,
                latestSpeedKmh: summary.metrics.speed.latest?.value ?? null,
                lastRecordedDate: summary.lastRecordedDate
            };
        });
    }

    async listRecords(filter: {
        search?: string;
        centreId?: number;
        category?: string;
        metricType?: string;
        dateFrom?: string;
        dateTo?: string;
    }): Promise<PhysicalRecordDto[]> {
        await this.ensureTableExists();
        const qb = AppDataSource.getRepository(PlayerPhysicalRecord)
            .createQueryBuilder('r')
            .leftJoinAndSelect('r.player', 'player')
            .leftJoinAndSelect('player.playerProfile', 'profile')
            .leftJoinAndSelect('profile.category', 'category')
            .leftJoinAndSelect('r.centre', 'centre')
            .orderBy('r.recordedDate', 'DESC')
            .addOrderBy('r.id', 'DESC');

        if (filter.centreId !== undefined && !isNaN(filter.centreId)) {
            qb.andWhere('centre.id = :centreId', { centreId: filter.centreId });
        }
        if (filter.category && filter.category.trim() !== '') {
            qb.andWhere("UPPER(COALESCE(category.name, '')) = :category", {
                category: filter.category.trim().toUpperCase()
            });
        }
        if (filter.metricType) {
            const type = filter.metricType.trim().toUpperCase();
            if (type === 'WEIGHT') {
                qb.andWhere('r.weightKg IS NOT NULL');
            } else if (type === 'HEIGHT') {
                qb.andWhere('r.heightCm IS NOT NULL');
            } else if (type === 'SPEED') {
                qb.andWhere('r.speedKmh IS NOT NULL');
            }
        }
        if (filter.dateFrom) {
            qb.andWhere('r.recordedDate >= :dateFrom', { dateFrom: filter.dateFrom });
        }
        if (filter.dateTo) {
            qb.andWhere('r.recordedDate <= :dateTo', { dateTo: filter.dateTo });
        }
        if (filter.search && filter.search.trim() !== '') {
            const q = `%${filter.search.trim().toLowerCase()}%`;
            qb.andWhere(
                "(LOWER(player.firstName) LIKE :q OR LOWER(player.lastName) LIKE :q OR LOWER(CONCAT(player.firstName, ' ', player.lastName)) LIKE :q OR LOWER(player.playerId) LIKE :q OR LOWER(COALESCE(r.recordedByName, '')) LIKE :q OR LOWER(COALESCE(r.notes, '')) LIKE :q)",
                { q }
            );
        }

        const records = await qb.getMany();
        return records.map((r) => this.mapToDto(r));
    }

    async getPlayersProgressOverview(filter: { search?: string; centreId?: number; category?: string }) {
        await this.ensureTableExists();
        const qb = AppDataSource.getRepository(Player)
            .createQueryBuilder('player')
            .leftJoinAndSelect('player.centre', 'centre')
            .leftJoinAndSelect('player.playerProfile', 'profile')
            .leftJoinAndSelect('profile.category', 'category')
            .where("UPPER(COALESCE(player.status, 'ACTIVE')) = 'ACTIVE'")
            .orderBy('player.firstName', 'ASC')
            .addOrderBy('player.lastName', 'ASC');

        if (filter.centreId !== undefined && !isNaN(filter.centreId)) {
            qb.andWhere('centre.id = :centreId', { centreId: filter.centreId });
        }
        if (filter.category && filter.category.trim() !== '') {
            qb.andWhere("UPPER(COALESCE(category.name, '')) = :category", {
                category: filter.category.trim().toUpperCase()
            });
        }
        if (filter.search && filter.search.trim() !== '') {
            const q = `%${filter.search.trim().toLowerCase()}%`;
            qb.andWhere(
                "(LOWER(player.firstName) LIKE :q OR LOWER(player.lastName) LIKE :q OR LOWER(CONCAT(player.firstName, ' ', player.lastName)) LIKE :q OR LOWER(player.playerId) LIKE :q)",
                { q }
            );
        }

        const players = await qb.getMany();
        if (players.length === 0) return [];

        const playerIds = players.map((p) => Number(p.id));
        const rawRecords = await AppDataSource.getRepository(PlayerPhysicalRecord)
            .createQueryBuilder('r')
            .leftJoinAndSelect('r.player', 'player')
            .leftJoinAndSelect('player.playerProfile', 'profile')
            .leftJoinAndSelect('profile.category', 'category')
            .leftJoinAndSelect('r.centre', 'centre')
            .where('player.id IN (:...playerIds)', { playerIds })
            .orderBy('r.recordedDate', 'ASC')
            .addOrderBy('r.id', 'ASC')
            .getMany();

        const grouped = new Map<number, PhysicalRecordDto[]>();
        for (const r of rawRecords) {
            const pid = Number(r.player.id);
            const list = grouped.get(pid) || [];
            list.push(this.mapToDto(r));
            grouped.set(pid, list);
        }

        const overview = players.map((p) => {
            const pid = Number(p.id);
            const dev = buildPlayerDevelopmentSummary(grouped.get(pid) || []);
            return {
                playerDbId: pid,
                playerId: p.playerId,
                playerName: `${p.firstName} ${p.lastName}`.trim(),
                category: p.playerProfile?.category?.name || 'GENERAL',
                centreId: p.centre ? Number(p.centre.id) : null,
                centreCode: p.centre ? p.centre.code : null,
                centreName: p.centre ? p.centre.name : null,
                passportUrl: p.passportUrl || null,
                totalRecords: dev.totalRecords,
                lastRecordedDate: dev.lastRecordedDate,
                latestBmi: dev.latestBmi,
                weight: dev.metrics.weight,
                height: dev.metrics.height,
                speed: dev.metrics.speed
            };
        });

        // Sort players with recent measurements first, then alphabetically
        overview.sort((a, b) => {
            if (a.lastRecordedDate && !b.lastRecordedDate) return -1;
            if (!a.lastRecordedDate && b.lastRecordedDate) return 1;
            if (a.lastRecordedDate && b.lastRecordedDate && a.lastRecordedDate !== b.lastRecordedDate) {
                return a.lastRecordedDate > b.lastRecordedDate ? -1 : 1;
            }
            return a.playerName.localeCompare(b.playerName);
        });

        return overview;
    }

    async getDevelopmentSummaryForPlayerId(playerDbId: number): Promise<PlayerDevelopmentSummary> {
        await this.ensureTableExists();
        const records = await AppDataSource.getRepository(PlayerPhysicalRecord).find({
            where: { player: { id: playerDbId } },
            relations: ['player', 'player.playerProfile', 'player.playerProfile.category', 'centre'],
            order: { recordedDate: 'ASC', id: 'ASC' }
        });
        return buildPlayerDevelopmentSummary(records.map((r) => this.mapToDto(r)));
    }

    async getPlayerDevelopment(playerIdentifier: string, coachCentreId?: number | null) {
        const player = await this.findPlayerByIdentifier(playerIdentifier);
        if (!player) {
            throw new AppError(`Player not found: ${playerIdentifier}`, 404, 'Not Found');
        }

        if (coachCentreId && Number(player.centre?.id) !== Number(coachCentreId)) {
            throw new AppError(
                'You do not have access to physical records for players in another centre.',
                403,
                'Forbidden'
            );
        }

        const development = await this.getDevelopmentSummaryForPlayerId(Number(player.id));

        return {
            player: {
                id: Number(player.id),
                playerId: player.playerId,
                playerName: `${player.firstName} ${player.lastName}`.trim(),
                category: player.playerProfile?.category?.name || 'GENERAL',
                centreId: player.centre ? Number(player.centre.id) : null,
                centreCode: player.centre ? player.centre.code : null,
                centreName: player.centre ? player.centre.name : null,
                passportUrl: player.passportUrl || null
            },
            ...development
        };
    }

    async createRecord(
        payload: CreatePhysicalRecordPayload,
        context: { userId?: number; coachCentreId?: number | null }
    ): Promise<PhysicalRecordDto> {
        await this.ensureTableExists();
        const player = await this.findPlayerByIdentifier(payload.playerId);
        if (!player) {
            throw new AppError('Selected player could not be found.', 404, 'Not Found');
        }

        const centre = player.centre || (await centreService.getDefaultCentre());
        if (context.coachCentreId && Number(centre.id) !== Number(context.coachCentreId)) {
            throw new AppError(
                'Coaches can only record physical measurements for players in their assigned centre.',
                403,
                'Forbidden'
            );
        }

        const recordedDate = validateRecordedDate(payload.recordedDate);
        const metrics = validatePhysicalMetricsInput(payload);
        const recorder = await this.resolveRecorder(context.userId, payload.recordedByName);

        const repo = AppDataSource.getRepository(PlayerPhysicalRecord);
        const entity = repo.create({
            player,
            centre,
            recordedDate,
            recordedByUser: recorder.user,
            recordedByName: recorder.name,
            weightKg: metrics.weightKg,
            heightCm: metrics.heightCm,
            speedKmh: metrics.speedKmh,
            notes: payload.notes?.trim() || null
        });

        const saved = await repo.save(entity);
        await this.syncLatestProfileBiometrics(Number(player.id));
        return this.mapToDto(saved);
    }

    async createBatchRecords(
        batchPayload: {
            recordedDate: string;
            recordedByName?: string;
            entries: Array<
                PhysicalMetricValuesInput & {
                    playerId: number | string;
                    notes?: string | null;
                }
            >;
        },
        context: { userId?: number; coachCentreId?: number | null }
    ): Promise<PhysicalRecordDto[]> {
        await this.ensureTableExists();
        if (!Array.isArray(batchPayload.entries) || batchPayload.entries.length === 0) {
            throw new AppError('Please provide at least one player measurement entry.', 400, 'Bad Request');
        }

        const recordedDate = validateRecordedDate(batchPayload.recordedDate);
        const recorder = await this.resolveRecorder(context.userId, batchPayload.recordedByName);

        return await AppDataSource.transaction(async (manager) => {
            const recordRepo = manager.getRepository(PlayerPhysicalRecord);
            const savedRecords: PlayerPhysicalRecord[] = [];
            const affectedPlayerIds = new Set<number>();

            for (const entry of batchPayload.entries) {
                const player = await this.findPlayerByIdentifier(entry.playerId, manager);
                if (!player) {
                    throw new AppError(`Player ID ${entry.playerId} not found.`, 404, 'Not Found');
                }
                const centre = player.centre || (await centreService.getDefaultCentre());
                if (context.coachCentreId && Number(centre.id) !== Number(context.coachCentreId)) {
                    throw new AppError(
                        `Cannot record measurements for ${player.firstName} ${player.lastName} — player belongs to another centre.`,
                        403,
                        'Forbidden'
                    );
                }

                const metrics = validatePhysicalMetricsInput(entry);
                const entity = recordRepo.create({
                    player,
                    centre,
                    recordedDate,
                    recordedByUser: recorder.user,
                    recordedByName: recorder.name,
                    weightKg: metrics.weightKg,
                    heightCm: metrics.heightCm,
                    speedKmh: metrics.speedKmh,
                    notes: entry.notes?.trim() || null
                });
                const saved = await recordRepo.save(entity);
                savedRecords.push(saved);
                affectedPlayerIds.add(Number(player.id));
            }

            for (const pid of affectedPlayerIds) {
                await this.syncLatestProfileBiometrics(pid, manager);
            }

            return savedRecords.map((r) => this.mapToDto(r));
        });
    }

    async updateRecord(
        id: number,
        payload: Partial<CreatePhysicalRecordPayload>,
        context: { userId?: number; coachCentreId?: number | null }
    ): Promise<PhysicalRecordDto> {
        await this.ensureTableExists();
        const repo = AppDataSource.getRepository(PlayerPhysicalRecord);
        const existing = await repo.findOne({
            where: { id },
            relations: ['player', 'player.playerProfile', 'player.playerProfile.category', 'centre']
        });

        if (!existing) {
            throw new AppError(`Physical record #${id} not found.`, 404, 'Not Found');
        }

        if (context.coachCentreId && Number(existing.centre?.id) !== Number(context.coachCentreId)) {
            throw new AppError(
                'Coaches can only edit physical records belonging to their assigned centre.',
                403,
                'Forbidden'
            );
        }

        if (payload.recordedDate !== undefined) {
            existing.recordedDate = validateRecordedDate(payload.recordedDate);
        }
        if (payload.recordedByName !== undefined) {
            existing.recordedByName = payload.recordedByName?.trim() || existing.recordedByName;
        }
        if (payload.notes !== undefined) {
            existing.notes = payload.notes?.trim() || null;
        }

        const nextWeight = payload.weightKg !== undefined ? payload.weightKg : existing.weightKg;
        const nextHeight = payload.heightCm !== undefined ? payload.heightCm : existing.heightCm;
        const nextSpeed =
            payload.speedKmh !== undefined
                ? payload.speedKmh
                : payload.speed !== undefined
                  ? payload.speed
                  : existing.speedKmh;

        const metrics = validatePhysicalMetricsInput({
            weightKg: nextWeight,
            heightCm: nextHeight,
            speedKmh: nextSpeed
        });

        existing.weightKg = metrics.weightKg;
        existing.heightCm = metrics.heightCm;
        existing.speedKmh = metrics.speedKmh;

        const saved = await repo.save(existing);
        if (existing.player) {
            await this.syncLatestProfileBiometrics(Number(existing.player.id));
        }
        return this.mapToDto(saved);
    }

    async deleteRecord(id: number): Promise<{ deletedId: number }> {
        await this.ensureTableExists();
        const repo = AppDataSource.getRepository(PlayerPhysicalRecord);
        const existing = await repo.findOne({
            where: { id },
            relations: ['player']
        });
        if (!existing) {
            throw new AppError(`Physical record #${id} not found.`, 404, 'Not Found');
        }
        const playerId = existing.player ? Number(existing.player.id) : null;
        await repo.remove(existing);
        if (playerId !== null) {
            await this.syncLatestProfileBiometrics(playerId);
        }
        return { deletedId: id };
    }
}

export const physicalMetricService = new PhysicalMetricService();
