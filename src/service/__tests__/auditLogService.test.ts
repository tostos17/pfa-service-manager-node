import { AppDataSource } from '../../config/database';
import {
    auditLogService,
    escapeCsvCell,
    extractClientIp,
    normalizeAuditRoles,
    resolvePrimaryRole,
    sanitizeAuditMetadata,
    sanitizeRequestPath
} from '../AuditLogService';

describe('AuditLogService helpers & behavior', () => {
    const originalIsInitialized = AppDataSource.isInitialized;

    afterEach(() => {
        (AppDataSource as any).isInitialized = originalIsInitialized;
        jest.restoreAllMocks();
    });

    test('normalizes roles by stripping ROLE_ prefix and deduplicating', () => {
        expect(normalizeAuditRoles(['ROLE_ADMIN', 'admin', 'ROLE_DIRECTOR'])).toEqual(['ADMIN', 'DIRECTOR']);
        expect(normalizeAuditRoles([])).toEqual([]);
        expect(normalizeAuditRoles(null)).toEqual([]);
    });

    test('resolves primary role using precedence order', () => {
        expect(resolvePrimaryRole(['ROLE_COACH', 'ROLE_ADMIN'])).toBe('ADMIN');
        expect(resolvePrimaryRole(['ROLE_DIRECTOR', 'ROLE_COACH'])).toBe('DIRECTOR');
        expect(resolvePrimaryRole(['ROLE_PARENT'])).toBe('PARENT');
        expect(resolvePrimaryRole(['ROLE_PLAYER'])).toBe('PLAYER');
        expect(resolvePrimaryRole([])).toBe('ANONYMOUS');
    });

    test('redacts sensitive keys and truncates deeply nested metadata', () => {
        const sanitized = sanitizeAuditMetadata({
            username: 'alice',
            password: 'super-secret-password',
            oldPassword: 'old',
            newPassword: 'new',
            accessKey: '123456',
            nested: {
                token: 'jwt-value',
                safeField: 'visible',
                l2: { l3: { l4: { deep: 'hidden' } } }
            }
        });

        expect(sanitized).toEqual({
            username: 'alice',
            password: '[REDACTED]',
            oldPassword: '[REDACTED]',
            newPassword: '[REDACTED]',
            accessKey: '[REDACTED]',
            nested: {
                token: '[REDACTED]',
                safeField: 'visible',
                l2: { l3: { l4: '[Truncated]' } }
            }
        });
    });

    test('redacts query string tokens from request paths', () => {
        expect(sanitizeRequestPath('/api/v1/finance/payments/5/receipt?token=abc123&foo=bar')).toBe(
            '/api/v1/finance/payments/5/receipt?token=[REDACTED]&foo=bar'
        );
    });

    test('extracts first IP from x-forwarded-for header', () => {
        const fakeReq = {
            headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' },
            ip: '127.0.0.1'
        } as any;
        expect(extractClientIp(fakeReq)).toBe('203.0.113.5');
    });

    test('protects CSV export cells against formula injection and quotes commas', () => {
        expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
        expect(escapeCsvCell('hello, world')).toBe('"hello, world"');
        expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    });

    test('safely no-ops when AppDataSource is not initialized', async () => {
        (AppDataSource as any).isInitialized = false;
        const result = await auditLogService.log({
            module: 'AUTH',
            action: 'AUTH_LOGIN',
            summary: 'User logged in'
        });
        expect(result).toBeNull();
    });

    test('persists sanitized audit entry when AppDataSource is initialized', async () => {
        (AppDataSource as any).isInitialized = true;
        const createdEntries: any[] = [];
        const fakeRepo = {
            create: jest.fn((data) => data),
            save: jest.fn(async (data) => {
                createdEntries.push(data);
                return { id: 42, ...data };
            })
        };
        jest.spyOn(AppDataSource, 'getRepository').mockReturnValue(fakeRepo as any);

        const saved = await auditLogService.log({
            actor: { id: 5, username: 'coach_ada', roles: ['ROLE_COACH'], centreId: 2 },
            module: 'ASSESSMENTS',
            action: 'ASSESSMENT_CREATED',
            targetType: 'PlayerAssessment',
            targetId: 99,
            targetLabel: 'Chinedu Okafor',
            summary: 'Recorded assessment score',
            metadata: { totalScore: 30, secretToken: 'should-redact' }
        });

        expect(saved?.id).toBe(42);
        expect(createdEntries).toHaveLength(1);
        expect(createdEntries[0]).toMatchObject({
            actorUserId: 5,
            actorUsername: 'coach_ada',
            actorRole: 'COACH',
            actorRoles: ['COACH'],
            centreId: 2,
            module: 'ASSESSMENTS',
            action: 'ASSESSMENT_CREATED',
            status: 'SUCCESS',
            severity: 'INFO',
            metadata: { totalScore: 30, secretToken: '[REDACTED]' }
        });
    });

    test('applies filters and pagination in listLogs', async () => {
        const qb: any = {
            andWhere: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            addOrderBy: jest.fn().mockReturnThis(),
            skip: jest.fn().mockReturnThis(),
            take: jest.fn().mockReturnThis(),
            getManyAndCount: jest.fn().mockResolvedValue([
                [
                    {
                        id: 10,
                        actorUserId: 1,
                        actorUsername: 'admin1',
                        actorRole: 'ADMIN',
                        actorRoles: ['ADMIN'],
                        centreId: null,
                        module: 'FINANCE',
                        action: 'PAYMENT_RECORDED',
                        targetType: 'Payment',
                        targetId: '501',
                        targetLabel: 'REF-501',
                        status: 'SUCCESS',
                        severity: 'WARNING',
                        summary: 'Recorded payment',
                        metadata: { amountPaid: 35000 },
                        httpMethod: 'POST',
                        requestPath: '/api/v1/finance/payments',
                        ipAddress: '127.0.0.1',
                        userAgent: 'jest',
                        createdAt: new Date('2026-12-25T10:00:00.000Z')
                    }
                ],
                1
            ])
        };

        jest.spyOn(AppDataSource, 'getRepository').mockReturnValue({
            createQueryBuilder: jest.fn(() => qb)
        } as any);

        const result = await auditLogService.listLogs({
            role: 'ROLE_ADMIN',
            module: 'finance',
            status: 'SUCCESS',
            severity: 'WARNING',
            search: 'payment',
            page: 1,
            size: 10
        });

        expect(qb.andWhere).toHaveBeenCalledWith('log.actor_role = :role', { role: 'ADMIN' });
        expect(qb.andWhere).toHaveBeenCalledWith('log.module = :module', { module: 'FINANCE' });
        expect(qb.skip).toHaveBeenCalledWith(10);
        expect(qb.take).toHaveBeenCalledWith(10);
        expect(result.totalElements).toBe(1);
        expect(result.content[0].action).toBe('PAYMENT_RECORDED');
    });
});
