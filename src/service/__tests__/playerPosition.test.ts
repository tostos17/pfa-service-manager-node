import { AppDataSource } from '../../config/database';
import { AppError } from '../../error/AppError';
import { User } from '../../model/User';
import { Role } from '../../model/Role';
import { Player } from '../../model/Player';
import { PlayerProfile, Position, normalizeOptionalPosition } from '../../model/PlayerProfile';
import { Account } from '../../model/Account';
import { AuthService } from '../AuthService';
import { PlayerProfileService } from '../PlayerProfileService';
import { centreService } from '../CentreService';
import { financialAuditService } from '../FinancialAuditService';

describe('Optional player position support', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe('normalizeOptionalPosition', () => {
        test('returns null when position is undefined, null, or blank', () => {
            expect(normalizeOptionalPosition(undefined)).toBeNull();
            expect(normalizeOptionalPosition(null)).toBeNull();
            expect(normalizeOptionalPosition('')).toBeNull();
            expect(normalizeOptionalPosition('   ')).toBeNull();
        });

        test('normalizes valid positions regardless of casing or whitespace', () => {
            expect(normalizeOptionalPosition('goalkeeper')).toBe(Position.GOALKEEPER);
            expect(normalizeOptionalPosition(' Defender ')).toBe(Position.DEFENDER);
            expect(normalizeOptionalPosition('MIDFIELDER')).toBe(Position.MIDFIELDER);
            expect(normalizeOptionalPosition('forward')).toBe(Position.FORWARD);
        });

        test('throws 400 AppError for unsupported non-empty position values', () => {
            expect(() => normalizeOptionalPosition('STRIKER')).toThrow(AppError);
            try {
                normalizeOptionalPosition('STRIKER');
            } catch (err: any) {
                expect(err.status).toBe(400);
            }
        });
    });

    describe('AuthService.registerPlayer', () => {
        const buildRegistrationMocks = () => {
            const userRepo = {
                findOne: jest.fn().mockResolvedValue(null),
                create: jest.fn((data) => ({ ...data })),
                save: jest.fn(async (data) => ({ ...data, id: 101 }))
            };
            const roleRepo = {
                findOne: jest.fn().mockResolvedValue({ id: 2, name: 'ROLE_PLAYER' })
            };
            const playerRepo = {
                create: jest.fn((data) => ({ ...data })),
                save: jest.fn(async (data) => ({ ...data }))
            };
            const profileRepo = {
                create: jest.fn((data) => ({ ...data })),
                save: jest.fn(async (data) => ({ ...data }))
            };
            const accountRepo = {
                create: jest.fn((data) => ({ ...data })),
                save: jest.fn(async (data) => ({ ...data }))
            };

            jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
                if (entity === User) return userRepo as any;
                if (entity === Role) return roleRepo as any;
                if (entity === Player) return playerRepo as any;
                if (entity === PlayerProfile) return profileRepo as any;
                if (entity === Account) return accountRepo as any;
                return {} as any;
            });

            jest.spyOn(centreService, 'resolveCentreOrDefault').mockResolvedValue({
                id: 1,
                code: 'OWU',
                name: 'Owutu Centre',
                defaultTuitionFee: 35000
            } as any);

            jest.spyOn(financialAuditService, 'generateTuitionInvoiceForPlayer').mockResolvedValue(null);

            return { userRepo, profileRepo };
        };

        const baseRequest = {
            username: 'newplayer1',
            firstName: 'Tunde',
            lastName: 'Balogun',
            dateOfBirth: '2014-05-10',
            healthy: true
        };

        test('registers player with null position when position is omitted', async () => {
            const { profileRepo } = buildRegistrationMocks();
            const service = new AuthService();

            await service.registerPlayer(baseRequest);

            expect(profileRepo.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    position: null
                })
            );
        });

        test('registers player with null position when position is empty string', async () => {
            const { profileRepo } = buildRegistrationMocks();
            const service = new AuthService();

            await service.registerPlayer({ ...baseRequest, position: '   ' });

            expect(profileRepo.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    position: null
                })
            );
        });

        test('registers player with normalized position when a valid position is supplied', async () => {
            const { profileRepo } = buildRegistrationMocks();
            const service = new AuthService();

            await service.registerPlayer({ ...baseRequest, position: 'midfielder' });

            expect(profileRepo.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    position: Position.MIDFIELDER
                })
            );
        });

        test('rejects invalid position before creating user record', async () => {
            const { userRepo } = buildRegistrationMocks();
            const service = new AuthService();

            await expect(service.registerPlayer({ ...baseRequest, position: 'WINGER' })).rejects.toThrow(AppError);
            expect(userRepo.save).not.toHaveBeenCalled();
        });
    });

    describe('PlayerProfileService optional position updates', () => {
        test('allows clearing position to null via updatePlayerPosition', async () => {
            const existingProfile: any = { player_id: 101, position: Position.FORWARD };
            const profileRepo = {
                findOne: jest.fn().mockResolvedValue(existingProfile),
                save: jest.fn(async (data) => data)
            };

            jest.spyOn(AppDataSource, 'getRepository').mockReturnValue(profileRepo as any);
            const service = new PlayerProfileService();

            await service.updatePlayerPosition({ playerId: 'p-1', position: '' });

            expect(existingProfile.position).toBeNull();
            expect(profileRepo.save).toHaveBeenCalledWith(existingProfile);
        });

        test('preserves null position when createOrUpdateProfile omits position', async () => {
            const player: any = {
                id: 101,
                playerId: 'p-1',
                firstName: 'Tunde',
                lastName: 'Balogun',
                dateOfBirth: '2014-05-10',
                status: 'ACTIVE'
            };
            const playerRepo = {
                findOne: jest.fn().mockResolvedValue(player)
            };
            const profileRepo = {
                findOne: jest.fn().mockResolvedValue(null),
                create: jest.fn(() => ({} as any)),
                save: jest.fn(async (data) => data)
            };

            jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
                if (entity === Player) return playerRepo as any;
                if (entity === PlayerProfile) return profileRepo as any;
                return {} as any;
            });

            const service = new PlayerProfileService();
            const response = await service.createOrUpdateProfile('p-1', {
                heightCm: '150',
                weightKg: '42',
                dominantFoot: 'LEFT'
            });

            expect(response.position).toBeNull();
        });
    });
});
