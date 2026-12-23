import { AppDataSource } from '../config/database';
import { Player } from '../model/Player';
import { Parent } from '../model/Parent';
import { Match } from '../model/Match';
import { TrainingSession } from '../model/TrainingSession';
import { Invoice } from '../model/Invoice';
import { Payment } from '../model/Payment';
import { TrainingAttendance } from '../model/TrainingAttendance';
import { PlayerAssessment } from '../model/PlayerAssessment';
import { getPerformanceBand } from './AssessmentService';
import { physicalMetricService } from './PhysicalMetricService';
import { trainingService } from './TrainingService';
import { authService } from './AuthService';
import { consentFormService, parseOptionalMediaConsent } from './ConsentFormService';
import { AppError } from '../error/AppError';

const getLocalDateString = (date: Date = new Date()): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

export const filterUpcomingTrainingSessions = <T extends { status?: string; date?: string | Date; endTime?: string }>(
    sessions: T[],
    now: Date = new Date(),
    limit: number = 5
): T[] => {
    return sessions
        .filter((session) => !trainingService.isSessionEnded(session, now))
        .slice(0, limit);
};

export class PortalService {
    private mapAssessmentForPortal(record: PlayerAssessment) {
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
            remarks: record.remarks || null
        };
    }

    private async getUpcomingTrainingsForCentre(
        centreId: number | null,
        limit: number = 5,
        now: Date = new Date()
    ) {
        const trainingRepository = AppDataSource.getRepository(TrainingSession);
        const todayStr = getLocalDateString(now);

        const trainingQb = trainingRepository
            .createQueryBuilder('ts')
            .leftJoinAndSelect('ts.centre', 'centre')
            .where("UPPER(COALESCE(ts.status, 'SCHEDULED')) NOT IN (:...excludedStatuses)", {
                excludedStatuses: ['COMPLETED', 'CANCELLED']
            })
            .andWhere('ts.date >= :today', { today: todayStr })
            .orderBy('ts.date', 'ASC')
            .addOrderBy('ts.startTime', 'ASC')
            .addOrderBy('ts.id', 'ASC');

        if (centreId !== null && centreId !== undefined) {
            trainingQb.andWhere("(ts.scope = 'ALL_CENTRES' OR centre.id = :centreId)", {
                centreId: Number(centreId)
            });
        }

        const candidateTrainings = await trainingQb.getMany();
        const upcomingTrainings = filterUpcomingTrainingSessions(candidateTrainings, now, limit);

        return upcomingTrainings.map((t) => ({
            ...t,
            centreId: t.centre ? Number(t.centre.id) : null,
            centreName: t.centre ? t.centre.name : null
        }));
    }

    // 1. Get Player Dashboard Data
    async getPlayerDashboard(userId: number) {
        const playerRepository = AppDataSource.getRepository(Player);
        const matchRepository = AppDataSource.getRepository(Match);

        const player = await playerRepository.findOne({
            where: { id: userId },
            relations: ['playerProfile', 'playerProfile.category', 'centre']
        });

        if (!player) {
            throw new AppError('Player profile not found', 404, 'Not Found');
        }

        // Fetch upcoming training sessions for player's centre or ALL_CENTRES special sessions
        const upcomingTrainings = await this.getUpcomingTrainingsForCentre(
            player.centre ? Number(player.centre.id) : null
        );

        // Fetch matches in player's category, or all matches if category is null
        const categoryId = player.playerProfile?.category?.id;
        const matchQuery: any = {
            relations: ['category'],
            where: { ended: false },
            order: { date: 'ASC', time: 'ASC' },
            take: 5
        };
        if (categoryId) {
            matchQuery.where = { ended: false, category: { id: categoryId } };
        }
        const upcomingMatches = await matchRepository.find(matchQuery);

        // Fetch count of missed training sessions
        const missedTrainingsCount = await AppDataSource.getRepository(TrainingAttendance).count({
            where: {
                player: { id: userId },
                attendeeType: 'PLAYER',
                status: 'ABSENT'
            }
        });

        // Fetch player's own assessment records
        const rawAssessments = await AppDataSource.getRepository(PlayerAssessment).find({
            where: { player: { id: userId } },
            relations: ['player', 'player.playerProfile', 'player.playerProfile.category', 'centre', 'term', 'term.session'],
            order: { assessmentDate: 'DESC', id: 'DESC' }
        });
        const assessments = rawAssessments.map((a) => this.mapAssessmentForPortal(a));

        // Fetch player's periodic physical development history (weight, height, speed)
        const physicalDevelopment = await physicalMetricService.getDevelopmentSummaryForPlayerId(userId);

        return {
            player: {
                id: player.id,
                playerId: player.playerId,
                firstName: player.firstName,
                lastName: player.lastName,
                email: player.email,
                phone: player.phone,
                dateOfBirth: player.dateOfBirth,
                status: player.status,
                registrationDate: player.registrationDate,
                passportUrl: player.passportUrl || null,
                centreId: player.centre ? Number(player.centre.id) : null,
                centreCode: player.centre ? player.centre.code : null,
                centreName: player.centre ? player.centre.name : null,
                profile: player.playerProfile ? {
                    heightCm: player.playerProfile.heightCm,
                    weightKg: player.playerProfile.weightKg,
                    dominantFoot: player.playerProfile.dominantFoot,
                    position: player.playerProfile.position ?? null,
                    preferredJerseyNumber: player.playerProfile.preferredJerseyNumber,
                    biography: player.playerProfile.biography,
                    category: player.playerProfile.category?.name || 'GENERAL'
                } : null
            },
            missedTrainingsCount,
            upcomingTrainings,
            upcomingMatches,
            assessments,
            physicalDevelopment
        };
    }

    // 2. Get Parent Dashboard Data (list of children, invoice ledger summaries)
    async getParentDashboard(userId: number) {
        const parentRepository = AppDataSource.getRepository(Parent);
        const playerRepository = AppDataSource.getRepository(Player);
        const invoiceRepository = AppDataSource.getRepository(Invoice);
        const paymentRepository = AppDataSource.getRepository(Payment);

        const parent = await parentRepository.findOne({
            where: { id: userId }
        });

        if (!parent) {
            throw new AppError('Parent profile not found', 404, 'Not Found');
        }

        // Fetch linked children with account discount & centre details
        const children = await playerRepository.find({
            where: { parent: { id: userId } },
            relations: ['playerProfile', 'playerProfile.category', 'centre', 'account']
        });

        // Fetch invoices, payments, and assessments for all linked children
        const childrenIds = children.map(c => c.id);
        let invoices: any[] = [];
        let payments: any[] = [];
        let assessments: any[] = [];

        if (childrenIds.length > 0) {
            const rawInvoices = await invoiceRepository.createQueryBuilder('invoice')
                .leftJoinAndSelect('invoice.account', 'account')
                .leftJoinAndSelect('account.player', 'player')
                .leftJoinAndSelect('invoice.term', 'term')
                .leftJoinAndSelect('term.session', 'session')
                .leftJoinAndSelect('invoice.adjustments', 'adjustments')
                .where('account.id IN (:...ids)', { ids: childrenIds })
                .orderBy('invoice.createdAt', 'DESC')
                .getMany();

            invoices = rawInvoices.map((inv) => {
                const netAmount = parseFloat(inv.totalAmount.toString());
                const grossAmount = inv.grossAmount !== null && inv.grossAmount !== undefined
                    ? parseFloat(inv.grossAmount.toString())
                    : netAmount;
                const discountPercent = Number(inv.discountPercent || 0);
                const discountAmount = parseFloat((inv.discountAmount || 0).toString());
                const adjustmentAmount = parseFloat((inv.adjustmentAmount || 0).toString());
                const amountDue = parseFloat(inv.amountDue.toString());
                const adjustments = [...(inv.adjustments || [])]
                    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                    .map((adj) => ({
                        id: Number(adj.id),
                        type: adj.adjustmentType,
                        calculationMode: adj.calculationMode,
                        amount: parseFloat(adj.amount.toString()),
                        reason: adj.reason,
                        createdAt: adj.createdAt
                    }));

                return {
                    id: Number(inv.id),
                    invoiceNumber: `INV-${inv.id}`,
                    player: {
                        id: inv.account?.player?.id,
                        firstName: inv.account?.player?.firstName,
                        lastName: inv.account?.player?.lastName
                    },
                    category: inv.category,
                    description: inv.description || null,
                    termDisplayName: inv.term?.session ? `${inv.term.session.name} - ${inv.term.name}` : inv.term?.name || 'N/A',
                    issueDate: inv.createdAt ? new Date(inv.createdAt).toISOString().split('T')[0] : '—',
                    grossAmount,
                    discountPercent,
                    discountAmount,
                    adjustmentAmount,
                    adjustments,
                    amount: netAmount,
                    amountDue,
                    status: inv.status
                };
            });

            const rawPayments = await paymentRepository.createQueryBuilder('payment')
                .leftJoinAndSelect('payment.account', 'account')
                .leftJoinAndSelect('account.player', 'player')
                .where('account.id IN (:...ids)', { ids: childrenIds })
                .orderBy('payment.paymentDate', 'DESC')
                .getMany();

            payments = rawPayments.map((pay) => ({
                id: Number(pay.id),
                receiptNumber: pay.referenceNumber,
                player: {
                    id: pay.account?.player?.id,
                    firstName: pay.account?.player?.firstName,
                    lastName: pay.account?.player?.lastName
                },
                paymentDate: pay.paymentDate ? new Date(pay.paymentDate).toISOString().split('T')[0] : '—',
                paymentMethod: 'Direct Payment',
                amount: Number(pay.amountPaid),
                receiptUrl: `/finance/payments/${pay.id}/receipt`
            }));

            const rawChildAssessments = await AppDataSource.getRepository(PlayerAssessment)
                .createQueryBuilder('a')
                .leftJoinAndSelect('a.player', 'player')
                .leftJoinAndSelect('player.playerProfile', 'profile')
                .leftJoinAndSelect('profile.category', 'category')
                .leftJoinAndSelect('a.centre', 'centre')
                .leftJoinAndSelect('a.term', 'term')
                .leftJoinAndSelect('term.session', 'session')
                .where('player.id IN (:...ids)', { ids: childrenIds })
                .orderBy('a.assessmentDate', 'DESC')
                .addOrderBy('a.id', 'DESC')
                .getMany();

            assessments = rawChildAssessments.map((a) => this.mapAssessmentForPortal(a));
        }

        return {
            parent: {
                id: parent.id,
                firstName: parent.firstName,
                lastName: parent.lastName,
                email: parent.email,
                phone: parent.phone,
                address: parent.address,
                relationship: parent.relationship || null,
                occupation: parent.occupation || null
            },
            children: children.map(c => {
                const latest = assessments.find((a) => Number(a.playerDbId) === Number(c.id)) || null;
                return {
                    id: c.id,
                    playerId: c.playerId,
                    firstName: c.firstName,
                    lastName: c.lastName,
                    status: c.status,
                    passportUrl: c.passportUrl || null,
                    position: c.playerProfile?.position || null,
                    category: c.playerProfile?.category?.name || 'GENERAL',
                    centreId: c.centre ? Number(c.centre.id) : null,
                    centreCode: c.centre ? c.centre.code : null,
                    centreName: c.centre ? c.centre.name : null,
                    discounted: Boolean(c.account?.discounted),
                    percentDiscount: Number(c.account?.percentDiscount || 0),
                    latestAssessment: latest
                        ? {
                              overallAverage: latest.overallAverage,
                              totalScore: latest.totalScore,
                              performanceBand: latest.performanceBand,
                              assessmentDate: latest.assessmentDate,
                              termDisplayName: latest.termDisplayName
                          }
                        : null
                };
            }),
            financialSummary: {
                totalGrossBilled: Math.round(invoices.reduce((s, i) => s + (Number(i.grossAmount) || 0), 0) * 100) / 100,
                totalDiscountSavings: Math.round(invoices.reduce((s, i) => s + (Number(i.discountAmount) || 0), 0) * 100) / 100,
                totalAdjustmentSavings: Math.round(invoices.reduce((s, i) => s + (Number(i.adjustmentAmount) || 0), 0) * 100) / 100,
                totalBilled: Math.round(invoices.reduce((s, i) => s + (Number(i.amount) || 0), 0) * 100) / 100,
                totalPaid: Math.round(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0) * 100) / 100,
                totalOutstanding: Math.round(
                    invoices
                        .filter((i) => i.status !== 'SETTLED' && i.status !== 'PAID' && i.status !== 'WAIVED')
                        .reduce((s, i) => s + (Number(i.amountDue) || 0), 0) * 100
                ) / 100
            },
            invoices,
            payments,
            assessments
        };
    }

    // 3. Get Parent Child Details Data
    async getParentChildDetails(parentUserId: number, childId: number) {
        const playerRepository = AppDataSource.getRepository(Player);
        const matchRepository = AppDataSource.getRepository(Match);

        // Verify the child belongs to this parent
        const child = await playerRepository.findOne({
            where: { id: childId, parent: { id: parentUserId } },
            relations: ['playerProfile', 'playerProfile.category', 'centre', 'account']
        });

        if (!child) {
            throw new AppError('Child player profile not found or unauthorized access', 404, 'Not Found');
        }

        // Fetch upcoming training sessions for child's centre or ALL_CENTRES special sessions
        const upcomingTrainings = await this.getUpcomingTrainingsForCentre(
            child.centre ? Number(child.centre.id) : null
        );

        // Fetch matches in child's category
        const categoryId = child.playerProfile?.category?.id;
        const matchQuery: any = {
            relations: ['category'],
            where: { ended: false },
            order: { date: 'ASC', time: 'ASC' },
            take: 5
        };
        if (categoryId) {
            matchQuery.where = { ended: false, category: { id: categoryId } };
        }
        const upcomingMatches = await matchRepository.find(matchQuery);

        // Fetch count of missed training sessions
        const missedTrainingsCount = await AppDataSource.getRepository(TrainingAttendance).count({
            where: {
                player: { id: childId },
                attendeeType: 'PLAYER',
                status: 'ABSENT'
            }
        });

        // Fetch this child's assessment records (ownership already verified above)
        const rawChildAssessments = await AppDataSource.getRepository(PlayerAssessment).find({
            where: { player: { id: childId } },
            relations: ['player', 'player.playerProfile', 'player.playerProfile.category', 'centre', 'term', 'term.session'],
            order: { assessmentDate: 'DESC', id: 'DESC' }
        });
        const assessments = rawChildAssessments.map((a) => this.mapAssessmentForPortal(a));

        // Fetch this child's periodic physical development history (weight, height, speed)
        const physicalDevelopment = await physicalMetricService.getDevelopmentSummaryForPlayerId(childId);

        return {
            child: {
                id: child.id,
                playerId: child.playerId,
                firstName: child.firstName,
                lastName: child.lastName,
                email: child.email,
                phone: child.phone,
                dateOfBirth: child.dateOfBirth,
                status: child.status,
                passportUrl: child.passportUrl || null,
                centreId: child.centre ? Number(child.centre.id) : null,
                centreCode: child.centre ? child.centre.code : null,
                centreName: child.centre ? child.centre.name : null,
                discounted: Boolean(child.account?.discounted),
                percentDiscount: Number(child.account?.percentDiscount || 0),
                profile: child.playerProfile ? {
                    heightCm: child.playerProfile.heightCm,
                    weightKg: child.playerProfile.weightKg,
                    dominantFoot: child.playerProfile.dominantFoot,
                    position: child.playerProfile.position ?? null,
                    preferredJerseyNumber: child.playerProfile.preferredJerseyNumber,
                    biography: child.playerProfile.biography,
                    category: child.playerProfile.category?.name || 'GENERAL'
                } : null
            },
            missedTrainingsCount,
            upcomingTrainings,
            upcomingMatches,
            assessments,
            physicalDevelopment
        };
    }

    // 4. Parent Register Child & Automatically Generate Consent Form
    async registerChildByParent(
        parentUserId: number,
        requestBody: any,
        file?: { buffer: Buffer; originalname: string; mimetype: string }
    ) {
        const mediaConsent = parseOptionalMediaConsent(requestBody?.mediaConsent);
        const {
            initialTuitionAdjustment: _ignoredAdj,
            waiveCurrentTermTuition: _ignoredWaive,
            prorateCurrentTermTuition: _ignoredProrate,
            tuitionAdjustmentReason: _ignoredReason,
            tuitionEffectiveDate: _ignoredDate,
            tuitionRoundingIncrement: _ignoredRound,
            ...sanitizedBody
        } = requestBody || {};
        const body = { ...sanitizedBody, parentId: String(parentUserId) };

        const registration = await authService.registerPlayer(
            body,
            file ? file.buffer : undefined,
            file ? file.originalname : undefined,
            file ? file.mimetype : undefined
        );

        const consentForm = await consentFormService.generateForChild(
            registration.player.id,
            parentUserId,
            { mediaConsent }
        );

        return {
            message: registration.message,
            id: registration.player.id,
            playerId: registration.player.playerId,
            consentFormId: Number(consentForm.id),
            consentFormReference: consentForm.referenceNumber
        };
    }
}

export const portalService = new PortalService();
