import { AppDataSource } from '../config/database';
import { Session } from '../model/Session';
import { Term } from '../model/Term';
import { financialAuditService } from './FinancialAuditService';
import { appCache, CACHE_KEYS } from '../config/cache';

export const PROGRESSION_PHASES = [
    'Foundation Phase',
    'Development Phase',
    'Championship Phase'
] as const;

const PHASE_ORDER_MAP: Record<string, number> = {
    'foundation phase': 1,
    'first': 1,
    'development phase': 2,
    'second': 2,
    'championship phase': 3,
    'third': 3
};

export class AcademyCalendarService {
    async fetchSessionsFromCurrentForward() {
        const cached = appCache.get<any[]>(CACHE_KEYS.ACTIVE_SESSION_TERMS);
        if (cached) {
            return cached;
        }

        const sessionRepository = AppDataSource.getRepository(Session);
        const allSessions = await sessionRepository.find({
            order: { startDate: 'ASC' },
            relations: ['terms']
        });

        const activeIndex = allSessions.findIndex((s) => s.isActive);
        let segments: Session[];

        if (activeIndex !== -1) {
            segments = allSessions.slice(activeIndex);
        } else {
            const today = new Date().toISOString().split('T')[0];
            segments = allSessions.filter((s) => s.endDate && s.endDate >= today);
        }

        const result = segments.map((s) => this.convertToDto(s));
        appCache.set(CACHE_KEYS.ACTIVE_SESSION_TERMS, result);
        return result;
    }

    async fetchLastFiveSessions() {
        const sessionRepository = AppDataSource.getRepository(Session);
        const allSessions = await sessionRepository.find({
            order: { startDate: 'DESC' },
            relations: ['terms']
        });

        const sliceEnd = Math.min(5, allSessions.length);
        const segments = allSessions.slice(0, sliceEnd);
        return segments.map((s) => this.convertToDto(s));
    }

    async initializeNewSession(sessionName: string, startDate: string, endDate: string, activities?: string) {
        const sessionRepository = AppDataSource.getRepository(Session);
        const termRepository = AppDataSource.getRepository(Term);

        const existing = await sessionRepository.findOne({ where: { name: sessionName } });
        if (existing) {
            throw new Error(`Session ${sessionName} has already been created.`);
        }

        const session = sessionRepository.create({
            name: sessionName,
            startDate,
            endDate,
            activitiesDescription: activities,
            isActive: false
        });

        await sessionRepository.save(session);

        const phases = PROGRESSION_PHASES.map((phaseName) =>
            termRepository.create({
                name: phaseName,
                isCurrentActive: false,
                session,
                startDate,
                endDate
            })
        );

        session.terms = phases;
        await termRepository.save(phases);

        appCache.del([CACHE_KEYS.ACTIVE_SESSION_TERMS, CACHE_KEYS.LEDGER_SUMMARY]);

        return session;
    }

    async activateSessionFramework(sessionId: number) {
        const sessionRepository = AppDataSource.getRepository(Session);
        const termRepository = AppDataSource.getRepository(Term);

        const targetSession = await sessionRepository.findOne({
            where: { id: sessionId },
            relations: ['terms']
        });
        if (!targetSession) {
            throw new Error(`Session framework not found with ID: ${sessionId}`);
        }

        const activeSessions = await sessionRepository.find({ where: { isActive: true }, relations: ['terms'] });
        for (const session of activeSessions) {
            if (Number(session.id) !== sessionId) {
                session.isActive = false;
                if (session.terms) {
                    for (const t of session.terms) {
                        t.isCurrentActive = false;
                        await termRepository.save(t);
                    }
                }
                await sessionRepository.save(session);
            }
        }

        targetSession.isActive = true;
        await sessionRepository.save(targetSession);

        const openingPhase =
            targetSession.terms.find((t) => {
                const lower = t.name.toLowerCase();
                return lower === 'foundation phase' || lower === 'first';
            }) || targetSession.terms[0];

        if (openingPhase) {
            openingPhase.isCurrentActive = true;
            await termRepository.save(openingPhase);
            await financialAuditService.generateTuitionInvoicesForTerm(openingPhase);
        }

        appCache.del([CACHE_KEYS.ACTIVE_SESSION_TERMS, CACHE_KEYS.LEDGER_SUMMARY]);
    }

    async deactivateSessionFramework(sessionId: number) {
        const sessionRepository = AppDataSource.getRepository(Session);
        const termRepository = AppDataSource.getRepository(Term);

        const targetSession = await sessionRepository.findOne({
            where: { id: sessionId },
            relations: ['terms']
        });
        if (!targetSession) {
            throw new Error(`Session framework not found with ID: ${sessionId}`);
        }

        targetSession.isActive = false;
        if (targetSession.terms) {
            for (const t of targetSession.terms) {
                t.isCurrentActive = false;
                await termRepository.save(t);
            }
        }
        await sessionRepository.save(targetSession);

        appCache.del([CACHE_KEYS.ACTIVE_SESSION_TERMS, CACHE_KEYS.LEDGER_SUMMARY]);
    }

    async activateTermWindow(termId: number) {
        const termRepository = AppDataSource.getRepository(Term);

        const targetTerm = await termRepository.findOne({ where: { id: termId } });
        if (!targetTerm) {
            throw new Error(`Term index context not found with ID: ${termId}`);
        }

        const activeTerm = await termRepository.findOne({ where: { isCurrentActive: true } });
        if (activeTerm) {
            activeTerm.isCurrentActive = false;
            await termRepository.save(activeTerm);
        }

        targetTerm.isCurrentActive = true;
        const newTerm = await termRepository.save(targetTerm);

        await financialAuditService.generateTuitionInvoicesForTerm(newTerm);

        appCache.del([CACHE_KEYS.ACTIVE_SESSION_TERMS, CACHE_KEYS.LEDGER_SUMMARY]);
    }

    async deactivateTermWindow(termId: number) {
        const termRepository = AppDataSource.getRepository(Term);

        const targetTerm = await termRepository.findOne({ where: { id: termId } });
        if (!targetTerm) {
            throw new Error(`Term index context not found with ID: ${termId}`);
        }

        targetTerm.isCurrentActive = false;
        await termRepository.save(targetTerm);

        appCache.del([CACHE_KEYS.ACTIVE_SESSION_TERMS, CACHE_KEYS.LEDGER_SUMMARY]);
    }

    async updateTermTimelineBounds(termId: number, startDate: string, endDate: string) {
        const termRepository = AppDataSource.getRepository(Term);

        const targetTerm = await termRepository.findOne({ where: { id: termId } });
        if (!targetTerm) {
            throw new Error(`Term target context not found with ID: ${termId}`);
        }

        if (startDate > endDate) {
            throw new Error('Start date boundaries cannot exceed terminal end date values.');
        }

        targetTerm.startDate = startDate;
        targetTerm.endDate = endDate;
        await termRepository.save(targetTerm);

        appCache.del([CACHE_KEYS.ACTIVE_SESSION_TERMS, CACHE_KEYS.LEDGER_SUMMARY]);
    }

    private convertToDto(session: Session) {
        const sortedTerms = [...(session.terms || [])].sort((a, b) => {
            const orderA = PHASE_ORDER_MAP[a.name.trim().toLowerCase()] ?? 99;
            const orderB = PHASE_ORDER_MAP[b.name.trim().toLowerCase()] ?? 99;
            if (orderA !== orderB) return orderA - orderB;
            return Number(a.id) - Number(b.id);
        });

        const terms = sortedTerms.map((term) => ({
            id: Number(term.id),
            name: term.name,
            isCurrentActive: term.isCurrentActive,
            startDate: term.startDate,
            endDate: term.endDate
        }));

        return {
            id: Number(session.id),
            name: session.name,
            startDate: session.startDate,
            endDate: session.endDate,
            isActive: session.isActive,
            activitiesDescription: session.activitiesDescription || null,
            terms
        };
    }
}

export const academyCalendarService = new AcademyCalendarService();
