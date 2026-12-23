import { AppDataSource } from '../config/database';
import { User } from '../model/User';
import { Role } from '../model/Role';
import { Coach } from '../model/Coach';
import { Player } from '../model/Player';
import { PlayerProfile, DominantFoot, normalizeOptionalPosition } from '../model/PlayerProfile';
import { Account } from '../model/Account';
import { AppError } from '../error/AppError';
import { Admin } from '../model/Admin';
import { Director } from '../model/Director';
import { Parent } from '../model/Parent';
import { storageService } from './StorageService';
import { centreService } from './CentreService';
import { financialAuditService } from './FinancialAuditService';
import { billingService, AdjustmentActor } from './BillingService';
import { parseInitialTuitionAdjustmentFromRequest } from './InvoiceAdjustmentUtils';
import { appCache, CACHE_KEYS } from '../config/cache';
import { isCrossCentreRole, getJwtSecret, AuthenticatedUser } from '../middleware/auth';
import { sessionService } from './SessionService';
import { analyticsService } from './AnalyticsService';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';

export class AuthService {
    private defaultPass = 'Access123';

    private createSessionToken(payload: Omit<AuthenticatedUser, 'sid'>) {
        const session = sessionService.createSession(Number(payload.id), payload.username);
        const token = jwt.sign(
            { ...payload, sid: session.sid },
            getJwtSecret(),
            { expiresIn: (process.env.JWT_MAX_LIFETIME || '12h') as jwt.SignOptions['expiresIn'] }
        );
        return {
            token,
            session
        };
    }

    logout(token?: string) {
        if (token) {
            try {
                const decoded = jwt.verify(token, getJwtSecret(), { ignoreExpiration: true }) as AuthenticatedUser;
                sessionService.revokeSession(decoded.sid);
            } catch {
                // Ignore malformed tokens during logout; client session will still be cleared
            }
        }
        return { message: 'Session closed successfully' };
    }

    async register(request: any) {
        const userRepository = AppDataSource.getRepository(User);
        const roleRepository = AppDataSource.getRepository(Role);

        const existingUser = await userRepository.findOne({ where: { username: request.username } });
        if (existingUser) {
            throw new Error('Username is already taken');
        }

        const assignedRoles: Role[] = [];
        for (const roleName of request.roles) {
            const formattedName = roleName.toUpperCase().startsWith('ROLE_')
                ? roleName.toUpperCase()
                : `ROLE_${roleName.toUpperCase()}`;

            const role = await roleRepository.findOne({ where: { name: formattedName } });
            if (!role) {
                throw new Error(`Role not found in system: ${roleName}`);
            }
            assignedRoles.push(role);
        }

        const hashedPassword = await bcrypt.hash(request.password, 10);
        const user = userRepository.create({
            username: request.username,
            password: hashedPassword,
            roles: assignedRoles,
            enabled: true,
            requirePasswordChange: false
        });

        await userRepository.save(user);

        const { token } = this.createSessionToken({
            id: user.id,
            username: user.username,
            roles: user.roles.map((r) => r.name)
        });

        return {
            token,
            username: user.username
        };
    }

    async login(request: any) {
        const userRepository = AppDataSource.getRepository(User);
        const user = await userRepository.findOne({
            where: { username: request.username },
            relations: ['roles', 'coach', 'coach.centre']
        });

        if (!user) {
            throw new AppError('Bad credentials', 401, 'Unauthorized');
        }

        const isMatch = await bcrypt.compare(request.password, user.password);
        if (!isMatch) {
            throw new AppError('Bad credentials', 401, 'Unauthorized');
        }

        if (!user.enabled) {
            throw new AppError('User account is disabled', 401, 'Unauthorized');
        }

        const roleNames = user.roles.map((r) => r.name);
        const crossCentre = isCrossCentreRole(roleNames);
        const centreId = !crossCentre && user.coach?.centre ? Number(user.coach.centre.id) : null;
        const centreName = !crossCentre && user.coach?.centre ? user.coach.centre.name : null;

        const { token, session } = this.createSessionToken({
            id: user.id,
            username: user.username,
            roles: roleNames,
            centreId,
            centreName
        });

        // Fire-and-forget login analytics tracking
        analyticsService.recordLogin(Number(user.id), roleNames).catch(() => {});

        return {
            token,
            username: user.username,
            requirePasswordChange: user.requirePasswordChange,
            roles: roleNames,
            centreId,
            centreName,
            sessionTimeoutMs: sessionService.getInactivityTimeoutMs(),
            sessionExpiresAt: session.expiresAt
        };
    }

    async registerCoach(request: any) {
        const userRepository = AppDataSource.getRepository(User);
        const roleRepository = AppDataSource.getRepository(Role);

        const existingUser = await userRepository.findOne({ where: { username: request.username } });
        if (existingUser) {
            throw new Error('Username is already taken');
        }

        const coachRole = await roleRepository.findOne({ where: { name: 'ROLE_COACH' } });
        if (!coachRole) {
            throw new Error('Coach role not initialized');
        }

        let employeeId = request.employeeId;
        if (!employeeId) {
            const nextvalResult = await AppDataSource.query("SELECT nextval('admin_id_seq') as nextval");
            const sequenceNum = parseInt(nextvalResult[0].nextval);
            const currentYear = new Date().getFullYear();
            const paddedSeqNum = String(sequenceNum).padStart(4, '0');
            employeeId = `COA-${currentYear}-${paddedSeqNum}`;
        }

        const assignedCentre = await centreService.resolveCentreOrDefault(request.centreId);

        const rawPassword = request.password || this.defaultPass;
        const hashedPassword = await bcrypt.hash(rawPassword, 10);
        const user = userRepository.create({
            username: request.username,
            password: hashedPassword,
            requirePasswordChange: request.password ? false : true,
            roles: [coachRole]
        });
        const savedUser = await userRepository.save(user);

        const coach = AppDataSource.getRepository(Coach).create({
            id: Number(savedUser.id),
            firstName: request.firstName,
            lastName: request.lastName,
            email: request.email,
            phone: request.phone || '',
            specialization: request.specialization || null,
            employeeId: employeeId,
            licenseLevel: request.licenseLevel || null,
            centre: assignedCentre,
            user: savedUser
        });
        await AppDataSource.getRepository(Coach).save(coach);

        const { token } = this.createSessionToken({
            id: savedUser.id,
            username: savedUser.username,
            roles: savedUser.roles.map((r) => r.name),
            centreId: Number(assignedCentre.id),
            centreName: assignedCentre.name
        });

        return { token, username: savedUser.username, employeeId, coach };
    }

    async registerPlayer(
        request: any,
        fileBuffer?: Buffer,
        fileName?: string,
        fileMime?: string,
        options?: { allowInitialTuitionAdjustment?: boolean; actor?: AdjustmentActor }
    ): Promise<{
        message: string;
        player: {
            id: number;
            playerId: string;
            parentId: number | null;
            centreId: number;
        };
        initialTuitionInvoice?: any;
    }> {
        const userRepository = AppDataSource.getRepository(User);
        const roleRepository = AppDataSource.getRepository(Role);
        const parentRepository = AppDataSource.getRepository(Parent);

        this.validateHealthEntries(request.healthy, request.healthConcernDescription);
        const normalizedPosition = normalizeOptionalPosition(request.position);

        const existingUser = await userRepository.findOne({ where: { username: request.username } });
        if (existingUser) {
            throw new Error('Username is already taken');
        }

        const playerRole = await roleRepository.findOne({ where: { name: 'ROLE_PLAYER' } });
        if (!playerRole) {
            throw new Error('Player role not initialized');
        }

        let linkedParent;
        if (request.parentId) {
            linkedParent = await parentRepository.findOne({ where: { id: parseInt(request.parentId) } });
            if (!linkedParent) {
                throw new Error('Parent profile not found');
            }
        }

        const assignedCentre = await centreService.resolveCentreOrDefault(request.centreId);

        const uniquePlayerId = randomUUID();
        let uploadedUrl = '';
        if (fileBuffer && fileName && fileMime) {
            uploadedUrl = await storageService.uploadFile(fileBuffer, fileName, fileMime, 'passports');
        }

        const hashedPassword = await bcrypt.hash(this.defaultPass, 10);
        const user = userRepository.create({
            username: request.username,
            password: hashedPassword,
            roles: [playerRole],
            requirePasswordChange: true
        });
        const savedUser = await userRepository.save(user);

        const player = AppDataSource.getRepository(Player).create({
            id: Number(savedUser.id),
            playerId: uniquePlayerId,
            firstName: request.firstName,
            middleName: request.middleName || '',
            lastName: request.lastName,
            email: request.email,
            phone: request.phone,
            dateOfBirth: request.dateOfBirth,
            address: request.address,
            stateOfOrigin: request.stateOfOrigin,
            country: request.country,
            healthy: request.healthy === 'true' || request.healthy === true,
            healthConcernDescription: request.healthConcernDescription,
            passportUrl: uploadedUrl || undefined,
            parent: linkedParent,
            centre: assignedCentre,
            user: savedUser,
            registrationDate: new Date().toISOString().split('T')[0]
        });
        const savedPlayer = await AppDataSource.getRepository(Player).save(player);

        const initialProfile = AppDataSource.getRepository(PlayerProfile).create({
            player_id: Number(savedPlayer.id),
            heightCm: parseFloat(request.heightCm || '0'),
            weightKg: parseFloat(request.weightKg || '0'),
            dominantFoot: (request.dominantFoot || 'RIGHT').toUpperCase() as DominantFoot,
            player: savedPlayer,
            active: true,
            position: normalizedPosition
        });
        await AppDataSource.getRepository(PlayerProfile).save(initialProfile);

        const shortRandom = randomUUID().substring(0, 4).toUpperCase();
        const firstInitial = player.firstName.substring(0, 1).toUpperCase();
        const cleanedLastName = player.lastName.replace(/\s+/g, '').toUpperCase();
        const currentYear = new Date().getFullYear();
        const personalizedAccountId = `PFA-${assignedCentre.code}-${cleanedLastName}-${firstInitial}-${currentYear}-${shortRandom}`;

        const initialAccount = AppDataSource.getRepository(Account).create({
            id: Number(savedPlayer.id),
            accountId: personalizedAccountId,
            status: true,
            player: savedPlayer,
            broughtForward: 0,
            discounted: request.discounted === 'true' || request.discounted === true,
            percentDiscount: (request.discounted === 'true' || request.discounted === true) ? parseFloat(request.percentDiscount || '0') : 0.0
        });
        const savedAccount = await AppDataSource.getRepository(Account).save(initialAccount);

        // Automatically bill active-phase tuition (with centre fee & child discount applied)
        const generatedTuitionInvoice = await financialAuditService.generateTuitionInvoiceForPlayer(
            savedAccount,
            assignedCentre
        );

        let initialTuitionInvoice: any = null;
        if (options?.allowInitialTuitionAdjustment && generatedTuitionInvoice) {
            const initialAdjustment = parseInitialTuitionAdjustmentFromRequest(request);
            if (initialAdjustment) {
                const adjusted = await billingService.applyInvoiceAdjustment(
                    Number(generatedTuitionInvoice.id),
                    initialAdjustment,
                    options.actor
                );
                initialTuitionInvoice = adjusted.invoice;
            }
        }

        appCache.del(CACHE_KEYS.LEDGER_SUMMARY);

        return {
            message: `User ${user.username} successfully registered`,
            player: {
                id: Number(savedPlayer.id),
                playerId: savedPlayer.playerId,
                parentId: linkedParent ? Number(linkedParent.id) : null,
                centreId: Number(assignedCentre.id)
            },
            initialTuitionInvoice
        };
    }

    private validateHealthEntries(healthy: any, healthConcernDescription: any) {
        if ((healthy === 'false' || healthy === false) && (!healthConcernDescription || healthConcernDescription.trim() === '')) {
            throw new Error("Kindly describe the player's health concerns");
        }
    }

    async registerAdmin(request: any) {
        const userRepository = AppDataSource.getRepository(User);
        const roleRepository = AppDataSource.getRepository(Role);

        const existingUser = await userRepository.findOne({ where: { username: request.username } });
        if (existingUser) {
            throw new Error('Username is already taken');
        }

        const adminRole = await roleRepository.findOne({ where: { name: 'ROLE_ADMIN' } });
        if (!adminRole) {
            throw new Error('Admin role not initialized');
        }

        const nextvalResult = await AppDataSource.query("SELECT nextval('admin_id_seq') as nextval");
        const sequenceNum = parseInt(nextvalResult[0].nextval);
        const currentYear = new Date().getFullYear();
        const paddedSeqNum = String(sequenceNum).padStart(4, '0');
        const employeeId = `ADM-${currentYear}-${paddedSeqNum}`;

        const hashedPassword = await bcrypt.hash(this.defaultPass, 10);
        const user = userRepository.create({
            username: request.username,
            password: hashedPassword,
            requirePasswordChange: true,
            roles: [adminRole]
        });
        const savedUser = await userRepository.save(user);

        const admin = AppDataSource.getRepository(Admin).create({
            id: Number(savedUser.id),
            firstName: request.firstName,
            lastName: request.lastName,
            email: request.email,
            employeeId: employeeId,
            user: savedUser
        });
        await AppDataSource.getRepository(Admin).save(admin);

        const { token } = this.createSessionToken({
            id: savedUser.id,
            username: savedUser.username,
            roles: savedUser.roles.map((r) => r.name)
        });

        return { token, username: savedUser.username };
    }

    async registerDirector(request: any) {
        const userRepository = AppDataSource.getRepository(User);
        const roleRepository = AppDataSource.getRepository(Role);

        const existingUser = await userRepository.findOne({ where: { username: request.username } });
        if (existingUser) {
            throw new Error('Username is already taken');
        }

        const directorRole = await roleRepository.findOne({ where: { name: 'ROLE_DIRECTOR' } });
        if (!directorRole) {
            throw new Error('Director role not initialized');
        }

        let employeeId = request.employeeId;
        if (!employeeId) {
            const nextvalResult = await AppDataSource.query("SELECT nextval('admin_id_seq') as nextval");
            const sequenceNum = parseInt(nextvalResult[0].nextval);
            const currentYear = new Date().getFullYear();
            const paddedSeqNum = String(sequenceNum).padStart(4, '0');
            employeeId = `DIR-${currentYear}-${paddedSeqNum}`;
        }

        const rawPassword = request.password || this.defaultPass;
        const hashedPassword = await bcrypt.hash(rawPassword, 10);
        const user = userRepository.create({
            username: request.username,
            password: hashedPassword,
            requirePasswordChange: request.password ? false : true,
            roles: [directorRole]
        });
        const savedUser = await userRepository.save(user);

        const director = AppDataSource.getRepository(Director).create({
            id: Number(savedUser.id),
            firstName: request.firstName,
            lastName: request.lastName,
            email: request.email,
            employeeId: employeeId,
            user: savedUser
        });
        await AppDataSource.getRepository(Director).save(director);

        const { token } = this.createSessionToken({
            id: savedUser.id,
            username: savedUser.username,
            roles: savedUser.roles.map((r) => r.name)
        });

        return { message: 'Director registered successfully', token, username: savedUser.username, employeeId, director };
    }

    private normalizeOptionalEmail(email?: string | null): string | null {
        if (email === undefined || email === null) return null;
        const trimmed = String(email).trim();
        return trimmed ? trimmed : null;
    }

    async registerParent(request: any) {
        const userRepository = AppDataSource.getRepository(User);
        const roleRepository = AppDataSource.getRepository(Role);
        const parentRepository = AppDataSource.getRepository(Parent);

        const existingUser = await userRepository.findOne({ where: { username: request.username } });
        if (existingUser) {
            throw new AppError('Username is already taken', 409, 'Conflict');
        }

        const normalizedEmail = this.normalizeOptionalEmail(request.email);
        if (normalizedEmail) {
            const existingEmail = await parentRepository.findOne({ where: { email: normalizedEmail } });
            if (existingEmail) {
                throw new AppError('An account with this email already exists', 409, 'Conflict');
            }
        }

        const parentRole = await roleRepository.findOne({ where: { name: 'ROLE_PARENT' } });
        if (!parentRole) {
            throw new Error('Parent role structure not initialized in database');
        }

        // If a password is explicitly provided (e.g. from the new onboarding flow), use it;
        // otherwise fall back to the legacy default with a forced change on first login.
        const rawPassword = request.password || this.defaultPass;
        const requireChange = !request.password;
        const hashedPassword = await bcrypt.hash(rawPassword, 10);
        const user = userRepository.create({
            username: request.username,
            password: hashedPassword,
            requirePasswordChange: requireChange,
            roles: [parentRole]
        });
        const savedUser = await userRepository.save(user);

        const parent = parentRepository.create({
            id: Number(savedUser.id),
            title: request.title,
            firstName: request.firstName,
            lastName: request.lastName,
            phone: request.phone,
            email: normalizedEmail,
            address: request.address,
            relationship: request.relationship || null,
            occupation: request.occupation || null,
            user: savedUser
        });
        await parentRepository.save(parent);

        return { message: `Create user ${user.username} successfully` };
    }

    async updateParent(id: number, request: any) {
        const parentRepository = AppDataSource.getRepository(Parent);
        const userRepository = AppDataSource.getRepository(User);

        const parent = await parentRepository.findOne({ where: { id }, relations: ['user'] });
        if (!parent) {
            throw new AppError(`Parent profile not found for ID: ${id}`, 404, 'Not Found');
        }

        const user = parent.user;

        if (user.username !== request.username) {
            const existingUsername = await userRepository.findOne({ where: { username: request.username } });
            if (existingUsername) {
                throw new AppError('Username is already taken', 409, 'Conflict');
            }
            user.username = request.username;
        }

        const normalizedEmail = this.normalizeOptionalEmail(request.email);
        const currentEmail = this.normalizeOptionalEmail(parent.email);
        if (normalizedEmail && (currentEmail || '').toLowerCase() !== normalizedEmail.toLowerCase()) {
            const existingEmail = await parentRepository.findOne({
                where: { email: normalizedEmail }
            });
            if (existingEmail && Number(existingEmail.id) !== Number(id)) {
                throw new AppError('Email is already taken by another profile', 409, 'Conflict');
            }
        }

        parent.title = request.title;
        parent.firstName = request.firstName;
        parent.lastName = request.lastName;
        parent.phone = request.phone;
        parent.email = normalizedEmail;
        parent.address = request.address;
        if (request.relationship !== undefined) parent.relationship = request.relationship;
        if (request.occupation !== undefined) parent.occupation = request.occupation;

        await userRepository.save(user);
        await parentRepository.save(parent);

        return { message: `Updated parent ${user.username} successfully` };
    }

    async forceChangePassword(userId: number, request: any) {
        const userRepository = AppDataSource.getRepository(User);
        const user = await userRepository.findOne({
            where: { id: userId }
        });

        if (!user) {
            throw new AppError('User not found', 404, 'Not Found');
        }

        const isMatch = await bcrypt.compare(request.oldPassword, user.password);
        if (!isMatch) {
            throw new AppError('Incorrect temporary password', 400, 'Bad Request');
        }

        const hashedPassword = await bcrypt.hash(request.newPassword, 10);
        user.password = hashedPassword;
        user.requirePasswordChange = false;

        await userRepository.save(user);
        return { message: 'Password updated successfully' };
    }
}

export const authService = new AuthService();
