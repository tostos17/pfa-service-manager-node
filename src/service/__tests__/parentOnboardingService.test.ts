import { AppDataSource } from '../../config/database';
import { AppError } from '../../error/AppError';
import { ParentOnboardingToken } from '../../model/ParentOnboardingToken';
import { User } from '../../model/User';
import { Parent } from '../../model/Parent';
import { Role } from '../../model/Role';
import { ParentOnboardingService } from '../ParentOnboardingService';

describe('ParentOnboardingService optional email support', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    const buildMocks = (existingParentByEmail: any = null) => {
        const futureDate = new Date(Date.now() + 60 * 60 * 1000);
        const tokenRecord: any = {
            id: 42,
            phone: '+2348012345678',
            used: false,
            expiresAt: futureDate
        };

        const userRepo = {
            findOne: jest.fn().mockResolvedValue(null),
            create: jest.fn((data) => ({ ...data })),
            save: jest.fn(async (data) => ({ ...data, id: 201 }))
        };
        const roleRepo = {
            findOne: jest.fn().mockResolvedValue({ id: 4, name: 'ROLE_PARENT' })
        };
        const parentRepo = {
            findOne: jest.fn().mockResolvedValue(existingParentByEmail),
            create: jest.fn((data) => ({ ...data })),
            save: jest.fn(async (data) => ({ ...data }))
        };
        const tokenRepo = {
            findOne: jest.fn().mockResolvedValue(tokenRecord),
            save: jest.fn(async (data) => ({ ...data }))
        };

        jest.spyOn(AppDataSource, 'getRepository').mockImplementation((entity: any) => {
            if (entity === User) return userRepo as any;
            if (entity === Role) return roleRepo as any;
            if (entity === Parent) return parentRepo as any;
            if (entity === ParentOnboardingToken) return tokenRepo as any;
            return {} as any;
        });

        return { userRepo, roleRepo, parentRepo, tokenRepo, tokenRecord };
    };

    const baseRequest = {
        title: 'Mrs',
        firstName: 'Ngozi',
        lastName: 'Eze',
        relationship: 'Mother',
        address: '45 Lekki Phase 1, Lagos',
        occupation: 'Doctor',
        username: 'ngozi.eze',
        password: 'Password123!'
    };

    test('completes registration with null email when email is omitted', async () => {
        const { parentRepo, tokenRecord } = buildMocks();
        const service = new ParentOnboardingService();

        const result = await service.completeRegistration(42, '+2348012345678', baseRequest);

        expect(result.parentId).toBe(201);
        expect(parentRepo.findOne).not.toHaveBeenCalled();
        expect(parentRepo.create).toHaveBeenCalledWith(
            expect.objectContaining({
                firstName: 'Ngozi',
                lastName: 'Eze',
                phone: '+2348012345678',
                email: null
            })
        );
        expect(tokenRecord.used).toBe(true);
    });

    test('completes registration with null email when email is blank whitespace', async () => {
        const { parentRepo } = buildMocks();
        const service = new ParentOnboardingService();

        await service.completeRegistration(42, '+2348012345678', { ...baseRequest, email: '   ' });

        expect(parentRepo.findOne).not.toHaveBeenCalled();
        expect(parentRepo.create).toHaveBeenCalledWith(
            expect.objectContaining({
                email: null
            })
        );
    });

    test('trims email and checks uniqueness when email is provided', async () => {
        const { parentRepo } = buildMocks(null);
        const service = new ParentOnboardingService();

        await service.completeRegistration(42, '+2348012345678', {
            ...baseRequest,
            email: '  ngozi@example.com  '
        });

        expect(parentRepo.findOne).toHaveBeenCalledWith({ where: { email: 'ngozi@example.com' } });
        expect(parentRepo.create).toHaveBeenCalledWith(
            expect.objectContaining({
                email: 'ngozi@example.com'
            })
        );
    });

    test('rejects duplicate email with 409 Conflict when provided email already exists', async () => {
        const { userRepo } = buildMocks({ id: 99, email: 'ngozi@example.com' });
        const service = new ParentOnboardingService();

        await expect(
            service.completeRegistration(42, '+2348012345678', {
                ...baseRequest,
                email: 'ngozi@example.com'
            })
        ).rejects.toMatchObject({
            status: 409,
            message: 'An account with this email already exists'
        });
        expect(userRepo.save).not.toHaveBeenCalled();
    });

    test('returns empty string for email in consent form data when parent email is null', async () => {
        const parentRepo = {
            findOne: jest.fn().mockResolvedValue({
                id: 201,
                title: 'Mrs',
                firstName: 'Ngozi',
                lastName: 'Eze',
                relationship: 'Mother',
                phone: '+2348012345678',
                email: null,
                address: '45 Lekki Phase 1, Lagos',
                occupation: 'Doctor',
                registrationDate: new Date('2026-12-23T00:00:00.000Z'),
                user: { username: 'ngozi.eze' }
            })
        };
        jest.spyOn(AppDataSource, 'getRepository').mockReturnValue(parentRepo as any);

        const service = new ParentOnboardingService();
        const consent = await service.getConsentFormData(201);

        expect(consent.formData.email).toBe('');
    });
});
