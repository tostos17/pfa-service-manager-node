import { AppDataSource } from '../config/database';
import { PlayerAssessment } from '../model/PlayerAssessment';
import { Player } from '../model/Player';
import { Term } from '../model/Term';
import { User } from '../model/User';
import { AppError } from '../error/AppError';
import { centreService } from './CentreService';

export interface AssessmentScoresInput {
    ballControl: number;
    passing: number;
    scanning: number;
    decision: number;
    positionalPlay: number;
    sprint: number;
    agility: number;
}

export interface CreateAssessmentPayload extends AssessmentScoresInput {
    playerId: number | string;
    termId: number | string;
    assessmentDate: string;
    assessorName?: string;
    remarks?: string;
}

export function computeAssessmentMetrics(scores: AssessmentScoresInput) {
    const fields: Array<[keyof AssessmentScoresInput, string]> = [
        ['ballControl', 'Ball Control'],
        ['passing', 'Passing'],
        ['scanning', 'Scanning'],
        ['decision', 'Decision'],
        ['positionalPlay', 'Positional Play'],
        ['sprint', 'Sprint'],
        ['agility', 'Agility']
    ];

    const parsed: Record<string, number> = {};
    for (const [key, label] of fields) {
        const val = Number(scores[key]);
        if (!Number.isInteger(val) || val < 1 || val > 5) {
            throw new AppError(`${label} score must be a whole number between 1 and 5.`, 400, 'Bad Request');
        }
        parsed[key] = val;
    }

    const totalScore =
        parsed.ballControl +
        parsed.passing +
        parsed.scanning +
        parsed.decision +
        parsed.positionalPlay +
        parsed.sprint +
        parsed.agility;

    const techniqueAvg = Math.round(((parsed.ballControl + parsed.passing) / 2) * 100) / 100;
    const insightAvg = Math.round(((parsed.scanning + parsed.decision + parsed.positionalPlay) / 3) * 100) / 100;
    const speedAvg = Math.round(((parsed.sprint + parsed.agility) / 2) * 100) / 100;
    const overallAverage = Math.round((totalScore / 7) * 100) / 100;

    return {
        ballControl: parsed.ballControl,
        passing: parsed.passing,
        scanning: parsed.scanning,
        decision: parsed.decision,
        positionalPlay: parsed.positionalPlay,
        sprint: parsed.sprint,
        agility: parsed.agility,
        totalScore,
        techniqueAvg,
        insightAvg,
        speedAvg,
        overallAverage,
        performanceBand: getPerformanceBand(overallAverage)
    };
}

export function getPerformanceBand(avg: number): string {
    if (avg >= 4.5) return 'Outstanding';
    if (avg >= 3.5) return 'Proficient';
    if (avg >= 2.5) return 'Competent';
    if (avg >= 1.5) return 'Developing';
    return 'Needs Improvement';
}

export class AssessmentService {
    private async resolveAssessorName(userId?: number, providedName?: string): Promise<{ user: User | null; name: string }> {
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

    async getEligiblePlayers(filter: { centreId?: number; category?: string }) {
        const qb = AppDataSource.getRepository(Player)
            .createQueryBuilder('player')
            .leftJoinAndSelect('player.centre', 'centre')
            .leftJoinAndSelect('player.playerProfile', 'profile')
            .leftJoinAndSelect('profile.category', 'category')
            .where("player.status = 'ACTIVE'")
            .orderBy('player.firstName', 'ASC')
            .addOrderBy('player.lastName', 'ASC');

        if (filter.centreId !== undefined && !isNaN(filter.centreId)) {
            qb.andWhere('centre.id = :centreId', { centreId: filter.centreId });
        }

        if (filter.category && filter.category.trim() !== '') {
            qb.andWhere('UPPER(COALESCE(category.name, \'\')) = :cat', { cat: filter.category.trim().toUpperCase() });
        }

        const players = await qb.getMany();
        return players.map((p) => ({
            id: Number(p.id),
            playerId: p.playerId,
            firstName: p.firstName,
            lastName: p.lastName,
            fullName: `${p.firstName} ${p.lastName}`.trim(),
            category: p.playerProfile?.category?.name || 'GENERAL',
            centreId: p.centre ? Number(p.centre.id) : null,
            centreCode: p.centre ? p.centre.code : null,
            centreName: p.centre ? p.centre.name : null
        }));
    }

    async listAssessments(filter: {
        search?: string;
        centreId?: number;
        termId?: number;
        sessionId?: number;
        category?: string;
        dateFrom?: string;
        dateTo?: string;
    }) {
        const repo = AppDataSource.getRepository(PlayerAssessment);
        const qb = repo
            .createQueryBuilder('a')
            .leftJoinAndSelect('a.player', 'player')
            .leftJoinAndSelect('player.playerProfile', 'profile')
            .leftJoinAndSelect('profile.category', 'playerCategory')
            .leftJoinAndSelect('a.centre', 'centre')
            .leftJoinAndSelect('a.term', 'term')
            .leftJoinAndSelect('term.session', 'session')
            .orderBy('a.assessmentDate', 'DESC')
            .addOrderBy('a.id', 'DESC');

        if (filter.centreId !== undefined && !isNaN(filter.centreId)) {
            qb.andWhere('centre.id = :centreId', { centreId: filter.centreId });
        }
        if (filter.termId !== undefined && !isNaN(filter.termId)) {
            qb.andWhere('term.id = :termId', { termId: filter.termId });
        }
        if (filter.sessionId !== undefined && !isNaN(filter.sessionId)) {
            qb.andWhere('session.id = :sessionId', { sessionId: filter.sessionId });
        }
        if (filter.category && filter.category.trim() !== '') {
            qb.andWhere("UPPER(COALESCE(a.categoryName, playerCategory.name, '')) = :category", {
                category: filter.category.trim().toUpperCase()
            });
        }
        if (filter.dateFrom) {
            qb.andWhere('a.assessmentDate >= :dateFrom', { dateFrom: filter.dateFrom });
        }
        if (filter.dateTo) {
            qb.andWhere('a.assessmentDate <= :dateTo', { dateTo: filter.dateTo });
        }
        if (filter.search && filter.search.trim() !== '') {
            const q = `%${filter.search.trim().toLowerCase()}%`;
            qb.andWhere(
                "(LOWER(player.firstName) LIKE :q OR LOWER(player.lastName) LIKE :q OR LOWER(CONCAT(player.firstName, ' ', player.lastName)) LIKE :q OR LOWER(COALESCE(a.assessorName, '')) LIKE :q OR LOWER(COALESCE(centre.name, '')) LIKE :q)",
                { q }
            );
        }

        const records = await qb.getMany();
        return records.map((r) => this.mapToDto(r));
    }

    async getAssessmentsByPlayer(playerIdentifier: string, coachCentreId?: number | null) {
        const playerRepo = AppDataSource.getRepository(Player);
        let player = await playerRepo.findOne({
            where: { playerId: playerIdentifier },
            relations: ['centre']
        });

        if (!player) {
            const numId = Number(playerIdentifier);
            if (!isNaN(numId)) {
                player = await playerRepo.findOne({ where: { id: numId }, relations: ['centre'] });
            }
        }

        if (!player) {
            throw new AppError(`Player not found: ${playerIdentifier}`, 404, 'Not Found');
        }

        if (coachCentreId && Number(player.centre?.id) !== Number(coachCentreId)) {
            throw new AppError('You do not have access to assessment records for players in another centre.', 403, 'Forbidden');
        }

        const records = await AppDataSource.getRepository(PlayerAssessment).find({
            where: { player: { id: player.id } },
            relations: ['player', 'player.playerProfile', 'player.playerProfile.category', 'centre', 'term', 'term.session'],
            order: { assessmentDate: 'DESC', id: 'DESC' }
        });

        return records.map((r) => this.mapToDto(r));
    }

    async createAssessment(
        payload: CreateAssessmentPayload,
        context: { userId?: number; coachCentreId?: number | null }
    ) {
        const playerRepo = AppDataSource.getRepository(Player);
        const termRepo = AppDataSource.getRepository(Term);
        const assessmentRepo = AppDataSource.getRepository(PlayerAssessment);

        const numericPlayerId = Number(payload.playerId);
        let player = !isNaN(numericPlayerId)
            ? await playerRepo.findOne({
                  where: { id: numericPlayerId },
                  relations: ['centre', 'playerProfile', 'playerProfile.category']
              })
            : null;

        if (!player) {
            player = await playerRepo.findOne({
                where: { playerId: String(payload.playerId) },
                relations: ['centre', 'playerProfile', 'playerProfile.category']
            });
        }

        if (!player) {
            throw new AppError('Selected player could not be found.', 404, 'Not Found');
        }

        const centre = player.centre || (await centreService.getDefaultCentre());

        if (context.coachCentreId && Number(centre.id) !== Number(context.coachCentreId)) {
            throw new AppError('Coaches can only record assessment scores for players in their assigned centre.', 403, 'Forbidden');
        }

        const term = await termRepo.findOne({
            where: { id: Number(payload.termId) },
            relations: ['session']
        });
        if (!term) {
            throw new AppError('Selected academic term not found.', 404, 'Not Found');
        }

        if (!payload.assessmentDate) {
            throw new AppError('Assessment date is required.', 400, 'Bad Request');
        }

        const metrics = computeAssessmentMetrics(payload);
        const assessor = await this.resolveAssessorName(context.userId, payload.assessorName);

        const record = assessmentRepo.create({
            player,
            centre,
            term,
            categoryName: player.playerProfile?.category?.name || 'GENERAL',
            assessmentDate: payload.assessmentDate,
            assessorUser: assessor.user,
            assessorName: assessor.name,
            ballControl: metrics.ballControl,
            passing: metrics.passing,
            scanning: metrics.scanning,
            decision: metrics.decision,
            positionalPlay: metrics.positionalPlay,
            sprint: metrics.sprint,
            agility: metrics.agility,
            totalScore: metrics.totalScore,
            overallAverage: metrics.overallAverage,
            remarks: payload.remarks?.trim() || null
        });

        const saved = await assessmentRepo.save(record);
        return this.mapToDto(saved);
    }

    async createBatchAssessments(
        batchPayload: {
            termId: number | string;
            assessmentDate: string;
            assessorName?: string;
            entries: Array<
                AssessmentScoresInput & {
                    playerId: number | string;
                    remarks?: string;
                }
            >;
        },
        context: { userId?: number; coachCentreId?: number | null }
    ) {
        if (!Array.isArray(batchPayload.entries) || batchPayload.entries.length === 0) {
            throw new AppError('Please provide at least one player assessment entry.', 400, 'Bad Request');
        }
        if (!batchPayload.termId || !batchPayload.assessmentDate) {
            throw new AppError('Academic term and assessment date are required.', 400, 'Bad Request');
        }

        const term = await AppDataSource.getRepository(Term).findOne({
            where: { id: Number(batchPayload.termId) },
            relations: ['session']
        });
        if (!term) {
            throw new AppError('Selected academic term not found.', 404, 'Not Found');
        }

        const assessor = await this.resolveAssessorName(context.userId, batchPayload.assessorName);

        return await AppDataSource.transaction(async (manager) => {
            const playerRepo = manager.getRepository(Player);
            const assessmentRepo = manager.getRepository(PlayerAssessment);
            const savedRecords: PlayerAssessment[] = [];

            for (const entry of batchPayload.entries) {
                const player = await playerRepo.findOne({
                    where: { id: Number(entry.playerId) },
                    relations: ['centre', 'playerProfile', 'playerProfile.category']
                });
                if (!player) {
                    throw new AppError(`Player ID ${entry.playerId} not found.`, 404, 'Not Found');
                }
                const centre = player.centre || (await centreService.getDefaultCentre());
                if (context.coachCentreId && Number(centre.id) !== Number(context.coachCentreId)) {
                    throw new AppError(
                        `Cannot record assessment for ${player.firstName} ${player.lastName} — player belongs to another centre.`,
                        403,
                        'Forbidden'
                    );
                }

                const metrics = computeAssessmentMetrics(entry);
                const record = assessmentRepo.create({
                    player,
                    centre,
                    term,
                    categoryName: player.playerProfile?.category?.name || 'GENERAL',
                    assessmentDate: batchPayload.assessmentDate,
                    assessorUser: assessor.user,
                    assessorName: assessor.name,
                    ballControl: metrics.ballControl,
                    passing: metrics.passing,
                    scanning: metrics.scanning,
                    decision: metrics.decision,
                    positionalPlay: metrics.positionalPlay,
                    sprint: metrics.sprint,
                    agility: metrics.agility,
                    totalScore: metrics.totalScore,
                    overallAverage: metrics.overallAverage,
                    remarks: entry.remarks?.trim() || null
                });
                const saved = await assessmentRepo.save(record);
                savedRecords.push(saved);
            }

            return savedRecords.map((r) => this.mapToDto(r));
        });
    }

    async updateAssessment(
        id: number,
        payload: Partial<CreateAssessmentPayload>,
        context: { userId?: number; coachCentreId?: number | null }
    ) {
        const repo = AppDataSource.getRepository(PlayerAssessment);
        const existing = await repo.findOne({
            where: { id },
            relations: ['player', 'player.playerProfile', 'player.playerProfile.category', 'centre', 'term', 'term.session']
        });

        if (!existing) {
            throw new AppError(`Assessment record #${id} not found.`, 404, 'Not Found');
        }

        if (context.coachCentreId && Number(existing.centre?.id) !== Number(context.coachCentreId)) {
            throw new AppError('Coaches can only edit assessments belonging to their assigned centre.', 403, 'Forbidden');
        }

        if (payload.termId !== undefined) {
            const term = await AppDataSource.getRepository(Term).findOne({
                where: { id: Number(payload.termId) },
                relations: ['session']
            });
            if (!term) {
                throw new AppError('Selected academic term not found.', 404, 'Not Found');
            }
            existing.term = term;
        }

        if (payload.assessmentDate) {
            existing.assessmentDate = payload.assessmentDate;
        }
        if (payload.assessorName !== undefined) {
            existing.assessorName = payload.assessorName?.trim() || existing.assessorName;
        }
        if (payload.remarks !== undefined) {
            existing.remarks = payload.remarks?.trim() || null;
        }

        const metrics = computeAssessmentMetrics({
            ballControl: payload.ballControl ?? existing.ballControl,
            passing: payload.passing ?? existing.passing,
            scanning: payload.scanning ?? existing.scanning,
            decision: payload.decision ?? existing.decision,
            positionalPlay: payload.positionalPlay ?? existing.positionalPlay,
            sprint: payload.sprint ?? existing.sprint,
            agility: payload.agility ?? existing.agility
        });

        existing.ballControl = metrics.ballControl;
        existing.passing = metrics.passing;
        existing.scanning = metrics.scanning;
        existing.decision = metrics.decision;
        existing.positionalPlay = metrics.positionalPlay;
        existing.sprint = metrics.sprint;
        existing.agility = metrics.agility;
        existing.totalScore = metrics.totalScore;
        existing.overallAverage = metrics.overallAverage;

        const saved = await repo.save(existing);
        return this.mapToDto(saved);
    }

    async deleteAssessment(id: number) {
        const repo = AppDataSource.getRepository(PlayerAssessment);
        const existing = await repo.findOne({ where: { id } });
        if (!existing) {
            throw new AppError(`Assessment record #${id} not found.`, 404, 'Not Found');
        }
        await repo.remove(existing);
        return { deletedId: id };
    }

    private mapToDto(record: PlayerAssessment) {
        const techniqueAvg = Math.round(((Number(record.ballControl) + Number(record.passing)) / 2) * 100) / 100;
        const insightAvg =
            Math.round(((Number(record.scanning) + Number(record.decision) + Number(record.positionalPlay)) / 3) * 100) / 100;
        const speedAvg = Math.round(((Number(record.sprint) + Number(record.agility)) / 2) * 100) / 100;
        const overallAverage = parseFloat(record.overallAverage.toString());

        return {
            id: Number(record.id),
            playerDbId: record.player ? Number(record.player.id) : null,
            playerId: record.player ? record.player.playerId : null,
            playerName: record.player ? `${record.player.firstName} ${record.player.lastName}`.trim() : 'Unknown',
            category: record.categoryName || record.player?.playerProfile?.category?.name || 'GENERAL',
            centreId: record.centre ? Number(record.centre.id) : null,
            centreCode: record.centre ? record.centre.code : null,
            centreName: record.centre ? record.centre.name : null,
            termId: record.term ? Number(record.term.id) : null,
            termName: record.term ? record.term.name : 'N/A',
            sessionId: record.term?.session ? Number(record.term.session.id) : null,
            sessionName: record.term?.session ? record.term.session.name : 'N/A',
            termDisplayName: record.term?.session ? `${record.term.session.name} - ${record.term.name}` : record.term?.name || 'N/A',
            assessmentDate: record.assessmentDate,
            assessorName: record.assessorName || 'Academy Coach',
            ballControl: Number(record.ballControl),
            passing: Number(record.passing),
            scanning: Number(record.scanning),
            decision: Number(record.decision),
            positionalPlay: Number(record.positionalPlay),
            sprint: Number(record.sprint),
            agility: Number(record.agility),
            techniqueAvg,
            insightAvg,
            speedAvg,
            totalScore: Number(record.totalScore),
            maxScore: 35,
            overallAverage,
            performanceBand: getPerformanceBand(overallAverage),
            remarks: record.remarks || null,
            createdAt: record.createdAt
        };
    }
}

export const assessmentService = new AssessmentService();
