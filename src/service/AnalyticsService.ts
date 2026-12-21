import { AppDataSource } from '../config/database';
import { sessionService } from './SessionService';

export type DeviceType = 'MOBILE' | 'TABLET' | 'DESKTOP';
export type MetricType = 'PAGE_VIEW' | 'LOGIN' | 'EVENT';

export interface TrackAnalyticsInput {
    type?: 'PAGE_VIEW' | 'EVENT';
    path?: string;
    eventName?: string;
    visitorId?: string;
    referrer?: string;
    userRole?: string | null;
    userId?: number | null;
    userAgent?: string;
    currentHost?: string;
}

const BOT_REGEX =
    /(bot|crawler|spider|slurp|mediapartners|facebookexternalhit|bingpreview|duckduckbot|baiduspider|yandexbot|headless|lighthouse|gtmetrix|pingdom|uptime|curl\/|wget\/|python-requests|go-http-client|axios\/|postman)/i;

const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const NUMERIC_SEGMENT_REGEX = /\/\d+(?=\/|$)/g;
const SAFE_KEY_REGEX = /^[a-zA-Z0-9._:-]{6,64}$/;
const SAFE_EVENT_REGEX = /^[A-Z0-9_]{2,64}$/;
const RETENTION_DAYS = 90;

export const isBotUserAgent = (userAgent?: string): boolean => {
    if (!userAgent || typeof userAgent !== 'string') return false;
    return BOT_REGEX.test(userAgent);
};

export const detectDeviceType = (userAgent?: string): DeviceType => {
    if (!userAgent || typeof userAgent !== 'string') return 'DESKTOP';
    if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(userAgent)) return 'TABLET';
    if (/mobi|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(userAgent)) return 'MOBILE';
    return 'DESKTOP';
};

export const normalizePath = (rawPath?: string): string => {
    if (!rawPath || typeof rawPath !== 'string') return '/';
    let clean = rawPath.split('?')[0].split('#')[0].trim().toLowerCase();
    if (!clean.startsWith('/')) clean = `/${clean}`;
    clean = clean.replace(UUID_REGEX, ':id').replace(NUMERIC_SEGMENT_REGEX, '/:id');
    clean = clean.replace(/\/+/g, '/');
    if (clean.length > 1 && clean.endsWith('/')) {
        clean = clean.slice(0, -1);
    }
    return clean.slice(0, 150) || '/';
};

export const normalizeRole = (roles?: string[] | string | null): string | null => {
    if (!roles) return null;
    const list = Array.isArray(roles) ? roles : [roles];
    const priority = ['ADMIN', 'DIRECTOR', 'COACH', 'PARENT', 'PLAYER'];
    const normalized = list.map((r) => String(r).toUpperCase().replace(/^ROLE_/, '').trim());
    for (const p of priority) {
        if (normalized.includes(p)) return p;
    }
    const first = normalized.find(Boolean);
    return first ? first.slice(0, 32) : null;
};

export const normalizeEventKey = (rawEvent?: string): string | null => {
    if (!rawEvent || typeof rawEvent !== 'string') return null;
    const upper = rawEvent.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    return SAFE_EVENT_REGEX.test(upper) ? upper : null;
};

export const extractReferrerHost = (referrer?: string, currentHost?: string): string | null => {
    if (!referrer || typeof referrer !== 'string') return null;
    try {
        const parsed = new URL(referrer);
        const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
        if (!host) return null;
        if (currentHost) {
            const own = currentHost.toLowerCase().split(':')[0].replace(/^www\./, '');
            if (host === own || host === 'localhost' || host === '127.0.0.1') return null;
        }
        return host.slice(0, 120);
    } catch {
        return null;
    }
};

export const isValidVisitorKey = (key?: string): boolean => {
    if (!key || typeof key !== 'string') return false;
    return SAFE_KEY_REGEX.test(key.trim());
};

export const getDateKey = (date: Date = new Date()): string => {
    return date.toISOString().slice(0, 10);
};

export const buildDateSeries = (days: number, endDate: Date = new Date()): string[] => {
    const safeDays = Math.min(90, Math.max(1, Math.floor(days)));
    const series: string[] = [];
    const endUtc = Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate());
    for (let offset = safeDays - 1; offset >= 0; offset--) {
        series.push(getDateKey(new Date(endUtc - offset * 86_400_000)));
    }
    return series;
};

export class AnalyticsService {
    private lastPruneDateKey: string | null = null;

    async recordHit(input: TrackAnalyticsInput): Promise<boolean> {
        if (isBotUserAgent(input.userAgent)) {
            return false;
        }

        const today = getDateKey();
        const deviceType = detectDeviceType(input.userAgent);
        const role = normalizeRole(input.userRole);
        const isAuthenticated = Boolean(role) || (typeof input.userId === 'number' && input.userId > 0);
        const referrerHost = extractReferrerHost(input.referrer, input.currentHost);

        const visitorKey =
            typeof input.userId === 'number' && input.userId > 0
                ? `u:${input.userId}`
                : isValidVisitorKey(input.visitorId)
                  ? `a:${input.visitorId!.trim()}`
                  : null;

        if (visitorKey) {
            await AppDataSource.query(
                `INSERT INTO analytics_daily_visitors
                    (visit_date, visitor_key, is_authenticated, user_role, device_type, referrer_host)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 ON CONFLICT (visit_date, visitor_key) DO UPDATE SET
                    is_authenticated = analytics_daily_visitors.is_authenticated OR EXCLUDED.is_authenticated,
                    user_role = COALESCE(EXCLUDED.user_role, analytics_daily_visitors.user_role),
                    referrer_host = COALESCE(analytics_daily_visitors.referrer_host, EXCLUDED.referrer_host)`,
                [today, visitorKey, isAuthenticated, role, deviceType, referrerHost]
            );
        }

        if (input.type === 'EVENT') {
            const eventKey = normalizeEventKey(input.eventName);
            if (!eventKey) return false;
            await this.incrementMetric(today, 'EVENT', eventKey);
        } else {
            const pathKey = normalizePath(input.path);
            await this.incrementMetric(today, 'PAGE_VIEW', pathKey);
        }

        // Opportunistic retention cleanup at most once per calendar day
        if (this.lastPruneDateKey !== today) {
            this.lastPruneDateKey = today;
            this.pruneOldVisitors().catch(() => {});
        }

        return true;
    }

    async recordLogin(userId: number, roles?: string[], userAgent?: string): Promise<void> {
        const today = getDateKey();
        const role = normalizeRole(roles) || 'USER';
        const deviceType = detectDeviceType(userAgent);

        await AppDataSource.query(
            `INSERT INTO analytics_daily_visitors
                (visit_date, visitor_key, is_authenticated, user_role, device_type)
             VALUES ($1, $2, TRUE, $3, $4)
             ON CONFLICT (visit_date, visitor_key) DO UPDATE SET
                is_authenticated = TRUE,
                user_role = EXCLUDED.user_role`,
            [today, `u:${userId}`, role, deviceType]
        );

        await this.incrementMetric(today, 'LOGIN', role);
    }

    private async incrementMetric(statDate: string, metricType: MetricType, metricKey: string): Promise<void> {
        await AppDataSource.query(
            `INSERT INTO analytics_daily_metrics (stat_date, metric_type, metric_key, hit_count, updated_at)
             VALUES ($1, $2, $3, 1, CURRENT_TIMESTAMP)
             ON CONFLICT (stat_date, metric_type, metric_key) DO UPDATE SET
                hit_count = analytics_daily_metrics.hit_count + 1,
                updated_at = CURRENT_TIMESTAMP`,
            [statDate, metricType, metricKey]
        );
    }

    private async pruneOldVisitors(): Promise<void> {
        await AppDataSource.query(
            `DELETE FROM analytics_daily_visitors WHERE visit_date < CURRENT_DATE - ($1::int * INTERVAL '1 day')`,
            [RETENTION_DAYS]
        );
    }

    async getSummary(daysInput: number = 30) {
        const days = Math.min(90, Math.max(1, Number.isFinite(daysInput) ? Math.floor(daysInput) : 30));
        const series = buildDateSeries(days);
        const startDate = series[0];
        const endDate = series[series.length - 1];
        const todayKey = getDateKey();

        const [
            dailyVisitorRows,
            dailyMetricRows,
            deviceRows,
            roleVisitorRows,
            roleLoginRows,
            topPageRows,
            referrerRows,
            eventRows,
            totalDistinctRows
        ] = await Promise.all([
            AppDataSource.query(
                `SELECT
                    TO_CHAR(visit_date, 'YYYY-MM-DD') AS day,
                    COUNT(*)::int AS unique_visitors,
                    COUNT(*) FILTER (WHERE is_authenticated)::int AS active_users
                 FROM analytics_daily_visitors
                 WHERE visit_date BETWEEN $1 AND $2
                 GROUP BY visit_date`,
                [startDate, endDate]
            ),
            AppDataSource.query(
                `SELECT
                    TO_CHAR(stat_date, 'YYYY-MM-DD') AS day,
                    metric_type,
                    SUM(hit_count)::int AS hits
                 FROM analytics_daily_metrics
                 WHERE stat_date BETWEEN $1 AND $2
                 GROUP BY stat_date, metric_type`,
                [startDate, endDate]
            ),
            AppDataSource.query(
                `SELECT device_type AS device, COUNT(*)::int AS count
                 FROM analytics_daily_visitors
                 WHERE visit_date BETWEEN $1 AND $2
                 GROUP BY device_type
                 ORDER BY count DESC`,
                [startDate, endDate]
            ),
            AppDataSource.query(
                `SELECT user_role AS role, COUNT(DISTINCT visitor_key)::int AS active_users
                 FROM analytics_daily_visitors
                 WHERE visit_date BETWEEN $1 AND $2 AND is_authenticated = TRUE AND user_role IS NOT NULL
                 GROUP BY user_role
                 ORDER BY active_users DESC`,
                [startDate, endDate]
            ),
            AppDataSource.query(
                `SELECT metric_key AS role, SUM(hit_count)::int AS logins
                 FROM analytics_daily_metrics
                 WHERE stat_date BETWEEN $1 AND $2 AND metric_type = 'LOGIN'
                 GROUP BY metric_key
                 ORDER BY logins DESC`,
                [startDate, endDate]
            ),
            AppDataSource.query(
                `SELECT metric_key AS path, SUM(hit_count)::int AS views
                 FROM analytics_daily_metrics
                 WHERE stat_date BETWEEN $1 AND $2 AND metric_type = 'PAGE_VIEW'
                 GROUP BY metric_key
                 ORDER BY views DESC
                 LIMIT 10`,
                [startDate, endDate]
            ),
            AppDataSource.query(
                `SELECT referrer_host AS referrer, COUNT(*)::int AS visitors
                 FROM analytics_daily_visitors
                 WHERE visit_date BETWEEN $1 AND $2 AND referrer_host IS NOT NULL
                 GROUP BY referrer_host
                 ORDER BY visitors DESC
                 LIMIT 8`,
                [startDate, endDate]
            ),
            AppDataSource.query(
                `SELECT metric_key AS event, SUM(hit_count)::int AS count
                 FROM analytics_daily_metrics
                 WHERE stat_date BETWEEN $1 AND $2 AND metric_type = 'EVENT'
                 GROUP BY metric_key
                 ORDER BY count DESC`,
                [startDate, endDate]
            ),
            AppDataSource.query(
                `SELECT
                    COUNT(DISTINCT visitor_key)::int AS total_unique_visitors,
                    COUNT(DISTINCT visitor_key) FILTER (WHERE is_authenticated)::int AS total_active_users
                 FROM analytics_daily_visitors
                 WHERE visit_date BETWEEN $1 AND $2`,
                [startDate, endDate]
            )
        ]);

        const visitorByDay = new Map<string, { uniqueVisitors: number; activeUsers: number }>();
        for (const r of dailyVisitorRows) {
            visitorByDay.set(r.day, {
                uniqueVisitors: Number(r.unique_visitors || 0),
                activeUsers: Number(r.active_users || 0)
            });
        }

        const pageViewsByDay = new Map<string, number>();
        const loginsByDay = new Map<string, number>();
        let totalPageViews = 0;
        let totalLogins = 0;
        for (const r of dailyMetricRows) {
            const hits = Number(r.hits || 0);
            if (r.metric_type === 'PAGE_VIEW') {
                pageViewsByDay.set(r.day, (pageViewsByDay.get(r.day) || 0) + hits);
                totalPageViews += hits;
            } else if (r.metric_type === 'LOGIN') {
                loginsByDay.set(r.day, (loginsByDay.get(r.day) || 0) + hits);
                totalLogins += hits;
            }
        }

        const dailyTrend = series.map((day) => ({
            date: day,
            uniqueVisitors: visitorByDay.get(day)?.uniqueVisitors || 0,
            activeUsers: visitorByDay.get(day)?.activeUsers || 0,
            pageViews: pageViewsByDay.get(day) || 0,
            logins: loginsByDay.get(day) || 0
        }));

        const todayStats = dailyTrend.find((d) => d.date === todayKey) || {
            uniqueVisitors: 0,
            activeUsers: 0,
            pageViews: 0,
            logins: 0
        };

        const roleMap = new Map<string, { role: string; activeUsers: number; logins: number }>();
        for (const r of roleVisitorRows) {
            roleMap.set(r.role, { role: r.role, activeUsers: Number(r.active_users || 0), logins: 0 });
        }
        for (const r of roleLoginRows) {
            const existing = roleMap.get(r.role) || { role: r.role, activeUsers: 0, logins: 0 };
            existing.logins = Number(r.logins || 0);
            roleMap.set(r.role, existing);
        }

        const totalDeviceCount = deviceRows.reduce((sum: number, r: any) => sum + Number(r.count || 0), 0);
        const deviceBreakdown = deviceRows.map((r: any) => {
            const count = Number(r.count || 0);
            return {
                device: r.device,
                count,
                percentage: totalDeviceCount > 0 ? Math.round((count / totalDeviceCount) * 100) : 0
            };
        });

        const totalEvents = eventRows.reduce((sum: number, r: any) => sum + Number(r.count || 0), 0);

        return {
            range: { days, startDate, endDate },
            onlineNow: sessionService.getActiveSessionCount(),
            today: {
                uniqueVisitors: todayStats.uniqueVisitors,
                pageViews: todayStats.pageViews,
                activeUsers: todayStats.activeUsers,
                logins: todayStats.logins
            },
            totals: {
                uniqueVisitors: Number(totalDistinctRows[0]?.total_unique_visitors || 0),
                authenticatedActiveUsers: Number(totalDistinctRows[0]?.total_active_users || 0),
                pageViews: totalPageViews,
                logins: totalLogins,
                totalEvents
            },
            dailyTrend,
            roleBreakdown: Array.from(roleMap.values()).sort((a, b) => b.logins + b.activeUsers - (a.logins + a.activeUsers)),
            deviceBreakdown,
            topPages: topPageRows.map((r: any) => ({ path: r.path, views: Number(r.views || 0) })),
            topReferrers: referrerRows.map((r: any) => ({ referrer: r.referrer, visitors: Number(r.visitors || 0) })),
            events: eventRows.map((r: any) => ({ event: r.event, count: Number(r.count || 0) }))
        };
    }
}

export const analyticsService = new AnalyticsService();
