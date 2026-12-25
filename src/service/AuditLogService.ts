import { Request } from 'express';
import { AppDataSource } from '../config/database';
import { AuditLog, AuditModule, AuditSeverity, AuditStatus } from '../model/AuditLog';
import type { AuthenticatedRequest, AuthenticatedUser } from '../middleware/auth';
import { AppError } from '../error/AppError';

const ROLE_PRIORITY = ['ADMIN', 'DIRECTOR', 'COACH', 'PARENT', 'PLAYER'];

const SENSITIVE_KEY_PATTERN =
    /(password|passcode|secret|token|authorization|accesskey|access_key|cookie|credential|cvv|cardnumber)/i;

const MAX_STRING_LEN = 500;
const MAX_METADATA_DEPTH = 4;
const MAX_METADATA_KEYS = 40;

export interface AuditActorInput {
    id?: number | null;
    username?: string | null;
    roles?: string[] | null;
    centreId?: number | null;
}

export interface RecordAuditLogInput {
    actor?: AuditActorInput | null;
    centreId?: number | null;
    module: AuditModule | string;
    action: string;
    targetType?: string | null;
    targetId?: string | number | null;
    targetLabel?: string | null;
    status?: AuditStatus;
    severity?: AuditSeverity;
    summary: string;
    metadata?: Record<string, any> | null;
    httpMethod?: string | null;
    requestPath?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
}

export interface AuditLogQueryFilters {
    search?: string;
    role?: string;
    module?: string;
    action?: string;
    status?: string;
    severity?: string;
    centreId?: number;
    actorUserId?: number;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    size?: number;
}

export interface AuditLogDto {
    id: number;
    actorUserId: number | null;
    actorUsername: string | null;
    actorRole: string;
    actorRoles: string[];
    centreId: number | null;
    module: string;
    action: string;
    targetType: string | null;
    targetId: string | null;
    targetLabel: string | null;
    status: AuditStatus;
    severity: AuditSeverity;
    summary: string;
    metadata: Record<string, any> | null;
    httpMethod: string | null;
    requestPath: string | null;
    ipAddress: string | null;
    userAgent: string | null;
    createdAt: string;
}

export const normalizeAuditRoles = (roles?: string[] | null): string[] => {
    if (!Array.isArray(roles) || roles.length === 0) return [];
    const seen = new Set<string>();
    const normalized: string[] = [];
    for (const raw of roles) {
        if (!raw) continue;
        const clean = String(raw).trim().toUpperCase().replace(/^ROLE_/, '');
        if (clean && !seen.has(clean)) {
            seen.add(clean);
            normalized.push(clean);
        }
    }
    return normalized;
};

export const resolvePrimaryRole = (roles?: string[] | null): string => {
    const normalized = normalizeAuditRoles(roles);
    if (normalized.length === 0) return 'ANONYMOUS';
    for (const candidate of ROLE_PRIORITY) {
        if (normalized.includes(candidate)) {
            return candidate;
        }
    }
    return normalized[0];
};

export const extractClientIp = (req?: Request): string | null => {
    if (!req) return null;
    const forwarded = req.headers?.['x-forwarded-for'];
    const raw = Array.isArray(forwarded)
        ? forwarded[0]
        : typeof forwarded === 'string'
          ? forwarded.split(',')[0]
          : req.ip || req.socket?.remoteAddress || '';
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;
    return trimmed.slice(0, 64);
};

export const sanitizeRequestPath = (rawPath?: string | null): string | null => {
    if (!rawPath) return null;
    const withoutToken = String(rawPath).replace(/([?&]token=)[^&]*/gi, '$1[REDACTED]');
    return withoutToken.slice(0, 300);
};

const sanitizeValue = (value: any, depth: number): any => {
    if (value === undefined) return undefined;
    if (value === null || typeof value === 'boolean' || typeof value === 'number') {
        return value;
    }
    if (value instanceof Date) {
        return value.toISOString();
    }
    if (typeof value === 'string') {
        return value.length > MAX_STRING_LEN ? `${value.slice(0, MAX_STRING_LEN)}...` : value;
    }
    if (Buffer.isBuffer(value)) {
        return `[Buffer ${value.length} bytes]`;
    }
    if (depth >= MAX_METADATA_DEPTH) {
        return '[Truncated]';
    }
    if (Array.isArray(value)) {
        return value.slice(0, 25).map((item) => sanitizeValue(item, depth + 1));
    }
    if (typeof value === 'object') {
        const result: Record<string, any> = {};
        const entries = Object.entries(value).slice(0, MAX_METADATA_KEYS);
        for (const [key, val] of entries) {
            if (SENSITIVE_KEY_PATTERN.test(key)) {
                result[key] = '[REDACTED]';
                continue;
            }
            const sanitized = sanitizeValue(val, depth + 1);
            if (sanitized !== undefined) {
                result[key] = sanitized;
            }
        }
        return result;
    }
    return String(value).slice(0, MAX_STRING_LEN);
};

export const sanitizeAuditMetadata = (metadata?: Record<string, any> | null): Record<string, any> | null => {
    if (!metadata || typeof metadata !== 'object') return null;
    const sanitized = sanitizeValue(metadata, 0);
    if (!sanitized || typeof sanitized !== 'object' || Object.keys(sanitized).length === 0) {
        return null;
    }
    return sanitized;
};

const truncateText = (value: string | number | null | undefined, maxLen: number): string | null => {
    if (value === undefined || value === null) return null;
    const str = String(value).trim();
    if (!str) return null;
    return str.length > maxLen ? str.slice(0, maxLen) : str;
};

export const escapeCsvCell = (value: unknown): string => {
    if (value === null || value === undefined) return '';
    const str = typeof value === 'object' ? JSON.stringify(value) : String(value);
    const safeFormula = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    if (/[",\n\r]/.test(safeFormula)) {
        return `"${safeFormula.replace(/"/g, '""')}"`;
    }
    return safeFormula;
};

const parseIsoDateBoundary = (raw: string | undefined, endOfDay: boolean): Date | undefined => {
    if (!raw || !raw.trim()) return undefined;
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const suffix = endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
        const parsed = new Date(`${trimmed}${suffix}`);
        return isNaN(parsed.getTime()) ? undefined : parsed;
    }
    const parsed = new Date(trimmed);
    return isNaN(parsed.getTime()) ? undefined : parsed;
};

const mapToDto = (row: AuditLog): AuditLogDto => ({
    id: Number(row.id),
    actorUserId: row.actorUserId !== null && row.actorUserId !== undefined ? Number(row.actorUserId) : null,
    actorUsername: row.actorUsername ?? null,
    actorRole: row.actorRole,
    actorRoles: Array.isArray(row.actorRoles) ? row.actorRoles : row.actorRole ? [row.actorRole] : [],
    centreId: row.centreId !== null && row.centreId !== undefined ? Number(row.centreId) : null,
    module: row.module,
    action: row.action,
    targetType: row.targetType ?? null,
    targetId: row.targetId ?? null,
    targetLabel: row.targetLabel ?? null,
    status: row.status,
    severity: row.severity,
    summary: row.summary,
    metadata: row.metadata ?? null,
    httpMethod: row.httpMethod ?? null,
    requestPath: row.requestPath ?? null,
    ipAddress: row.ipAddress ?? null,
    userAgent: row.userAgent ?? null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt)
});

export class AuditLogService {
    async ensureTableExists(): Promise<void> {
        await AppDataSource.query(`
            CREATE TABLE IF NOT EXISTS audit_logs (
                id              BIGSERIAL PRIMARY KEY,
                actor_user_id   BIGINT REFERENCES users(id) ON DELETE SET NULL,
                actor_username  VARCHAR(120),
                actor_role      VARCHAR(40) NOT NULL DEFAULT 'ANONYMOUS',
                actor_roles     JSONB,
                centre_id       BIGINT REFERENCES centres(id) ON DELETE SET NULL,
                module          VARCHAR(50) NOT NULL,
                action          VARCHAR(80) NOT NULL,
                target_type     VARCHAR(60),
                target_id       VARCHAR(120),
                target_label    VARCHAR(200),
                status          VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
                severity        VARCHAR(20) NOT NULL DEFAULT 'INFO',
                summary         TEXT NOT NULL,
                metadata        JSONB,
                http_method     VARCHAR(12),
                request_path    VARCHAR(300),
                ip_address      VARCHAR(64),
                user_agent      VARCHAR(300),
                created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);

        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
                ON audit_logs (created_at DESC);
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_role_created
                ON audit_logs (actor_role, created_at DESC);
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_audit_logs_module_action_created
                ON audit_logs (module, action, created_at DESC);
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_user_created
                ON audit_logs (actor_user_id, created_at DESC);
        `);
        await AppDataSource.query(`
            CREATE INDEX IF NOT EXISTS idx_audit_logs_status_severity_created
                ON audit_logs (status, severity, created_at DESC);
        `);
    }

    /**
     * Persists an audit log entry safely without ever throwing or disrupting primary business flows.
     */
    async log(input: RecordAuditLogInput): Promise<AuditLog | null> {
        try {
            if (!AppDataSource.isInitialized) {
                return null;
            }

            const repo = AppDataSource.getRepository(AuditLog);
            const normalizedRoles = normalizeAuditRoles(input.actor?.roles);
            const primaryRole = resolvePrimaryRole(input.actor?.roles);

            const resolvedCentreId =
                input.centreId !== undefined && input.centreId !== null && !isNaN(Number(input.centreId))
                    ? Number(input.centreId)
                    : input.actor?.centreId !== undefined &&
                        input.actor?.centreId !== null &&
                        !isNaN(Number(input.actor.centreId))
                      ? Number(input.actor.centreId)
                      : null;

            const actorUserId =
                input.actor?.id !== undefined && input.actor?.id !== null && !isNaN(Number(input.actor.id))
                    ? Number(input.actor.id)
                    : null;

            const entry = repo.create({
                actorUserId,
                actorUsername: truncateText(input.actor?.username, 120),
                actorRole: primaryRole,
                actorRoles: normalizedRoles.length > 0 ? normalizedRoles : [primaryRole],
                centreId: resolvedCentreId,
                module: String(input.module || 'SYSTEM').trim().toUpperCase().slice(0, 50),
                action: String(input.action || 'UNKNOWN_ACTION').trim().toUpperCase().slice(0, 80),
                targetType: truncateText(input.targetType, 60),
                targetId: truncateText(input.targetId, 120),
                targetLabel: truncateText(input.targetLabel, 200),
                status: input.status || 'SUCCESS',
                severity: input.severity || (input.status === 'FAILURE' ? 'WARNING' : 'INFO'),
                summary: String(input.summary || input.action).trim().slice(0, 1000),
                metadata: sanitizeAuditMetadata(input.metadata),
                httpMethod: truncateText(input.httpMethod?.toUpperCase(), 12),
                requestPath: sanitizeRequestPath(input.requestPath),
                ipAddress: truncateText(input.ipAddress, 64),
                userAgent: truncateText(input.userAgent, 300),
                createdAt: new Date()
            });

            return await repo.save(entry);
        } catch (err) {
            console.error('Warning: failed to persist audit log entry:', err);
            return null;
        }
    }

    /**
     * Convenience helper for Express controllers that extracts actor, HTTP method, path, IP, and User-Agent.
     */
    async logFromRequest(
        req: AuthenticatedRequest | Request,
        input: Omit<RecordAuditLogInput, 'httpMethod' | 'requestPath' | 'ipAddress' | 'userAgent'> & {
            actorOverride?: AuditActorInput | null;
        }
    ): Promise<AuditLog | null> {
        const authUser = (req as AuthenticatedRequest).user as AuthenticatedUser | undefined;
        const actor: AuditActorInput | null =
            input.actorOverride !== undefined
                ? input.actorOverride
                : input.actor !== undefined
                  ? input.actor
                  : authUser
                    ? {
                          id: authUser.id,
                          username: authUser.username,
                          roles: authUser.roles,
                          centreId: authUser.centreId ?? null
                      }
                    : null;

        return this.log({
            ...input,
            actor,
            httpMethod: req.method,
            requestPath: req.originalUrl || req.url,
            ipAddress: extractClientIp(req),
            userAgent: typeof req.headers?.['user-agent'] === 'string' ? req.headers['user-agent'] : null
        });
    }

    private buildFilteredQuery(filters: AuditLogQueryFilters) {
        const repo = AppDataSource.getRepository(AuditLog);
        const qb = repo.createQueryBuilder('log');

        if (filters.role && filters.role.trim()) {
            const role = filters.role.trim().toUpperCase().replace(/^ROLE_/, '');
            qb.andWhere('log.actor_role = :role', { role });
        }

        if (filters.module && filters.module.trim()) {
            qb.andWhere('log.module = :module', { module: filters.module.trim().toUpperCase() });
        }

        if (filters.action && filters.action.trim()) {
            qb.andWhere('log.action = :action', { action: filters.action.trim().toUpperCase() });
        }

        if (filters.status && filters.status.trim()) {
            qb.andWhere('log.status = :status', { status: filters.status.trim().toUpperCase() });
        }

        if (filters.severity && filters.severity.trim()) {
            qb.andWhere('log.severity = :severity', { severity: filters.severity.trim().toUpperCase() });
        }

        if (filters.centreId !== undefined && !isNaN(Number(filters.centreId))) {
            qb.andWhere('log.centre_id = :centreId', { centreId: Number(filters.centreId) });
        }

        if (filters.actorUserId !== undefined && !isNaN(Number(filters.actorUserId))) {
            qb.andWhere('log.actor_user_id = :actorUserId', { actorUserId: Number(filters.actorUserId) });
        }

        const fromDate = parseIsoDateBoundary(filters.dateFrom, false);
        if (fromDate) {
            qb.andWhere('log.created_at >= :fromDate', { fromDate });
        }

        const toDate = parseIsoDateBoundary(filters.dateTo, true);
        if (toDate) {
            qb.andWhere('log.created_at <= :toDate', { toDate });
        }

        if (filters.search && filters.search.trim()) {
            const pattern = `%${filters.search.trim()}%`;
            qb.andWhere(
                `(
                    COALESCE(log.actor_username, '') ILIKE :pattern
                    OR COALESCE(log.summary, '') ILIKE :pattern
                    OR COALESCE(log.action, '') ILIKE :pattern
                    OR COALESCE(log.module, '') ILIKE :pattern
                    OR COALESCE(log.target_label, '') ILIKE :pattern
                    OR COALESCE(log.target_id, '') ILIKE :pattern
                    OR COALESCE(log.request_path, '') ILIKE :pattern
                    OR COALESCE(log.ip_address, '') ILIKE :pattern
                )`,
                { pattern }
            );
        }

        return qb;
    }

    async listLogs(filters: AuditLogQueryFilters = {}) {
        const page = Math.max(0, Number.isFinite(Number(filters.page)) ? Math.floor(Number(filters.page)) : 0);
        const rawSize = Number.isFinite(Number(filters.size)) ? Math.floor(Number(filters.size)) : 25;
        const size = Math.min(Math.max(1, rawSize), 100);

        const qb = this.buildFilteredQuery(filters)
            .orderBy('log.created_at', 'DESC')
            .addOrderBy('log.id', 'DESC')
            .skip(page * size)
            .take(size);

        const [rows, totalElements] = await qb.getManyAndCount();
        const totalPages = Math.ceil(totalElements / size);

        return {
            content: rows.map(mapToDto),
            page,
            size,
            totalElements,
            totalPages
        };
    }

    async getLogById(id: number): Promise<AuditLogDto> {
        if (!Number.isInteger(id) || id <= 0) {
            throw new AppError('Invalid audit log ID.', 400, 'Bad Request');
        }
        const row = await AppDataSource.getRepository(AuditLog).findOne({ where: { id } });
        if (!row) {
            throw new AppError(`Audit log entry #${id} not found.`, 404, 'Not Found');
        }
        return mapToDto(row);
    }

    async getSummary(days = 30) {
        const clampedDays = Math.min(Math.max(1, Number.isFinite(days) ? Math.floor(days) : 30), 365);
        const startDate = new Date(Date.now() - clampedDays * 24 * 60 * 60 * 1000);
        const repo = AppDataSource.getRepository(AuditLog);

        const [totalsRow, roleRows, moduleRows, actionRows, severityRows] = await Promise.all([
            repo
                .createQueryBuilder('log')
                .select('COUNT(*)::int', 'totalEvents')
                .addSelect("COUNT(*) FILTER (WHERE log.status = 'SUCCESS')::int", 'successCount')
                .addSelect("COUNT(*) FILTER (WHERE log.status = 'FAILURE')::int", 'failureCount')
                .addSelect("COUNT(*) FILTER (WHERE log.severity IN ('WARNING', 'CRITICAL'))::int", 'alertCount')
                .addSelect('COUNT(DISTINCT log.actor_user_id)::int', 'uniqueActors')
                .where('log.created_at >= :startDate', { startDate })
                .getRawOne(),
            repo
                .createQueryBuilder('log')
                .select('log.actor_role', 'role')
                .addSelect('COUNT(*)::int', 'count')
                .where('log.created_at >= :startDate', { startDate })
                .groupBy('log.actor_role')
                .orderBy('count', 'DESC')
                .getRawMany(),
            repo
                .createQueryBuilder('log')
                .select('log.module', 'module')
                .addSelect('COUNT(*)::int', 'count')
                .where('log.created_at >= :startDate', { startDate })
                .groupBy('log.module')
                .orderBy('count', 'DESC')
                .getRawMany(),
            repo
                .createQueryBuilder('log')
                .select('log.action', 'action')
                .addSelect('log.module', 'module')
                .groupBy('log.action')
                .addGroupBy('log.module')
                .orderBy('log.action', 'ASC')
                .getRawMany(),
            repo
                .createQueryBuilder('log')
                .select('log.severity', 'severity')
                .addSelect('COUNT(*)::int', 'count')
                .where('log.created_at >= :startDate', { startDate })
                .groupBy('log.severity')
                .getRawMany()
        ]);

        return {
            days: clampedDays,
            totals: {
                totalEvents: Number(totalsRow?.totalEvents || 0),
                successCount: Number(totalsRow?.successCount || 0),
                failureCount: Number(totalsRow?.failureCount || 0),
                alertCount: Number(totalsRow?.alertCount || 0),
                uniqueActors: Number(totalsRow?.uniqueActors || 0)
            },
            byRole: roleRows.map((r: any) => ({ role: r.role, count: Number(r.count) })),
            byModule: moduleRows.map((m: any) => ({ module: m.module, count: Number(m.count) })),
            bySeverity: severityRows.map((s: any) => ({ severity: s.severity, count: Number(s.count) })),
            availableActions: actionRows.map((a: any) => ({ action: a.action, module: a.module }))
        };
    }

    async exportCsv(filters: AuditLogQueryFilters = {}): Promise<string> {
        const qb = this.buildFilteredQuery(filters)
            .orderBy('log.created_at', 'DESC')
            .addOrderBy('log.id', 'DESC')
            .take(5000);

        const rows = await qb.getMany();
        const headers = [
            'ID',
            'Timestamp (UTC)',
            'Actor Username',
            'Actor Role',
            'Actor User ID',
            'Module',
            'Action',
            'Status',
            'Severity',
            'Target Type',
            'Target ID',
            'Target Label',
            'Summary',
            'HTTP Method',
            'Request Path',
            'IP Address',
            'Centre ID',
            'Metadata'
        ];

        const lines = [headers.join(',')];
        for (const row of rows) {
            const dto = mapToDto(row);
            lines.push(
                [
                    dto.id,
                    dto.createdAt,
                    dto.actorUsername || 'Anonymous',
                    dto.actorRole,
                    dto.actorUserId ?? '',
                    dto.module,
                    dto.action,
                    dto.status,
                    dto.severity,
                    dto.targetType || '',
                    dto.targetId || '',
                    dto.targetLabel || '',
                    dto.summary,
                    dto.httpMethod || '',
                    dto.requestPath || '',
                    dto.ipAddress || '',
                    dto.centreId ?? '',
                    dto.metadata ? JSON.stringify(dto.metadata) : ''
                ]
                    .map(escapeCsvCell)
                    .join(',')
            );
        }

        return lines.join('\n');
    }
}

export const auditLogService = new AuditLogService();
