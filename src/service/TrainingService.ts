import { AppDataSource } from '../config/database';
import { TrainingSession } from '../model/TrainingSession';
import { TrainingAttendance } from '../model/TrainingAttendance';
import { Player } from '../model/Player';
import { Coach } from '../model/Coach';
import { centreService } from './CentreService';
import { AppError } from '../error/AppError';

export class TrainingService {
    isSessionEnded(
        session: { status?: string; date?: string | Date; endTime?: string },
        now: Date = new Date()
    ): boolean {
        if (!session) return false;
        const normalizedStatus = String(session.status || '').trim().toUpperCase();
        if (normalizedStatus === 'COMPLETED' || normalizedStatus === 'CANCELLED') {
            return true;
        }
        if (session.date && session.endTime) {
            try {
                const dateStr = typeof session.date === 'string'
                    ? session.date.substring(0, 10)
                    : new Date(session.date).toISOString().substring(0, 10);
                const timeStr = session.endTime.length === 5 ? `${session.endTime}:00` : session.endTime;
                const endDateTime = new Date(`${dateStr}T${timeStr}`);
                if (!isNaN(endDateTime.getTime()) && endDateTime.getTime() <= now.getTime()) {
                    return true;
                }
            } catch (e) {
                // Ignore parse errors and fallback to status
            }
        }
        return false;
    }

    private mapSessionDto(s: TrainingSession) {
        return {
            ...s,
            scope: s.scope || 'CENTRE',
            centreId: s.centre ? Number(s.centre.id) : null,
            centreCode: s.centre ? s.centre.code : null,
            centreName: s.centre ? s.centre.name : null,
            venue: s.venue || (s.centre ? s.centre.name : null),
            isEnded: this.isSessionEnded(s)
        };
    }

    async createSession(
        data: any,
        context?: { isCrossCentre: boolean; coachCentreId?: number | null }
    ) {
        const sessionRepository = AppDataSource.getRepository(TrainingSession);
        const requestedScope = String(data.scope || 'CENTRE').toUpperCase() === 'ALL_CENTRES' ? 'ALL_CENTRES' : 'CENTRE';

        if (requestedScope === 'ALL_CENTRES' && context && !context.isCrossCentre) {
            throw new AppError('Only Administrators and Directors can schedule All-Centres special training sessions.', 403, 'Forbidden');
        }

        let centre = null;
        let venue: string | null = data.venue ? String(data.venue).trim() : null;

        if (requestedScope === 'CENTRE') {
            const targetCentreId = context && !context.isCrossCentre && context.coachCentreId
                ? context.coachCentreId
                : data.centreId;
            centre = await centreService.resolveCentreOrDefault(targetCentreId);
            if (!venue) {
                venue = centre.name;
            }
        } else {
            // ALL_CENTRES special session: either hosted at one centre or at a neutral ground
            if (data.centreId !== undefined && data.centreId !== null && String(data.centreId).trim() !== '' && String(data.centreId).toUpperCase() !== 'NEUTRAL') {
                centre = await centreService.resolveCentreOrDefault(data.centreId);
                if (!venue) {
                    venue = centre.name;
                }
            } else {
                centre = null;
                if (!venue) {
                    throw new AppError('Please specify a venue for a neutral-ground special training session.', 400, 'Bad Request');
                }
            }
        }

        const session = sessionRepository.create({
            theme: data.theme,
            date: data.date,
            startTime: data.startTime,
            endTime: data.endTime,
            activities: data.activities,
            status: 'SCHEDULED',
            scope: requestedScope,
            centre,
            venue
        });
        const saved = await sessionRepository.save(session);
        return this.mapSessionDto(saved);
    }

    async getAllSessions(filter?: { centreId?: number; scope?: string; coachCentreId?: number | null }) {
        const sessionRepository = AppDataSource.getRepository(TrainingSession);
        const qb = sessionRepository
            .createQueryBuilder('ts')
            .leftJoinAndSelect('ts.centre', 'centre')
            .orderBy('ts.date', 'DESC')
            .addOrderBy('ts.startTime', 'DESC');

        if (filter?.coachCentreId) {
            qb.andWhere("(ts.scope = 'ALL_CENTRES' OR centre.id = :coachCentreId)", { coachCentreId: filter.coachCentreId });
        } else {
            if (filter?.scope && ['CENTRE', 'ALL_CENTRES'].includes(filter.scope.toUpperCase())) {
                qb.andWhere('ts.scope = :scope', { scope: filter.scope.toUpperCase() });
            }
            if (filter?.centreId !== undefined && !isNaN(filter.centreId)) {
                qb.andWhere("(centre.id = :centreId OR ts.scope = 'ALL_CENTRES')", { centreId: filter.centreId });
            }
        }

        const sessions = await qb.getMany();
        return sessions.map((s) => this.mapSessionDto(s));
    }

    async getSessionById(id: number, coachCentreId?: number | null) {
        const sessionRepository = AppDataSource.getRepository(TrainingSession);
        const playerRepository = AppDataSource.getRepository(Player);
        const coachRepository = AppDataSource.getRepository(Coach);

        const session = await sessionRepository.findOne({
            where: { id },
            relations: ['centre', 'attendanceLines', 'attendanceLines.player', 'attendanceLines.player.centre', 'attendanceLines.coach', 'attendanceLines.coach.centre']
        });

        if (!session) {
            throw new Error(`Training session not found with ID: ${id}`);
        }

        const sessionScope = session.scope || 'CENTRE';
        if (coachCentreId && sessionScope === 'CENTRE' && Number(session.centre?.id) !== Number(coachCentreId)) {
            throw new AppError('You do not have access to training sessions for another centre.', 403, 'Forbidden');
        }

        // Scope eligible players & coaches to session centre unless it is an ALL_CENTRES special session
        const eligiblePlayers = sessionScope === 'CENTRE' && session.centre
            ? await playerRepository.find({
                  where: { centre: { id: session.centre.id } },
                  relations: ['centre']
              })
            : await playerRepository.find({ relations: ['centre'] });

        const eligibleCoaches = sessionScope === 'CENTRE' && session.centre
            ? await coachRepository.find({
                  where: { centre: { id: session.centre.id } },
                  relations: ['centre']
              })
            : await coachRepository.find({ relations: ['centre'] });

        return {
            session: this.mapSessionDto(session),
            eligiblePlayers: eligiblePlayers.map(p => ({
                id: Number(p.id),
                firstName: p.firstName,
                lastName: p.lastName,
                playerId: p.playerId,
                status: p.status,
                centreId: p.centre ? Number(p.centre.id) : null,
                centreCode: p.centre ? p.centre.code : null,
                centreName: p.centre ? p.centre.name : null
            })),
            eligibleCoaches: eligibleCoaches.map(c => ({
                id: Number(c.id),
                firstName: c.firstName,
                lastName: c.lastName,
                employeeId: c.employeeId,
                centreId: c.centre ? Number(c.centre.id) : null,
                centreCode: c.centre ? c.centre.code : null,
                centreName: c.centre ? c.centre.name : null
            }))
        };
    }

    async submitAttendance(sessionId: number, records: any[], options?: { endSession?: boolean }) {
        return await AppDataSource.transaction(async (transactionManager) => {
            const sessionRepository = transactionManager.getRepository(TrainingSession);
            const attendanceRepository = transactionManager.getRepository(TrainingAttendance);
            const playerRepository = transactionManager.getRepository(Player);
            const coachRepository = transactionManager.getRepository(Coach);

            const session = await sessionRepository.findOne({ where: { id: sessionId } });
            if (!session) {
                throw new Error(`Training session not found with ID: ${sessionId}`);
            }

            let savedCount = 0;

            for (const record of records) {
                if (record.attendeeType === 'PLAYER') {
                    let attendee = await attendanceRepository.findOne({
                        where: {
                            trainingSession: { id: sessionId },
                            player: { id: Number(record.id) }
                        },
                        relations: ['player']
                    });

                    if (!attendee) {
                        const player = await playerRepository.findOne({ where: { id: Number(record.id) } });
                        if (!player) {
                            throw new Error(`Player not found with ID: ${record.id}`);
                        }
                        attendee = attendanceRepository.create({
                            trainingSession: session,
                            player,
                            attendeeType: 'PLAYER',
                            status: record.status || 'PRESENT',
                            remarks: record.remarks !== undefined ? record.remarks : null
                        });
                    } else {
                        attendee.status = record.status || attendee.status;
                        if (record.remarks !== undefined) {
                            attendee.remarks = record.remarks;
                        }
                    }

                    await attendanceRepository.save(attendee);
                    savedCount++;
                } else if (record.attendeeType === 'COACH') {
                    let attendee = await attendanceRepository.findOne({
                        where: {
                            trainingSession: { id: sessionId },
                            coach: { id: Number(record.id) }
                        },
                        relations: ['coach']
                    });

                    if (!attendee) {
                        const coach = await coachRepository.findOne({ where: { id: Number(record.id) } });
                        if (!coach) {
                            throw new Error(`Coach not found with ID: ${record.id}`);
                        }
                        attendee = attendanceRepository.create({
                            trainingSession: session,
                            coach,
                            attendeeType: 'COACH',
                            status: record.status || 'PRESENT',
                            remarks: record.remarks !== undefined ? record.remarks : null
                        });
                    } else {
                        attendee.status = record.status || attendee.status;
                        if (record.remarks !== undefined) {
                            attendee.remarks = record.remarks;
                        }
                    }

                    await attendanceRepository.save(attendee);
                    savedCount++;
                }
            }

            // Update session status appropriately
            if (options?.endSession) {
                session.status = 'COMPLETED';
                await sessionRepository.save(session);
            } else if (session.status === 'SCHEDULED' && savedCount > 0) {
                session.status = 'IN_PROGRESS';
                await sessionRepository.save(session);
            }

            return {
                message: 'Attendance records logged successfully',
                recordsCount: savedCount,
                sessionStatus: session.status,
                isEnded: this.isSessionEnded(session)
            };
        });
    }

    async endSession(sessionId: number, options?: { markUnrecordedAsAbsent?: boolean }) {
        return await AppDataSource.transaction(async (transactionManager) => {
            const sessionRepository = transactionManager.getRepository(TrainingSession);
            const attendanceRepository = transactionManager.getRepository(TrainingAttendance);
            const playerRepository = transactionManager.getRepository(Player);

            const session = await sessionRepository.findOne({
                where: { id: sessionId },
                relations: ['centre', 'attendanceLines', 'attendanceLines.player']
            });

            if (!session) {
                throw new Error(`Training session not found with ID: ${sessionId}`);
            }

            if (options?.markUnrecordedAsAbsent) {
                const sessionScope = session.scope || 'CENTRE';
                const playerWhere: any = { status: 'ACTIVE' };
                if (sessionScope === 'CENTRE' && session.centre) {
                    playerWhere.centre = { id: session.centre.id };
                }
                const eligiblePlayers = await playerRepository.find({ where: playerWhere });
                const existingPlayerIds = new Set(
                    (session.attendanceLines || [])
                        .filter(l => l.attendeeType === 'PLAYER' && l.player)
                        .map(l => Number(l.player?.id))
                );

                const absentRecords: TrainingAttendance[] = [];
                for (const player of eligiblePlayers) {
                    if (!existingPlayerIds.has(Number(player.id))) {
                        absentRecords.push(
                            attendanceRepository.create({
                                trainingSession: session,
                                player,
                                attendeeType: 'PLAYER',
                                status: 'ABSENT',
                                remarks: 'Auto-marked absent upon session conclusion'
                            })
                        );
                    }
                }

                if (absentRecords.length > 0) {
                    await attendanceRepository.save(absentRecords);
                }
            }

            session.status = 'COMPLETED';
            await sessionRepository.save(session);

            return {
                message: 'Training session concluded successfully',
                session: {
                    ...session,
                    isEnded: true
                }
            };
        });
    }
}

export const trainingService = new TrainingService();
