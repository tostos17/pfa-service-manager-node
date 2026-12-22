import { AppDataSource } from '../../config/database';
import { Player } from '../../model/Player';
import { Match } from '../../model/Match';
import { TrainingSession } from '../../model/TrainingSession';
import { TrainingAttendance } from '../../model/TrainingAttendance';
import { PlayerAssessment } from '../../model/PlayerAssessment';
import { PlayerPhysicalRecord } from '../../model/PlayerPhysicalRecord';
import { PortalService, filterUpcomingTrainingSessions } from '../PortalService';

describe('PortalService upcoming training sessions filtering', () => {
    const now = new Date('2026-12-21T19:00:00');

    test('excludes COMPLETED, CANCELLED, and already-ended sessions while keeping future SCHEDULED/IN_PROGRESS sessions', () => {
        const sessions = [
            { id: 1, theme: 'Completed Future Session', date: '2026-12-22', startTime: '09:00:00', endTime: '11:00:00', status: 'COMPLETED' },
            { id: 2, theme: 'Cancelled Future Session', date: '2026-12-22', startTime: '12:00:00', endTime: '14:00:00', status: 'CANCELLED' },
            { id: 3, theme: 'Ended Earlier Today', date: '2026-12-21', startTime: '15:00:00', endTime: '17:00:00', status: 'SCHEDULED' },
            { id: 4, theme: 'Ongoing Evening Session', date: '2026-12-21', startTime: '18:30:00', endTime: '20:30:00', status: 'IN_PROGRESS' },
            { id: 5, theme: 'Tomorrow Morning Session', date: '2026-12-22', startTime: '08:00:00', endTime: '10:00:00', status: 'SCHEDULED' },
            { id: 6, theme: 'Lowercase Completed', date: '2026-12-23', startTime: '08:00:00', endTime: '10:00:00', status: 'completed' }
        ];

        const result = filterUpcomingTrainingSessions(sessions, now, 5);
        expect(result.map((s) => s.id)).toEqual([4, 5]);
    });

    test('getParentChildDetails queries only non-completed/non-cancelled trainings and filters out ended ones', async () => {
        const service = new PortalService();
        const trainingQb: any = {
            leftJoinAndSelect: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            addOrderBy: jest.fn().mockReturnThis(),
            getMany: jest.fn().mockResolvedValue([
                {
                    id: 10,
                    theme: 'Already Completed',
                    date: '2099-12-22',
                    startTime: '09:00:00',
                    endTime: '11:00:00',
                    status: 'COMPLETED',
                    scope: 'CENTRE',
                    centre: { id: 1, name: 'Owutu Centre' }
                },
                {
                    id: 11,
                    theme: 'Upcoming Passing Drill',
                    date: '2099-12-25',
                    startTime: '09:00:00',
                    endTime: '11:00:00',
                    status: 'SCHEDULED',
                    scope: 'CENTRE',
                    centre: { id: 1, name: 'Owutu Centre' }
                }
            ])
        };

        jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
            if (entity === Player) {
                return {
                    findOne: jest.fn().mockResolvedValue({
                        id: 50,
                        playerId: 'PFA-050',
                        firstName: 'David',
                        lastName: 'Okafor',
                        email: 'david@example.com',
                        phone: '08011112222',
                        dateOfBirth: '2014-05-01',
                        status: 'ACTIVE',
                        centre: { id: 1, code: 'OWU', name: 'Owutu Centre' },
                        playerProfile: { category: { id: 2, name: 'U13' } }
                    })
                } as any;
            }
            if (entity === TrainingSession) {
                return { createQueryBuilder: jest.fn().mockReturnValue(trainingQb) } as any;
            }
            if (entity === Match) {
                return { find: jest.fn().mockResolvedValue([]) } as any;
            }
            if (entity === TrainingAttendance) {
                return { count: jest.fn().mockResolvedValue(0) } as any;
            }
            if (entity === PlayerAssessment) {
                return { find: jest.fn().mockResolvedValue([]) } as any;
            }
            if (entity === PlayerPhysicalRecord) {
                return { find: jest.fn().mockResolvedValue([]) } as any;
            }
            throw new Error(`Unexpected repository: ${entity}`);
        });

        const details = await service.getParentChildDetails(5, 50);

        expect(trainingQb.where).toHaveBeenCalledWith(
            "UPPER(COALESCE(ts.status, 'SCHEDULED')) NOT IN (:...excludedStatuses)",
            { excludedStatuses: ['COMPLETED', 'CANCELLED'] }
        );
        expect(trainingQb.andWhere).toHaveBeenCalledWith('ts.date >= :today', expect.objectContaining({ today: expect.any(String) }));
        expect(trainingQb.andWhere).toHaveBeenCalledWith("(ts.scope = 'ALL_CENTRES' OR centre.id = :centreId)", { centreId: 1 });
        expect(details.upcomingTrainings).toHaveLength(1);
        expect(details.upcomingTrainings[0].id).toBe(11);
        expect(details.physicalDevelopment.totalRecords).toBe(0);
    });
});
