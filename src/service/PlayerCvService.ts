import { randomBytes } from 'crypto';
import { AppDataSource } from '../config/database';
import { AppError } from '../error/AppError';
import { Player } from '../model/Player';
import {
    DEFAULT_PLAYER_CV_SECTION_CONFIG,
    PLAYER_CV_THEMES,
    PlayerCv,
    PlayerCvAchievement,
    PlayerCvEducation,
    PlayerCvHighlightVideo,
    PlayerCvPreviousClub,
    PlayerCvSectionConfig,
    PlayerCvTheme
} from '../model/PlayerCv';
import { AgeCalculator } from '../utils/AgeCalculator';
import { ACADEMY_LOGO_DATA_URI } from '../assets/academyLogo';
import { escapeHtml } from './ConsentFormService';
import { storageService } from './StorageService';

export const MAX_CV_PHOTO_BYTES = 5 * 1024 * 1024;
export const ALLOWED_CV_PHOTO_MIMES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'] as const;

const MONTH_NAMES = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December'
];

export interface PlayerCvRosterQuery {
    search?: string;
    centreId?: number;
    category?: string;
    hasCustomCv?: boolean;
    page?: number;
    size?: number;
}

export interface UpsertPlayerCvInput {
    joinedDateOverride?: string | null;
    headline?: string | null;
    secondaryPositions?: string[];
    playingStyle?: string | null;
    coachEndorsement?: string | null;
    keyStrengths?: string[];
    achievements?: PlayerCvAchievement[];
    previousClubs?: PlayerCvPreviousClub[];
    education?: PlayerCvEducation[];
    highlightVideos?: PlayerCvHighlightVideo[];
    legacyCaps?: number | string;
    legacyGoals?: number | string;
    legacyAssists?: number | string;
    sectionConfig?: Partial<PlayerCvSectionConfig>;
    templateTheme?: string;
}

export interface PlayerCvRosterItemDto {
    id: number;
    playerId: string;
    fullName: string;
    passportUrl: string | null;
    position: string | null;
    category: string;
    centreId: number | null;
    centreCode: string | null;
    centreName: string | null;
    status: string;
    joinedMonthYear: string;
    joinedYearMonth: string;
    isJoinedDateOverridden: boolean;
    totalCaps: number;
    totalGoals: number;
    totalAssists: number;
    hasCustomCv: boolean;
    referenceCode: string | null;
    cvUpdatedAt: string | null;
}

export interface PlayerCvDto {
    player: {
        id: number;
        playerId: string;
        fullName: string;
        firstName: string;
        middleName: string;
        lastName: string;
        dateOfBirth: string;
        age: string;
        stateOfOrigin: string | null;
        country: string | null;
        passportUrl: string | null;
        status: string;
        email: string | null;
        phone: string | null;
        address: string | null;
        parentName: string | null;
        parentPhone: string | null;
        parentEmail: string | null;
        centre: {
            id: number;
            code: string;
            name: string;
            address: string;
            phone: string;
        } | null;
        profile: {
            position: string | null;
            dominantFoot: string;
            preferredJerseyNumber: number | null;
            category: string;
            heightCm: number | null;
            weightKg: number | null;
            biography: string | null;
        };
    };
    tenure: {
        registrationDate: string;
        registrationYearMonth: string;
        joinedDateOverride: string | null;
        effectiveYearMonth: string;
        joinedMonthYear: string;
        isOverridden: boolean;
        tenureLabel: string;
    };
    stats: {
        liveCaps: number;
        starts: number;
        subAppearances: number;
        competitiveCaps: number;
        friendlyCaps: number;
        liveGoals: number;
        penaltyGoals: number;
        freekickGoals: number;
        liveAssists: number;
        legacyCaps: number;
        legacyGoals: number;
        legacyAssists: number;
        totalCaps: number;
        totalGoals: number;
        totalAssists: number;
        goalsPerMatch: number;
        yellowCards: number;
        redCards: number;
    };
    physical: {
        heightCm: number | null;
        weightKg: number | null;
        bmi: number | null;
        latestSpeedKmh: number | null;
        peakSpeedKmh: number | null;
        lastMeasuredDate: string | null;
    };
    assessments: {
        count: number;
        latestDate: string | null;
        latestAssessor: string | null;
        latestRemarks: string | null;
        latest: {
            ballControl: number;
            passing: number;
            scanning: number;
            decision: number;
            positionalPlay: number;
            sprint: number;
            agility: number;
            techniqueAvg: number;
            insightAvg: number;
            speedAvg: number;
            totalScore: number;
            overallAverage: number;
        } | null;
        careerOverallAverage: number | null;
    };
    training: {
        totalSessions: number;
        presentCount: number;
        absentCount: number;
        excusedCount: number;
        injuredCount: number;
        attendanceRate: number | null;
    };
    editorial: {
        hasCustomCv: boolean;
        referenceCode: string;
        cvPhotoUrl: string | null;
        effectivePhotoUrl: string | null;
        isCustomPhoto: boolean;
        headline: string | null;
        secondaryPositions: string[];
        playingStyle: string | null;
        coachEndorsement: string | null;
        keyStrengths: string[];
        achievements: PlayerCvAchievement[];
        previousClubs: PlayerCvPreviousClub[];
        education: PlayerCvEducation[];
        highlightVideos: PlayerCvHighlightVideo[];
        sectionConfig: PlayerCvSectionConfig;
        templateTheme: PlayerCvTheme;
        updatedAt: string | null;
    };
}

export const extractYearMonth = (raw?: string | Date | null): string => {
    if (!raw) return '';
    if (raw instanceof Date) {
        if (isNaN(raw.getTime())) return '';
        const y = raw.getUTCFullYear();
        const m = String(raw.getUTCMonth() + 1).padStart(2, '0');
        return `${y}-${m}`;
    }
    const str = String(raw).trim();
    const match = str.match(/^(\d{4})-(\d{2})/);
    if (!match) return '';
    const month = parseInt(match[2], 10);
    if (month < 1 || month > 12) return '';
    return `${match[1]}-${match[2]}`;
};

export const normalizeYearMonthOverride = (raw?: string | null): string | null => {
    if (raw === undefined || raw === null) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    const match = trimmed.match(/^(\d{4})-(\d{2})$/);
    if (!match) {
        throw new AppError('Joined date override must use YYYY-MM format (e.g., 2023-09).', 400, 'Bad Request');
    }
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    if (year < 1990 || year > 2100 || month < 1 || month > 12) {
        throw new AppError('Joined date override contains an invalid year or month.', 400, 'Bad Request');
    }
    return `${match[1]}-${match[2]}`;
};

export const formatMonthYear = (raw?: string | Date | null): string => {
    const ym = extractYearMonth(raw);
    if (!ym) return 'N/A';
    const [yearStr, monthStr] = ym.split('-');
    const monthIdx = parseInt(monthStr, 10) - 1;
    if (monthIdx < 0 || monthIdx > 11) return ym;
    return `${MONTH_NAMES[monthIdx]} ${yearStr}`;
};

export const computeTenureLabel = (yearMonth: string, referenceDate: Date = new Date()): string => {
    const ym = extractYearMonth(yearMonth);
    if (!ym) return '—';
    const [yStr, mStr] = ym.split('-');
    const startYear = parseInt(yStr, 10);
    const startMonth = parseInt(mStr, 10);
    const currentYear = referenceDate.getUTCFullYear();
    const currentMonth = referenceDate.getUTCMonth() + 1;

    const totalMonths = (currentYear - startYear) * 12 + (currentMonth - startMonth);
    if (totalMonths <= 0) return '< 1 month';
    const years = Math.floor(totalMonths / 12);
    const months = totalMonths % 12;

    if (years === 0) return `${months} ${months === 1 ? 'month' : 'months'}`;
    if (months === 0) return `${years} ${years === 1 ? 'year' : 'years'}`;
    return `${years} ${years === 1 ? 'yr' : 'yrs'} ${months} ${months === 1 ? 'mo' : 'mos'}`;
};

export const normalizeNonNegativeInt = (raw: unknown, fieldLabel: string): number => {
    if (raw === undefined || raw === null || String(raw).trim() === '') return 0;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 10000) {
        throw new AppError(`${fieldLabel} must be a whole number between 0 and 10,000.`, 400, 'Bad Request');
    }
    return parsed;
};

export const normalizeSafeUrl = (rawUrl: string, fieldLabel: string): string => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
        throw new AppError(`${fieldLabel} URL is required.`, 400, 'Bad Request');
    }
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new AppError(`${fieldLabel} must be a valid http:// or https:// URL.`, 400, 'Bad Request');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new AppError(`${fieldLabel} must use http:// or https://.`, 400, 'Bad Request');
    }
    return trimmed.slice(0, 500);
};

const cleanText = (value: unknown, maxLen: number): string | null => {
    if (value === undefined || value === null) return null;
    const cleaned = String(value)
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
        .trim();
    if (!cleaned) return null;
    return cleaned.slice(0, maxLen);
};

const cleanStringList = (value: unknown, maxItems: number, maxItemLen: number): string[] => {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of value) {
        const text = cleanText(item, maxItemLen);
        if (text && !seen.has(text.toLowerCase())) {
            seen.add(text.toLowerCase());
            result.push(text);
            if (result.length >= maxItems) break;
        }
    }
    return result;
};

const normalizeSectionConfig = (raw?: Partial<PlayerCvSectionConfig> | null): PlayerCvSectionConfig => {
    const merged: PlayerCvSectionConfig = { ...DEFAULT_PLAYER_CV_SECTION_CONFIG };
    if (!raw || typeof raw !== 'object') return merged;
    (Object.keys(DEFAULT_PLAYER_CV_SECTION_CONFIG) as Array<keyof PlayerCvSectionConfig>).forEach((key) => {
        if (typeof raw[key] === 'boolean') {
            merged[key] = raw[key] as boolean;
        }
    });
    return merged;
};

const normalizeTheme = (raw?: string | null): PlayerCvTheme => {
    const upper = String(raw || 'CLASSIC_NAVY').trim().toUpperCase();
    if ((PLAYER_CV_THEMES as readonly string[]).includes(upper)) {
        return upper as PlayerCvTheme;
    }
    return 'CLASSIC_NAVY';
};

const generateCvReferenceCode = (playerDbId: number): string => {
    const year = new Date().getFullYear();
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    return `PFA-CV-${year}-${String(playerDbId).padStart(4, '0')}-${suffix}`;
};

const round1 = (value: number): number => Math.round(value * 10) / 10;
const round2 = (value: number): number => Math.round(value * 100) / 100;

export const computeBmi = (heightCm?: number | null, weightKg?: number | null): number | null => {
    if (!heightCm || !weightKg || heightCm <= 0 || weightKg <= 0) return null;
    const heightM = heightCm / 100;
    return round1(weightKg / (heightM * heightM));
};

export class PlayerCvService {
    async ensureTableExists(): Promise<void> {
        await AppDataSource.query(`
            CREATE TABLE IF NOT EXISTS player_cvs (
                id                      BIGSERIAL PRIMARY KEY,
                player_id               BIGINT NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
                reference_code          VARCHAR(40) NOT NULL UNIQUE,
                cv_photo_url            VARCHAR(500),
                joined_date_override    VARCHAR(7),
                headline                VARCHAR(160),
                secondary_positions     JSONB NOT NULL DEFAULT '[]'::jsonb,
                playing_style           TEXT,
                coach_endorsement       TEXT,
                key_strengths           JSONB NOT NULL DEFAULT '[]'::jsonb,
                achievements            JSONB NOT NULL DEFAULT '[]'::jsonb,
                previous_clubs          JSONB NOT NULL DEFAULT '[]'::jsonb,
                education               JSONB NOT NULL DEFAULT '[]'::jsonb,
                highlight_videos        JSONB NOT NULL DEFAULT '[]'::jsonb,
                legacy_caps             INTEGER NOT NULL DEFAULT 0,
                legacy_goals            INTEGER NOT NULL DEFAULT 0,
                legacy_assists          INTEGER NOT NULL DEFAULT 0,
                section_config          JSONB NOT NULL DEFAULT '{}'::jsonb,
                template_theme          VARCHAR(30) NOT NULL DEFAULT 'CLASSIC_NAVY',
                updated_by_user_id      BIGINT REFERENCES users(id) ON DELETE SET NULL,
                created_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_player_cvs_updated_at
                ON player_cvs (updated_at DESC);
        `);

        await AppDataSource.query(`
            ALTER TABLE player_cvs
                ADD COLUMN IF NOT EXISTS cv_photo_url VARCHAR(500);
        `);
    }

    private async findPlayerByIdentifier(identifier: string | number): Promise<Player> {
        const raw = String(identifier ?? '').trim();
        if (!raw) {
            throw new AppError('Player identifier is required.', 400, 'Bad Request');
        }
        const playerRepo = AppDataSource.getRepository(Player);
        const isNumeric = /^\d+$/.test(raw);
        const player = await playerRepo.findOne({
            where: isNumeric ? { id: parseInt(raw, 10) } : { playerId: raw },
            relations: ['centre', 'parent', 'playerProfile', 'playerProfile.category']
        });

        if (!player) {
            throw new AppError(`Player not found for identifier: ${raw}`, 404, 'Not Found');
        }
        return player;
    }

    async listCvRoster(query: PlayerCvRosterQuery = {}) {
        const page = Math.max(0, Number.isFinite(Number(query.page)) ? Math.floor(Number(query.page)) : 0);
        const rawSize = Number.isFinite(Number(query.size)) ? Math.floor(Number(query.size)) : 20;
        const size = Math.min(Math.max(1, rawSize), 100);

        const params: any[] = [];
        const whereClauses: string[] = [];

        if (query.centreId !== undefined && !isNaN(Number(query.centreId))) {
            params.push(Number(query.centreId));
            whereClauses.push(`p.centre_id = $${params.length}`);
        }

        if (query.category && query.category.trim()) {
            params.push(query.category.trim().toUpperCase());
            whereClauses.push(`UPPER(COALESCE(cat.name, 'GENERAL')) = $${params.length}`);
        }

        if (query.hasCustomCv === true) {
            whereClauses.push('cv.id IS NOT NULL');
        } else if (query.hasCustomCv === false) {
            whereClauses.push('cv.id IS NULL');
        }

        if (query.search && query.search.trim()) {
            params.push(`%${query.search.trim().toLowerCase()}%`);
            whereClauses.push(`(
                LOWER(p.first_name) LIKE $${params.length}
                OR LOWER(p.last_name) LIKE $${params.length}
                OR LOWER(CONCAT(p.first_name, ' ', p.last_name)) LIKE $${params.length}
                OR LOWER(COALESCE(cat.name, '')) LIKE $${params.length}
                OR LOWER(COALESCE(pp.position, '')) LIKE $${params.length}
                OR LOWER(COALESCE(c.name, '')) LIKE $${params.length}
                OR LOWER(COALESCE(cv.reference_code, '')) LIKE $${params.length}
            )`);
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

        const countRows = await AppDataSource.query(
            `
            SELECT COUNT(*)::int AS total
            FROM players p
            LEFT JOIN player_profiles pp ON pp.player_id = p.id
            LEFT JOIN categories cat ON cat.id = pp.category_id
            LEFT JOIN centres c ON c.id = p.centre_id
            LEFT JOIN player_cvs cv ON cv.player_id = p.id
            ${whereSql}
            `,
            params
        );
        const totalElements = Number(countRows?.[0]?.total || 0);

        const limitParamIdx = params.length + 1;
        const offsetParamIdx = params.length + 2;

        const rows = await AppDataSource.query(
            `
            SELECT
                p.id,
                p.player_id AS "playerId",
                p.first_name AS "firstName",
                p.middle_name AS "middleName",
                p.last_name AS "lastName",
                p.passport_url AS "passportUrl",
                p.status,
                p.registration_date AS "registrationDate",
                pp.position,
                COALESCE(cat.name, 'GENERAL') AS category,
                c.id AS "centreId",
                c.code AS "centreCode",
                c.name AS "centreName",
                cv.id AS "cvId",
                cv.reference_code AS "referenceCode",
                cv.cv_photo_url AS "cvPhotoUrl",
                cv.joined_date_override AS "joinedDateOverride",
                COALESCE(cv.legacy_caps, 0)::int AS "legacyCaps",
                COALESCE(cv.legacy_goals, 0)::int AS "legacyGoals",
                COALESCE(cv.legacy_assists, 0)::int AS "legacyAssists",
                cv.updated_at AS "cvUpdatedAt",
                (
                    SELECT COUNT(DISTINCT app.match_id)::int
                    FROM (
                        SELECT msl.match_id
                        FROM match_starting_lineup msl
                        JOIN matches m ON m.id = msl.match_id
                        WHERE msl.player_id = p.id AND UPPER(COALESCE(m.status, '')) <> 'CANCELLED'
                        UNION
                        SELECT sub.match_id
                        FROM substitutions sub
                        JOIN matches m ON m.id = sub.match_id
                        WHERE sub.player_in_id = p.id AND UPPER(COALESCE(m.status, '')) <> 'CANCELLED'
                    ) app
                ) AS "liveCaps",
                (
                    SELECT COUNT(*)::int
                    FROM goals g
                    JOIN matches m ON m.id = g.match_id
                    WHERE g.scorer_id = p.id
                      AND g.is_own_goal = false
                      AND UPPER(COALESCE(m.status, '')) <> 'CANCELLED'
                ) AS "liveGoals",
                (
                    SELECT COUNT(*)::int
                    FROM goals g
                    JOIN matches m ON m.id = g.match_id
                    WHERE g.assist_player_id = p.id
                      AND g.is_own_goal = false
                      AND UPPER(COALESCE(m.status, '')) <> 'CANCELLED'
                ) AS "liveAssists"
            FROM players p
            LEFT JOIN player_profiles pp ON pp.player_id = p.id
            LEFT JOIN categories cat ON cat.id = pp.category_id
            LEFT JOIN centres c ON c.id = p.centre_id
            LEFT JOIN player_cvs cv ON cv.player_id = p.id
            ${whereSql}
            ORDER BY (cv.id IS NOT NULL) DESC, p.id DESC
            LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}
            `,
            [...params, size, page * size]
        );

        const content: PlayerCvRosterItemDto[] = rows.map((row: any) => {
            const fullName = [row.firstName, row.middleName, row.lastName].filter(Boolean).join(' ').trim();
            const regYm = extractYearMonth(row.registrationDate);
            const overrideYm = row.joinedDateOverride ? extractYearMonth(row.joinedDateOverride) : '';
            const effectiveYm = overrideYm || regYm;

            return {
                id: Number(row.id),
                playerId: row.playerId,
                fullName,
                passportUrl: row.cvPhotoUrl || row.passportUrl || null,
                position: row.position || null,
                category: row.category || 'GENERAL',
                centreId: row.centreId ? Number(row.centreId) : null,
                centreCode: row.centreCode || null,
                centreName: row.centreName || null,
                status: row.status || 'ACTIVE',
                joinedMonthYear: formatMonthYear(effectiveYm),
                joinedYearMonth: effectiveYm,
                isJoinedDateOverridden: Boolean(overrideYm),
                totalCaps: Number(row.liveCaps || 0) + Number(row.legacyCaps || 0),
                totalGoals: Number(row.liveGoals || 0) + Number(row.legacyGoals || 0),
                totalAssists: Number(row.liveAssists || 0) + Number(row.legacyAssists || 0),
                hasCustomCv: Boolean(row.cvId),
                referenceCode: row.referenceCode || null,
                cvUpdatedAt: row.cvUpdatedAt ? new Date(row.cvUpdatedAt).toISOString() : null
            };
        });

        return {
            content,
            page,
            size,
            totalElements,
            totalPages: Math.ceil(totalElements / size)
        };
    }

    async getPlayerCv(playerIdentifier: string | number): Promise<PlayerCvDto> {
        const player = await this.findPlayerByIdentifier(playerIdentifier);
        const playerDbId = Number(player.id);

        const [
            cvRecord,
            capsRows,
            goalAssistRows,
            cardRows,
            physicalRows,
            latestAssessmentRows,
            assessmentAvgRows,
            trainingRows
        ] = await Promise.all([
            AppDataSource.getRepository(PlayerCv).findOne({ where: { playerDbId } }),
            AppDataSource.query(
                `
                SELECT
                    COUNT(DISTINCT m.id)::int AS "totalCaps",
                    COUNT(DISTINCT CASE WHEN msl.player_id IS NOT NULL THEN m.id END)::int AS "starts",
                    COUNT(DISTINCT CASE WHEN msl.player_id IS NULL AND sub.player_in_id IS NOT NULL THEN m.id END)::int AS "subAppearances",
                    COUNT(DISTINCT CASE WHEN UPPER(COALESCE(m.match_type, '')) = 'COMPETITIVE' THEN m.id END)::int AS "competitiveCaps",
                    COUNT(DISTINCT CASE WHEN UPPER(COALESCE(m.match_type, '')) = 'FRIENDLY' THEN m.id END)::int AS "friendlyCaps"
                FROM matches m
                LEFT JOIN match_starting_lineup msl ON msl.match_id = m.id AND msl.player_id = $1
                LEFT JOIN substitutions sub ON sub.match_id = m.id AND sub.player_in_id = $1
                WHERE (msl.player_id IS NOT NULL OR sub.player_in_id IS NOT NULL)
                  AND UPPER(COALESCE(m.status, '')) <> 'CANCELLED'
                `,
                [playerDbId]
            ),
            AppDataSource.query(
                `
                SELECT
                    COUNT(*) FILTER (WHERE g.scorer_id = $1 AND g.is_own_goal = false)::int AS "liveGoals",
                    COUNT(*) FILTER (WHERE g.scorer_id = $1 AND g.is_own_goal = false AND g.is_penalty = true)::int AS "penaltyGoals",
                    COUNT(*) FILTER (WHERE g.scorer_id = $1 AND g.is_own_goal = false AND g.is_freekick = true)::int AS "freekickGoals",
                    COUNT(*) FILTER (WHERE g.assist_player_id = $1 AND g.is_own_goal = false)::int AS "liveAssists"
                FROM goals g
                JOIN matches m ON m.id = g.match_id
                WHERE (g.scorer_id = $1 OR g.assist_player_id = $1)
                  AND UPPER(COALESCE(m.status, '')) <> 'CANCELLED'
                `,
                [playerDbId]
            ),
            AppDataSource.query(
                `
                SELECT
                    COUNT(*) FILTER (WHERE UPPER(card_type) = 'YELLOW')::int AS "yellowCards",
                    COUNT(*) FILTER (WHERE UPPER(card_type) = 'RED')::int AS "redCards"
                FROM events_card
                WHERE player_id = $1
                `,
                [playerDbId]
            ),
            AppDataSource.query(
                `
                SELECT
                    (SELECT height_cm FROM player_physical_records WHERE player_id = $1 AND height_cm IS NOT NULL ORDER BY recorded_date DESC, id DESC LIMIT 1) AS "latestHeight",
                    (SELECT weight_kg FROM player_physical_records WHERE player_id = $1 AND weight_kg IS NOT NULL ORDER BY recorded_date DESC, id DESC LIMIT 1) AS "latestWeight",
                    (SELECT speed_kmh FROM player_physical_records WHERE player_id = $1 AND speed_kmh IS NOT NULL ORDER BY recorded_date DESC, id DESC LIMIT 1) AS "latestSpeed",
                    (SELECT MAX(speed_kmh) FROM player_physical_records WHERE player_id = $1 AND speed_kmh IS NOT NULL) AS "peakSpeed",
                    (SELECT MAX(recorded_date) FROM player_physical_records WHERE player_id = $1) AS "lastMeasuredDate"
                `,
                [playerDbId]
            ),
            AppDataSource.query(
                `
                SELECT
                    assessment_date AS "assessmentDate",
                    assessor_name AS "assessorName",
                    ball_control AS "ballControl",
                    passing,
                    scanning,
                    decision,
                    positional_play AS "positionalPlay",
                    sprint,
                    agility,
                    total_score AS "totalScore",
                    overall_average AS "overallAverage",
                    remarks
                FROM player_assessments
                WHERE player_id = $1
                ORDER BY assessment_date DESC, id DESC
                LIMIT 1
                `,
                [playerDbId]
            ),
            AppDataSource.query(
                `
                SELECT
                    COUNT(*)::int AS count,
                    AVG(overall_average)::numeric(4,2) AS "careerAvg"
                FROM player_assessments
                WHERE player_id = $1
                `,
                [playerDbId]
            ),
            AppDataSource.query(
                `
                SELECT
                    COUNT(*)::int AS "totalSessions",
                    COUNT(*) FILTER (WHERE UPPER(status) = 'PRESENT')::int AS "presentCount",
                    COUNT(*) FILTER (WHERE UPPER(status) = 'ABSENT')::int AS "absentCount",
                    COUNT(*) FILTER (WHERE UPPER(status) = 'EXCUSED')::int AS "excusedCount",
                    COUNT(*) FILTER (WHERE UPPER(status) = 'INJURED')::int AS "injuredCount"
                FROM training_attendance
                WHERE player_id = $1 AND UPPER(COALESCE(attendee_type, 'PLAYER')) = 'PLAYER'
                `,
                [playerDbId]
            )
        ]);

        const capsRow = capsRows?.[0] || {};
        const goalRow = goalAssistRows?.[0] || {};
        const cardRow = cardRows?.[0] || {};
        const physRow = physicalRows?.[0] || {};
        const latestAssess = latestAssessmentRows?.[0] || null;
        const assessSummary = assessmentAvgRows?.[0] || {};
        const trainRow = trainingRows?.[0] || {};

        const liveCaps = Number(capsRow.totalCaps || 0);
        const liveGoals = Number(goalRow.liveGoals || 0);
        const liveAssists = Number(goalRow.liveAssists || 0);
        const legacyCaps = Number(cvRecord?.legacyCaps || 0);
        const legacyGoals = Number(cvRecord?.legacyGoals || 0);
        const legacyAssists = Number(cvRecord?.legacyAssists || 0);
        const totalCaps = liveCaps + legacyCaps;
        const totalGoals = liveGoals + legacyGoals;
        const totalAssists = liveAssists + legacyAssists;

        const profile = player.playerProfile;
        const profileHeight = profile && Number(profile.heightCm) > 0 ? Number(profile.heightCm) : null;
        const profileWeight = profile && Number(profile.weightKg) > 0 ? Number(profile.weightKg) : null;
        const resolvedHeight = physRow.latestHeight !== null && physRow.latestHeight !== undefined ? Number(physRow.latestHeight) : profileHeight;
        const resolvedWeight = physRow.latestWeight !== null && physRow.latestWeight !== undefined ? Number(physRow.latestWeight) : profileWeight;

        const regYm = extractYearMonth(player.registrationDate);
        const overrideYm = cvRecord?.joinedDateOverride ? extractYearMonth(cvRecord.joinedDateOverride) : null;
        const effectiveYm = overrideYm || regYm;

        const totalSessions = Number(trainRow.totalSessions || 0);
        const presentCount = Number(trainRow.presentCount || 0);
        const attendanceRate = totalSessions > 0 ? round1((presentCount / totalSessions) * 100) : null;

        const fullName = [player.firstName, player.middleName, player.lastName].filter(Boolean).join(' ').trim();
        const parentName = player.parent
            ? [player.parent.title, player.parent.firstName, player.parent.lastName].filter(Boolean).join(' ').trim()
            : null;

        const defaultRefCode = `PFA-CV-${new Date().getFullYear()}-${String(playerDbId).padStart(4, '0')}`;

        return {
            player: {
                id: playerDbId,
                playerId: player.playerId,
                fullName,
                firstName: player.firstName,
                middleName: player.middleName || '',
                lastName: player.lastName,
                dateOfBirth: player.dateOfBirth,
                age: AgeCalculator.getAgeInYearsAndDays(player.dateOfBirth),
                stateOfOrigin: player.stateOfOrigin || null,
                country: player.country || null,
                passportUrl: player.passportUrl || null,
                status: player.status || 'ACTIVE',
                email: player.email || null,
                phone: player.phone || null,
                address: player.address || null,
                parentName,
                parentPhone: player.parent?.phone || null,
                parentEmail: player.parent?.email || null,
                centre: player.centre
                    ? {
                          id: Number(player.centre.id),
                          code: player.centre.code,
                          name: player.centre.name,
                          address: player.centre.address || '',
                          phone: player.centre.phone || ''
                      }
                    : null,
                profile: {
                    position: profile?.position || null,
                    dominantFoot: profile?.dominantFoot || 'RIGHT',
                    preferredJerseyNumber: profile?.preferredJerseyNumber ?? null,
                    category: profile?.category?.name || 'GENERAL',
                    heightCm: profileHeight,
                    weightKg: profileWeight,
                    biography: profile?.biography || null
                }
            },
            tenure: {
                registrationDate: player.registrationDate,
                registrationYearMonth: regYm,
                joinedDateOverride: overrideYm,
                effectiveYearMonth: effectiveYm,
                joinedMonthYear: formatMonthYear(effectiveYm),
                isOverridden: Boolean(overrideYm),
                tenureLabel: computeTenureLabel(effectiveYm)
            },
            stats: {
                liveCaps,
                starts: Number(capsRow.starts || 0),
                subAppearances: Number(capsRow.subAppearances || 0),
                competitiveCaps: Number(capsRow.competitiveCaps || 0),
                friendlyCaps: Number(capsRow.friendlyCaps || 0),
                liveGoals,
                penaltyGoals: Number(goalRow.penaltyGoals || 0),
                freekickGoals: Number(goalRow.freekickGoals || 0),
                liveAssists,
                legacyCaps,
                legacyGoals,
                legacyAssists,
                totalCaps,
                totalGoals,
                totalAssists,
                goalsPerMatch: totalCaps > 0 ? round2(totalGoals / totalCaps) : 0,
                yellowCards: Number(cardRow.yellowCards || 0),
                redCards: Number(cardRow.redCards || 0)
            },
            physical: {
                heightCm: resolvedHeight,
                weightKg: resolvedWeight,
                bmi: computeBmi(resolvedHeight, resolvedWeight),
                latestSpeedKmh: physRow.latestSpeed !== null && physRow.latestSpeed !== undefined ? Number(physRow.latestSpeed) : null,
                peakSpeedKmh: physRow.peakSpeed !== null && physRow.peakSpeed !== undefined ? Number(physRow.peakSpeed) : null,
                lastMeasuredDate: physRow.lastMeasuredDate ? String(physRow.lastMeasuredDate).slice(0, 10) : null
            },
            assessments: {
                count: Number(assessSummary.count || 0),
                latestDate: latestAssess?.assessmentDate ? String(latestAssess.assessmentDate).slice(0, 10) : null,
                latestAssessor: latestAssess?.assessorName || null,
                latestRemarks: latestAssess?.remarks || null,
                latest: latestAssess
                    ? {
                          ballControl: Number(latestAssess.ballControl),
                          passing: Number(latestAssess.passing),
                          scanning: Number(latestAssess.scanning),
                          decision: Number(latestAssess.decision),
                          positionalPlay: Number(latestAssess.positionalPlay),
                          sprint: Number(latestAssess.sprint),
                          agility: Number(latestAssess.agility),
                          techniqueAvg: round2((Number(latestAssess.ballControl) + Number(latestAssess.passing)) / 2),
                          insightAvg: round2(
                              (Number(latestAssess.scanning) +
                                  Number(latestAssess.decision) +
                                  Number(latestAssess.positionalPlay)) /
                                  3
                          ),
                          speedAvg: round2((Number(latestAssess.sprint) + Number(latestAssess.agility)) / 2),
                          totalScore: Number(latestAssess.totalScore),
                          overallAverage: Number(latestAssess.overallAverage)
                      }
                    : null,
                careerOverallAverage:
                    assessSummary.careerAvg !== null && assessSummary.careerAvg !== undefined
                        ? Number(assessSummary.careerAvg)
                        : null
            },
            training: {
                totalSessions,
                presentCount,
                absentCount: Number(trainRow.absentCount || 0),
                excusedCount: Number(trainRow.excusedCount || 0),
                injuredCount: Number(trainRow.injuredCount || 0),
                attendanceRate
            },
            editorial: {
                hasCustomCv: Boolean(cvRecord),
                referenceCode: cvRecord?.referenceCode || defaultRefCode,
                cvPhotoUrl: cvRecord?.cvPhotoUrl || null,
                effectivePhotoUrl: cvRecord?.cvPhotoUrl || player.passportUrl || null,
                isCustomPhoto: Boolean(cvRecord?.cvPhotoUrl),
                headline: cvRecord?.headline || null,
                secondaryPositions: Array.isArray(cvRecord?.secondaryPositions) ? cvRecord.secondaryPositions : [],
                playingStyle: cvRecord?.playingStyle || profile?.biography || null,
                coachEndorsement: cvRecord?.coachEndorsement || latestAssess?.remarks || null,
                keyStrengths: Array.isArray(cvRecord?.keyStrengths) ? cvRecord.keyStrengths : [],
                achievements: Array.isArray(cvRecord?.achievements) ? cvRecord.achievements : [],
                previousClubs: Array.isArray(cvRecord?.previousClubs) ? cvRecord.previousClubs : [],
                education: Array.isArray(cvRecord?.education) ? cvRecord.education : [],
                highlightVideos: Array.isArray(cvRecord?.highlightVideos) ? cvRecord.highlightVideos : [],
                sectionConfig: normalizeSectionConfig(cvRecord?.sectionConfig),
                templateTheme: normalizeTheme(cvRecord?.templateTheme),
                updatedAt: cvRecord?.updatedAt ? cvRecord.updatedAt.toISOString() : null
            }
        };
    }

    async upsertPlayerCv(
        playerIdentifier: string | number,
        input: UpsertPlayerCvInput,
        actorUserId?: number | null
    ): Promise<PlayerCvDto> {
        const player = await this.findPlayerByIdentifier(playerIdentifier);
        const playerDbId = Number(player.id);
        const repo = AppDataSource.getRepository(PlayerCv);

        let record = await repo.findOne({ where: { playerDbId } });
        if (!record) {
            record = repo.create({
                playerDbId,
                player,
                referenceCode: generateCvReferenceCode(playerDbId)
            });
        }

        if (input.joinedDateOverride !== undefined) {
            record.joinedDateOverride = normalizeYearMonthOverride(input.joinedDateOverride);
        }
        if (input.headline !== undefined) {
            record.headline = cleanText(input.headline, 160);
        }
        if (input.secondaryPositions !== undefined) {
            record.secondaryPositions = cleanStringList(input.secondaryPositions, 5, 40);
        }
        if (input.playingStyle !== undefined) {
            record.playingStyle = cleanText(input.playingStyle, 1500);
        }
        if (input.coachEndorsement !== undefined) {
            record.coachEndorsement = cleanText(input.coachEndorsement, 1500);
        }
        if (input.keyStrengths !== undefined) {
            record.keyStrengths = cleanStringList(input.keyStrengths, 12, 60);
        }
        if (input.achievements !== undefined) {
            if (!Array.isArray(input.achievements)) {
                throw new AppError('achievements must be an array.', 400, 'Bad Request');
            }
            record.achievements = input.achievements
                .slice(0, 20)
                .map((item) => ({
                    title: cleanText(item?.title, 120) || '',
                    year: cleanText(item?.year, 20) || '',
                    competition: cleanText(item?.competition, 120),
                    notes: cleanText(item?.notes, 300)
                }))
                .filter((item) => Boolean(item.title));
        }
        if (input.previousClubs !== undefined) {
            if (!Array.isArray(input.previousClubs)) {
                throw new AppError('previousClubs must be an array.', 400, 'Bad Request');
            }
            record.previousClubs = input.previousClubs
                .slice(0, 15)
                .map((item) => ({
                    clubName: cleanText(item?.clubName, 120) || '',
                    startMonthYear: cleanText(item?.startMonthYear, 30) || '',
                    endMonthYear: cleanText(item?.endMonthYear, 30),
                    role: cleanText(item?.role, 80)
                }))
                .filter((item) => Boolean(item.clubName));
        }
        if (input.education !== undefined) {
            if (!Array.isArray(input.education)) {
                throw new AppError('education must be an array.', 400, 'Bad Request');
            }
            record.education = input.education
                .slice(0, 10)
                .map((item) => ({
                    institution: cleanText(item?.institution, 140) || '',
                    level: cleanText(item?.level, 80),
                    period: cleanText(item?.period, 40)
                }))
                .filter((item) => Boolean(item.institution));
        }
        if (input.highlightVideos !== undefined) {
            if (!Array.isArray(input.highlightVideos)) {
                throw new AppError('highlightVideos must be an array.', 400, 'Bad Request');
            }
            record.highlightVideos = input.highlightVideos
                .slice(0, 10)
                .filter((item) => item && (cleanText(item.title, 120) || cleanText(item.url, 500)))
                .map((item) => ({
                    title: cleanText(item.title, 120) || 'Match Highlights',
                    url: normalizeSafeUrl(item.url, 'Highlight video')
                }));
        }
        if (input.legacyCaps !== undefined) {
            record.legacyCaps = normalizeNonNegativeInt(input.legacyCaps, 'Legacy caps');
        }
        if (input.legacyGoals !== undefined) {
            record.legacyGoals = normalizeNonNegativeInt(input.legacyGoals, 'Legacy goals');
        }
        if (input.legacyAssists !== undefined) {
            record.legacyAssists = normalizeNonNegativeInt(input.legacyAssists, 'Legacy assists');
        }
        if (input.sectionConfig !== undefined) {
            record.sectionConfig = normalizeSectionConfig({
                ...record.sectionConfig,
                ...input.sectionConfig
            });
        } else if (!record.sectionConfig) {
            record.sectionConfig = { ...DEFAULT_PLAYER_CV_SECTION_CONFIG };
        }
        if (input.templateTheme !== undefined) {
            record.templateTheme = normalizeTheme(input.templateTheme);
        }

        record.updatedByUserId = actorUserId ? Number(actorUserId) : null;
        await repo.save(record);

        return this.getPlayerCv(playerDbId);
    }

    async uploadCvPhoto(
        playerIdentifier: string | number,
        file: { buffer: Buffer; originalname: string; mimetype: string; size?: number },
        actorUserId?: number | null
    ): Promise<PlayerCvDto> {
        if (!file || !file.buffer || file.buffer.length === 0) {
            throw new AppError('Please attach an image file to upload.', 400, 'Bad Request');
        }
        const mime = String(file.mimetype || '').toLowerCase();
        if (!(ALLOWED_CV_PHOTO_MIMES as readonly string[]).includes(mime)) {
            throw new AppError('Invalid image format. Please upload a JPEG, PNG, or WebP photo.', 400, 'Bad Request');
        }
        const size = file.size ?? file.buffer.length;
        if (size > MAX_CV_PHOTO_BYTES) {
            throw new AppError('CV photo must be 5 MB or smaller.', 400, 'Bad Request');
        }

        const player = await this.findPlayerByIdentifier(playerIdentifier);
        const playerDbId = Number(player.id);
        const uploadedUrl = await storageService.uploadFile(
            file.buffer,
            file.originalname,
            mime,
            'cv-photos'
        );

        const repo = AppDataSource.getRepository(PlayerCv);
        let record = await repo.findOne({ where: { playerDbId } });
        if (!record) {
            record = repo.create({
                playerDbId,
                player,
                referenceCode: generateCvReferenceCode(playerDbId),
                sectionConfig: { ...DEFAULT_PLAYER_CV_SECTION_CONFIG }
            });
        }

        record.cvPhotoUrl = uploadedUrl;
        record.updatedByUserId = actorUserId ? Number(actorUserId) : null;
        await repo.save(record);

        return this.getPlayerCv(playerDbId);
    }

    async clearCvPhoto(playerIdentifier: string | number, actorUserId?: number | null): Promise<PlayerCvDto> {
        const player = await this.findPlayerByIdentifier(playerIdentifier);
        const playerDbId = Number(player.id);
        const repo = AppDataSource.getRepository(PlayerCv);
        const record = await repo.findOne({ where: { playerDbId } });

        if (record && record.cvPhotoUrl) {
            record.cvPhotoUrl = null;
            record.updatedByUserId = actorUserId ? Number(actorUserId) : null;
            await repo.save(record);
        }

        return this.getPlayerCv(playerDbId);
    }

    async renderPrintableCvHtml(playerIdentifier: string | number): Promise<string> {
        const cv = await this.getPlayerCv(playerIdentifier);
        return this.buildPrintableCvHtml(cv);
    }

    buildPrintableCvHtml(cv: PlayerCvDto): string {
        const { player, tenure, stats, physical, assessments, training, editorial } = cv;
        const cfg = editorial.sectionConfig;

        const themePalette: Record<PlayerCvTheme, { primary: string; accent: string; softBg: string }> = {
            CLASSIC_NAVY: { primary: '#0a2240', accent: '#e62b1e', softBg: '#f1f5f9' },
            CRIMSON_ELITE: { primary: '#7f1d1d', accent: '#0a2240', softBg: '#fef2f2' },
            SLATE_MINIMAL: { primary: '#1e293b', accent: '#2563eb', softBg: '#f8fafc' }
        };
        const palette = themePalette[editorial.templateTheme] || themePalette.CLASSIC_NAVY;

        const initials = `${player.firstName.charAt(0) || ''}${player.lastName.charAt(0) || ''}`.toUpperCase();
        const positionsText = [player.profile.position, ...editorial.secondaryPositions]
            .filter(Boolean)
            .join(' • ');

        const renderRatingBar = (label: string, score: number) => {
            const pct = Math.min(100, Math.max(0, Math.round((score / 5) * 100)));
            return `
                <div class="metric-bar-row">
                    <div class="metric-bar-head">
                        <span>${escapeHtml(label)}</span>
                        <strong>${score.toFixed(1)} / 5</strong>
                    </div>
                    <div class="metric-track">
                        <div class="metric-fill" style="width: ${pct}%"></div>
                    </div>
                </div>
            `;
        };

        const generatedDate = new Date().toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'long',
            year: 'numeric'
        });

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Player CV — ${escapeHtml(player.fullName)} | Pioneers Football Academy</title>
    <style>
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&display=swap');

        :root {
            --cv-primary: ${palette.primary};
            --cv-accent: ${palette.accent};
            --cv-soft: ${palette.softBg};
        }

        * { box-sizing: border-box; }

        body {
            font-family: 'Outfit', Arial, sans-serif;
            background-color: #eef2f7;
            margin: 0;
            padding: 24px 16px;
            color: #1e293b;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        .no-print-bar {
            max-width: 840px;
            margin: 0 auto 16px auto;
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 12px;
        }

        .btn {
            padding: 10px 18px;
            font-size: 13px;
            font-weight: 600;
            border-radius: 6px;
            cursor: pointer;
            font-family: inherit;
        }

        .btn-back {
            background: #ffffff;
            color: #334155;
            border: 1px solid #cbd5e1;
        }

        .btn-print {
            background: var(--cv-primary);
            color: #ffffff;
            border: none;
        }

        .cv-sheet {
            max-width: 840px;
            margin: 0 auto;
            background: #ffffff;
            border-radius: 10px;
            overflow: hidden;
            box-shadow: 0 8px 30px rgba(15, 23, 42, 0.10);
            border: 1px solid #e2e8f0;
        }

        .cv-hero {
            background: linear-gradient(135deg, var(--cv-primary) 0%, #0f172a 100%);
            color: #ffffff;
            padding: 26px 32px;
            position: relative;
        }

        .cv-hero::after {
            content: '';
            position: absolute;
            bottom: 0;
            left: 0;
            right: 0;
            height: 5px;
            background: var(--cv-accent);
        }

        .hero-top {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 18px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.16);
            padding-bottom: 12px;
        }

        .brand-row {
            display: flex;
            align-items: center;
            gap: 10px;
        }

        .brand-logo {
            height: 44px;
            width: 44px;
            object-fit: contain;
            background: #ffffff;
            border-radius: 6px;
            padding: 3px;
        }

        .brand-title {
            font-size: 15px;
            font-weight: 700;
            letter-spacing: 0.4px;
        }

        .brand-sub {
            font-size: 11px;
            color: #cbd5e1;
        }

        .doc-badge {
            text-align: right;
        }

        .doc-badge-title {
            font-size: 11px;
            text-transform: uppercase;
            letter-spacing: 1.2px;
            color: #f8fafc;
            font-weight: 700;
        }

        .doc-badge-ref {
            font-size: 11px;
            color: #cbd5e1;
            margin-top: 2px;
        }

        .hero-player {
            display: flex;
            gap: 22px;
            align-items: center;
        }

        .avatar-box {
            width: 108px;
            height: 124px;
            border-radius: 10px;
            overflow: hidden;
            border: 3px solid rgba(255, 255, 255, 0.85);
            background: rgba(255, 255, 255, 0.12);
            flex-shrink: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 32px;
            font-weight: 800;
            color: #ffffff;
        }

        .avatar-box img {
            width: 100%;
            height: 100%;
            object-fit: cover;
        }

        .player-name {
            font-size: 28px;
            font-weight: 800;
            margin: 0 0 4px 0;
            line-height: 1.15;
        }

        .player-headline {
            font-size: 14px;
            color: #e2e8f0;
            margin: 0 0 10px 0;
            font-weight: 400;
        }

        .pill-row {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
        }

        .pill {
            font-size: 11px;
            font-weight: 600;
            padding: 3px 10px;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.16);
            color: #ffffff;
        }

        .pill-accent {
            background: var(--cv-accent);
        }

        .kpi-strip {
            display: grid;
            grid-template-columns: repeat(5, 1fr);
            border-bottom: 1px solid #e2e8f0;
            background: var(--cv-soft);
        }

        .kpi-cell {
            padding: 14px 10px;
            text-align: center;
            border-right: 1px solid #e2e8f0;
        }

        .kpi-cell:last-child {
            border-right: none;
        }

        .kpi-val {
            font-size: 20px;
            font-weight: 800;
            color: var(--cv-primary);
            line-height: 1.15;
        }

        .kpi-lbl {
            font-size: 10px;
            text-transform: uppercase;
            letter-spacing: 0.7px;
            color: #64748b;
            font-weight: 600;
            margin-top: 3px;
        }

        .cv-body {
            display: grid;
            grid-template-columns: 255px 1fr;
            min-height: 620px;
        }

        .cv-sidebar {
            background: #f8fafc;
            border-right: 1px solid #e2e8f0;
            padding: 22px 20px;
        }

        .cv-main {
            padding: 22px 26px;
        }

        .section {
            margin-bottom: 18px;
        }

        .section:last-child {
            margin-bottom: 0;
        }

        .section-title {
            font-size: 11px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 1px;
            color: var(--cv-primary);
            border-bottom: 2px solid var(--cv-accent);
            padding-bottom: 4px;
            margin: 0 0 10px 0;
        }

        .fact-row {
            display: flex;
            justify-content: space-between;
            gap: 8px;
            font-size: 12px;
            padding: 4px 0;
            border-bottom: 1px dashed #e2e8f0;
        }

        .fact-row:last-child {
            border-bottom: none;
        }

        .fact-k {
            color: #64748b;
            font-weight: 500;
        }

        .fact-v {
            color: #0f172a;
            font-weight: 600;
            text-align: right;
        }

        .body-text {
            font-size: 12.5px;
            line-height: 1.55;
            color: #334155;
            margin: 0;
            white-space: pre-line;
        }

        .tag-wrap {
            display: flex;
            flex-wrap: wrap;
            gap: 5px;
        }

        .strength-tag {
            font-size: 11px;
            font-weight: 600;
            padding: 3px 9px;
            border-radius: 5px;
            background: #e2e8f0;
            color: #0f172a;
        }

        .stat-grid {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 8px;
        }

        .stat-box {
            border: 1px solid #e2e8f0;
            border-radius: 7px;
            padding: 9px 10px;
            background: #ffffff;
        }

        .stat-box-val {
            font-size: 16px;
            font-weight: 800;
            color: var(--cv-primary);
        }

        .stat-box-lbl {
            font-size: 10.5px;
            color: #64748b;
            font-weight: 500;
        }

        .metric-bar-row {
            margin-bottom: 8px;
        }

        .metric-bar-head {
            display: flex;
            justify-content: space-between;
            font-size: 11.5px;
            margin-bottom: 3px;
        }

        .metric-track {
            height: 7px;
            background: #e2e8f0;
            border-radius: 999px;
            overflow: hidden;
        }

        .metric-fill {
            height: 100%;
            background: linear-gradient(90deg, var(--cv-primary), var(--cv-accent));
            border-radius: 999px;
        }

        .timeline-item {
            margin-bottom: 9px;
            padding-left: 10px;
            border-left: 2.5px solid var(--cv-accent);
        }

        .timeline-title {
            font-size: 12.5px;
            font-weight: 700;
            color: #0f172a;
        }

        .timeline-meta {
            font-size: 11px;
            color: #64748b;
        }

        .quote-box {
            background: var(--cv-soft);
            border-left: 3.5px solid var(--cv-primary);
            padding: 10px 14px;
            border-radius: 0 6px 6px 0;
            font-size: 12px;
            line-height: 1.55;
            font-style: italic;
            color: #1e293b;
        }

        .video-link {
            display: block;
            font-size: 11.5px;
            color: var(--cv-primary);
            text-decoration: none;
            margin-bottom: 4px;
            word-break: break-all;
        }

        .cv-footer {
            background: #f8fafc;
            border-top: 1px solid #e2e8f0;
            padding: 12px 26px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 10.5px;
            color: #64748b;
        }

        @media print {
            @page {
                size: A4;
                margin: 8mm;
            }
            body {
                background: #ffffff;
                padding: 0;
            }
            .no-print-bar {
                display: none !important;
            }
            .cv-sheet {
                box-shadow: none;
                border: none;
                border-radius: 0;
                max-width: 100%;
            }
        }
    </style>
</head>
<body>
    <div class="no-print-bar">
        <button class="btn btn-back" onclick="window.close()">Close Preview</button>
        <button class="btn btn-print" onclick="window.print()">Print / Save as PDF</button>
    </div>

    <div class="cv-sheet">
        <header class="cv-hero">
            <div class="hero-top">
                <div class="brand-row">
                    <img class="brand-logo" src="${ACADEMY_LOGO_DATA_URI}" alt="PFA Logo" />
                    <div>
                        <div class="brand-title">PIONEERS FOOTBALL ACADEMY</div>
                        <div class="brand-sub">${escapeHtml(player.centre?.name || 'Official Academy Athlete Profile')}</div>
                    </div>
                </div>
                <div class="doc-badge">
                    <div class="doc-badge-title">Official Player Football CV</div>
                    <div class="doc-badge-ref">Ref: ${escapeHtml(editorial.referenceCode)}</div>
                </div>
            </div>

            <div class="hero-player">
                ${
                    cfg.showPhoto !== false
                        ? `<div class="avatar-box">
                    ${
                        editorial.effectivePhotoUrl && /^https?:\/\//i.test(editorial.effectivePhotoUrl)
                            ? `<img src="${escapeHtml(editorial.effectivePhotoUrl)}" alt="${escapeHtml(player.fullName)}" />`
                            : escapeHtml(initials)
                    }
                </div>`
                        : ''
                }
                <div>
                    <h1 class="player-name">${escapeHtml(player.fullName)}</h1>
                    <p class="player-headline">
                        ${escapeHtml(
                            editorial.headline ||
                                `${positionsText || 'Academy Player'} • ${player.profile.category} Squad`
                        )}
                    </p>
                    <div class="pill-row">
                        ${player.profile.position ? `<span class="pill pill-accent">${escapeHtml(player.profile.position)}</span>` : ''}
                        <span class="pill">${escapeHtml(player.profile.category)}</span>
                        ${
                            player.profile.preferredJerseyNumber !== null
                                ? `<span class="pill">Shirt #${player.profile.preferredJerseyNumber}</span>`
                                : ''
                        }
                        <span class="pill">${escapeHtml(player.profile.dominantFoot)} Foot</span>
                        <span class="pill">Joined ${escapeHtml(tenure.joinedMonthYear)}</span>
                    </div>
                </div>
            </div>
        </header>

        <section class="kpi-strip">
            <div class="kpi-cell">
                <div class="kpi-val">${escapeHtml(tenure.joinedMonthYear)}</div>
                <div class="kpi-lbl">Joined Academy</div>
            </div>
            <div class="kpi-cell">
                <div class="kpi-val">${stats.totalCaps}</div>
                <div class="kpi-lbl">Total Caps</div>
            </div>
            <div class="kpi-cell">
                <div class="kpi-val">${stats.totalGoals}</div>
                <div class="kpi-lbl">Goals Scored</div>
            </div>
            <div class="kpi-cell">
                <div class="kpi-val">${stats.totalAssists}</div>
                <div class="kpi-lbl">Assists</div>
            </div>
            <div class="kpi-cell">
                <div class="kpi-val">${
                    assessments.latest ? `${assessments.latest.overallAverage.toFixed(1)}/5` : stats.goalsPerMatch.toFixed(2)
                }</div>
                <div class="kpi-lbl">${assessments.latest ? 'Latest Rating' : 'Goals / Cap'}</div>
            </div>
        </section>

        <div class="cv-body">
            <aside class="cv-sidebar">
                <div class="section">
                    <h2 class="section-title">Athlete Bio</h2>
                    <div class="fact-row"><span class="fact-k">Date of Birth</span><span class="fact-v">${escapeHtml(player.dateOfBirth)}</span></div>
                    <div class="fact-row"><span class="fact-k">Age</span><span class="fact-v">${escapeHtml(player.age)}</span></div>
                    <div class="fact-row"><span class="fact-k">Nationality</span><span class="fact-v">${escapeHtml(player.country || 'Nigeria')}</span></div>
                    ${
                        player.stateOfOrigin
                            ? `<div class="fact-row"><span class="fact-k">State of Origin</span><span class="fact-v">${escapeHtml(player.stateOfOrigin)}</span></div>`
                            : ''
                    }
                    <div class="fact-row"><span class="fact-k">Primary Position</span><span class="fact-v">${escapeHtml(player.profile.position || 'Unassigned')}</span></div>
                    ${
                        editorial.secondaryPositions.length > 0
                            ? `<div class="fact-row"><span class="fact-k">Secondary Pos.</span><span class="fact-v">${escapeHtml(editorial.secondaryPositions.join(', '))}</span></div>`
                            : ''
                    }
                    <div class="fact-row"><span class="fact-k">Dominant Foot</span><span class="fact-v">${escapeHtml(player.profile.dominantFoot)}</span></div>
                    <div class="fact-row"><span class="fact-k">Academy Joined</span><span class="fact-v">${escapeHtml(tenure.joinedMonthYear)}</span></div>
                    <div class="fact-row"><span class="fact-k">Tenure</span><span class="fact-v">${escapeHtml(tenure.tenureLabel)}</span></div>
                </div>

                ${
                    cfg.showPhysicalMetrics
                        ? `<div class="section">
                    <h2 class="section-title">Physical Profile</h2>
                    <div class="fact-row"><span class="fact-k">Height</span><span class="fact-v">${physical.heightCm ? `${physical.heightCm} cm` : '—'}</span></div>
                    <div class="fact-row"><span class="fact-k">Weight</span><span class="fact-v">${physical.weightKg ? `${physical.weightKg} kg` : '—'}</span></div>
                    <div class="fact-row"><span class="fact-k">BMI</span><span class="fact-v">${physical.bmi ? `${physical.bmi}` : '—'}</span></div>
                    ${
                        physical.peakSpeedKmh
                            ? `<div class="fact-row"><span class="fact-k">Peak Sprint Speed</span><span class="fact-v">${physical.peakSpeedKmh} km/h</span></div>`
                            : ''
                    }
                    ${
                        physical.latestSpeedKmh
                            ? `<div class="fact-row"><span class="fact-k">Latest Speed</span><span class="fact-v">${physical.latestSpeedKmh} km/h</span></div>`
                            : ''
                    }
                </div>`
                        : ''
                }

                ${
                    cfg.showTrainingAttendance && training.totalSessions > 0
                        ? `<div class="section">
                    <h2 class="section-title">Training Commitment</h2>
                    <div class="fact-row"><span class="fact-k">Attendance Rate</span><span class="fact-v">${training.attendanceRate !== null ? `${training.attendanceRate}%` : '—'}</span></div>
                    <div class="fact-row"><span class="fact-k">Sessions Attended</span><span class="fact-v">${training.presentCount} / ${training.totalSessions}</span></div>
                </div>`
                        : ''
                }

                ${
                    editorial.keyStrengths.length > 0
                        ? `<div class="section">
                    <h2 class="section-title">Key Strengths</h2>
                    <div class="tag-wrap">
                        ${editorial.keyStrengths.map((s) => `<span class="strength-tag">${escapeHtml(s)}</span>`).join('')}
                    </div>
                </div>`
                        : ''
                }

                <div class="section">
                    <h2 class="section-title">Scouting &amp; Academy Contact</h2>
                    <div class="fact-row"><span class="fact-k">Academy</span><span class="fact-v">Pioneers Football Academy</span></div>
                    <div class="fact-row"><span class="fact-k">Official Email</span><span class="fact-v">pioneersfootballacademy@gmail.com</span></div>
                    ${
                        player.centre?.name
                            ? `<div class="fact-row"><span class="fact-k">Centre</span><span class="fact-v">${escapeHtml(player.centre.name)}</span></div>`
                            : ''
                    }
                    ${
                        player.centre?.phone
                            ? `<div class="fact-row"><span class="fact-k">Official Phone</span><span class="fact-v">${escapeHtml(player.centre.phone)}</span></div>`
                            : ''
                    }
                    ${
                        player.centre?.address
                            ? `<div class="fact-row"><span class="fact-k">Location</span><span class="fact-v">${escapeHtml(player.centre.address)}</span></div>`
                            : ''
                    }
                    ${
                        cfg.showPersonalContact
                            ? `
                            ${player.phone ? `<div class="fact-row"><span class="fact-k">Player Phone</span><span class="fact-v">${escapeHtml(player.phone)}</span></div>` : ''}
                            ${player.email ? `<div class="fact-row"><span class="fact-k">Player Email</span><span class="fact-v">${escapeHtml(player.email)}</span></div>` : ''}
                            ${player.parentName ? `<div class="fact-row"><span class="fact-k">Guardian</span><span class="fact-v">${escapeHtml(player.parentName)}</span></div>` : ''}
                            ${player.parentPhone ? `<div class="fact-row"><span class="fact-k">Guardian Phone</span><span class="fact-v">${escapeHtml(player.parentPhone)}</span></div>` : ''}
                            `
                            : `<p class="body-text" style="font-size: 10.5px; color: #64748b; margin-top: 6px;">Direct player/guardian contact is safeguarded; please direct all trials and scouting enquiries through the academy office.</p>`
                    }
                </div>
            </aside>

            <main class="cv-main">
                ${
                    editorial.playingStyle
                        ? `<div class="section">
                    <h2 class="section-title">Player Profile &amp; Playing Style</h2>
                    <p class="body-text">${escapeHtml(editorial.playingStyle)}</p>
                </div>`
                        : ''
                }

                <div class="section">
                    <h2 class="section-title">Career Match Statistics</h2>
                    <div class="stat-grid">
                        <div class="stat-box">
                            <div class="stat-box-val">${stats.totalCaps}</div>
                            <div class="stat-box-lbl">Total Caps (${stats.starts} Starts, ${stats.subAppearances} Sub${stats.legacyCaps > 0 ? `, +${stats.legacyCaps} Prior` : ''})</div>
                        </div>
                        <div class="stat-box">
                            <div class="stat-box-val">${stats.totalGoals}</div>
                            <div class="stat-box-lbl">Total Goals (${stats.penaltyGoals} Pen, ${stats.freekickGoals} FK)</div>
                        </div>
                        <div class="stat-box">
                            <div class="stat-box-val">${stats.totalAssists}</div>
                            <div class="stat-box-lbl">Assists (${stats.goalsPerMatch.toFixed(2)} Goals / Cap)</div>
                        </div>
                        <div class="stat-box">
                            <div class="stat-box-val">${stats.competitiveCaps} / ${stats.friendlyCaps}</div>
                            <div class="stat-box-lbl">Competitive / Friendly Caps</div>
                        </div>
                        ${
                            cfg.showDiscipline
                                ? `<div class="stat-box">
                            <div class="stat-box-val">${stats.yellowCards}Y / ${stats.redCards}R</div>
                            <div class="stat-box-lbl">Disciplinary Record</div>
                        </div>`
                                : ''
                        }
                        <div class="stat-box">
                            <div class="stat-box-val">${escapeHtml(tenure.joinedMonthYear)}</div>
                            <div class="stat-box-lbl">Academy Start (${escapeHtml(tenure.tenureLabel)})</div>
                        </div>
                    </div>
                </div>

                ${
                    cfg.showAssessments && assessments.latest
                        ? `<div class="section">
                    <h2 class="section-title">Technical &amp; Tactical Evaluation (${escapeHtml(assessments.latestDate || 'Latest')})</h2>
                    ${renderRatingBar('Technique (Ball Control & Passing)', assessments.latest.techniqueAvg)}
                    ${renderRatingBar('Game Insight (Scanning, Decision & Positioning)', assessments.latest.insightAvg)}
                    ${renderRatingBar('Speed & Agility', assessments.latest.speedAvg)}
                    <div style="font-size: 11px; color: #64748b; margin-top: 4px;">
                        Overall Score: <strong>${assessments.latest.totalScore} / 35</strong> (${assessments.latest.overallAverage.toFixed(2)} / 5.00)${
                            assessments.careerOverallAverage !== null
                                ? ` • Career Avg across ${assessments.count} evaluation${assessments.count === 1 ? '' : 's'}: <strong>${assessments.careerOverallAverage.toFixed(2)} / 5.00</strong>`
                                : ''
                        }
                    </div>
                </div>`
                        : ''
                }

                ${
                    cfg.showAchievements && editorial.achievements.length > 0
                        ? `<div class="section">
                    <h2 class="section-title">Honours, Tournaments &amp; Achievements</h2>
                    ${editorial.achievements
                        .map(
                            (a) => `
                        <div class="timeline-item">
                            <div class="timeline-title">${escapeHtml(a.title)} ${a.year ? `(${escapeHtml(a.year)})` : ''}</div>
                            ${a.competition ? `<div class="timeline-meta">${escapeHtml(a.competition)}</div>` : ''}
                            ${a.notes ? `<p class="body-text" style="font-size: 11.5px; margin-top: 2px;">${escapeHtml(a.notes)}</p>` : ''}
                        </div>`
                        )
                        .join('')}
                </div>`
                        : ''
                }

                ${
                    cfg.showPreviousClubs && editorial.previousClubs.length > 0
                        ? `<div class="section">
                    <h2 class="section-title">Club &amp; Academy History</h2>
                    <div class="timeline-item">
                        <div class="timeline-title">Pioneers Football Academy (${escapeHtml(player.centre?.name || 'Academy')})</div>
                        <div class="timeline-meta">${escapeHtml(tenure.joinedMonthYear)} — Present • ${escapeHtml(player.profile.category)}</div>
                    </div>
                    ${editorial.previousClubs
                        .map(
                            (c) => `
                        <div class="timeline-item">
                            <div class="timeline-title">${escapeHtml(c.clubName)}</div>
                            <div class="timeline-meta">${escapeHtml(c.startMonthYear)}${c.endMonthYear ? ` — ${escapeHtml(c.endMonthYear)}` : ''}${c.role ? ` • ${escapeHtml(c.role)}` : ''}</div>
                        </div>`
                        )
                        .join('')}
                </div>`
                        : ''
                }

                ${
                    cfg.showEducation && editorial.education.length > 0
                        ? `<div class="section">
                    <h2 class="section-title">Education</h2>
                    ${editorial.education
                        .map(
                            (e) => `
                        <div class="timeline-item">
                            <div class="timeline-title">${escapeHtml(e.institution)}</div>
                            <div class="timeline-meta">${[e.level, e.period].filter(Boolean).map(escapeHtml).join(' • ')}</div>
                        </div>`
                        )
                        .join('')}
                </div>`
                        : ''
                }

                ${
                    cfg.showCoachEndorsement && editorial.coachEndorsement
                        ? `<div class="section">
                    <h2 class="section-title">Coach / Academy Endorsement</h2>
                    <div class="quote-box">“${escapeHtml(editorial.coachEndorsement)}”</div>
                </div>`
                        : ''
                }

                ${
                    cfg.showHighlightVideos && editorial.highlightVideos.length > 0
                        ? `<div class="section">
                    <h2 class="section-title">Match Footage &amp; Highlight Links</h2>
                    ${editorial.highlightVideos
                        .map(
                            (v) =>
                                `<a class="video-link" href="${escapeHtml(v.url)}" target="_blank" rel="noopener noreferrer"><strong>${escapeHtml(v.title)}:</strong> ${escapeHtml(v.url)}</a>`
                        )
                        .join('')}
                </div>`
                        : ''
                }
            </main>
        </div>

        <footer class="cv-footer">
            <span>Verified by Pioneers Football Academy Management • Ref: ${escapeHtml(editorial.referenceCode)}</span>
            <span>Generated on ${escapeHtml(generatedDate)}</span>
        </footer>
    </div>
</body>
</html>`;
    }
}

export const playerCvService = new PlayerCvService();
