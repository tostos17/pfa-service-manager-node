import { Router } from 'express';
import { matchService } from '../service/MatchService';
import { categoryService } from '../service/CategoryService';
import { storageService } from '../service/StorageService';
import { auditLogService } from '../service/AuditLogService';
import multer from 'multer';
import { authenticateJwt, AuthenticatedRequest } from '../middleware/auth';
import { AppDataSource } from '../config/database';
import { Match } from '../model/Match';
import { MatchPhoto } from '../model/MatchPhoto';
import { MatchVideo } from '../model/MatchVideo';

const upload = multer({ storage: multer.memoryStorage() });
const router = Router();

// Base CRUD & Queries
router.post('/', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const { categoryId, centreId, ...matchData } = req.body;
        const parsedCentreId =
            centreId !== undefined && centreId !== null && String(centreId).trim() !== ''
                ? parseInt(String(centreId), 10)
                : centreId === null || centreId === ''
                  ? null
                  : undefined;
        const savedMatch = await matchService.createMatch(
            matchData,
            categoryId ? parseInt(categoryId) : undefined,
            parsedCentreId
        );
        void auditLogService.logFromRequest(req, {
            centreId: savedMatch.centre ? Number(savedMatch.centre.id) : null,
            module: 'MATCHES',
            action: 'MATCH_CREATED',
            targetType: 'Match',
            targetId: savedMatch.id,
            targetLabel: savedMatch.opponentName,
            summary: `Created match fixture vs ${savedMatch.opponentName} (${savedMatch.date || ''})`.trim(),
            metadata: { venue: savedMatch.venue, type: savedMatch.type, categoryId, centreId: parsedCentreId ?? null }
        });
        return res.json(mapToResponseDto(savedMatch));
    } catch (err) {
        next(err);
    }
});

router.get('/', async (req, res, next) => {
    try {
        const matches = await matchService.getAllMatches();
        return res.json(matches.map((m) => mapToResponseDto(m)));
    } catch (err) {
        next(err);
    }
});

router.get('/categories', async (req, res, next) => {
    try {
        const categories = await categoryService.getAllCategories();
        return res.json(categories);
    } catch (err) {
        next(err);
    }
});

router.get('/live', async (req, res, next) => {
    try {
        const matches = await matchService.getLiveMatches();
        return res.json(matches.map((m) => mapToResponseDto(m)));
    } catch (err) {
        next(err);
    }
});

router.get('/:id(\\d+)', async (req, res, next) => {
    try {
        const match = await matchService.getMatchById(parseInt(req.params.id));
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

router.put('/:id(\\d+)', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const { categoryId, centreId, ...matchData } = req.body;
        const id = parseInt(req.params.id);
        const parsedCentreId =
            centreId !== undefined && centreId !== null && String(centreId).trim() !== ''
                ? parseInt(String(centreId), 10)
                : centreId === null || centreId === ''
                  ? null
                  : undefined;
        const match = await matchService.createMatch(
            { id, ...matchData },
            categoryId ? parseInt(categoryId) : undefined,
            parsedCentreId
        );
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_UPDATED',
            targetType: 'Match',
            targetId: id,
            targetLabel: match.opponentName,
            summary: `Updated match #${id} vs ${match.opponentName}`
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

// Match Lifecycle Actions
router.post('/:id/start', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const match = await matchService.startMatch(id);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_STARTED',
            targetType: 'Match',
            targetId: id,
            targetLabel: match.opponentName,
            summary: `Started match #${id} vs ${match.opponentName}`
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

router.post('/:id/finalize', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        const { homeTeamScore, awayTeamScore, halfDuration, homeTeamPenaltyScore, awayTeamPenaltyScore } = req.body || {};
        const match = await matchService.finalizeOfflineMatch(id, {
            homeTeamScore,
            awayTeamScore,
            halfDuration,
            homeTeamPenaltyScore,
            awayTeamPenaltyScore
        });
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_FINALIZED',
            targetType: 'Match',
            targetId: id,
            targetLabel: match.opponentName,
            summary: `Finalized offline match #${id} vs ${match.opponentName} (${match.homeTeamScore}-${match.awayTeamScore})`,
            metadata: { homeTeamScore: match.homeTeamScore, awayTeamScore: match.awayTeamScore, homeTeamPenaltyScore, awayTeamPenaltyScore }
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

router.post('/:id/end', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const match = await matchService.endMatch(id);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_ENDED',
            targetType: 'Match',
            targetId: id,
            targetLabel: match.opponentName,
            summary: `Ended match #${id} vs ${match.opponentName} (${match.homeTeamScore}-${match.awayTeamScore})`,
            metadata: { homeTeamScore: match.homeTeamScore, awayTeamScore: match.awayTeamScore }
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

router.post('/:id/cancel', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const match = await matchService.cancelMatch(id);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_CANCELLED',
            targetType: 'Match',
            targetId: id,
            targetLabel: match.opponentName,
            severity: 'WARNING',
            summary: `Cancelled match #${id} vs ${match.opponentName}`
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

// Lineup and Match Events Management
router.put('/:id/lineup', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const id = parseInt(req.params.id);
        const playerIds = (req.body || []).map((pid: any) => parseInt(pid));
        const match = await matchService.updateStartingLineup(id, playerIds);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_LINEUP_UPDATED',
            targetType: 'Match',
            targetId: id,
            targetLabel: match.opponentName,
            summary: `Updated starting lineup for match #${id} (${playerIds.length} players)`,
            metadata: { playerIds }
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

router.post('/:id/goals', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id, 10);
        const scorerPlayerId = parseInt((req.query.scorerPlayerId || req.body.scorerPlayerId) as string, 10);
        const rawAssistId = req.query.assistPlayerId ?? req.body.assistPlayerId;
        const parsedAssistId =
            rawAssistId !== undefined && rawAssistId !== null && String(rawAssistId).trim() !== ''
                ? parseInt(String(rawAssistId), 10)
                : NaN;
        const assistPlayerId = !isNaN(parsedAssistId) && parsedAssistId > 0 ? parsedAssistId : undefined;
        const rawUpdateScore = req.query.updateScore ?? req.body.updateScore;
        const updateScore = rawUpdateScore === undefined ? true : rawUpdateScore === true || String(rawUpdateScore).toLowerCase() === 'true';
        await matchService.recordGoal(matchId, req.body, scorerPlayerId, assistPlayerId, updateScore);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_GOAL_RECORDED',
            targetType: 'Match',
            targetId: matchId,
            summary: `Recorded goal in match #${matchId}`,
            metadata: { scorerPlayerId, assistPlayerId, matchTime: req.body?.matchTime, updateScore }
        });
        return res.sendStatus(200);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/substitutions', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id);
        const playerInId = parseInt(req.query.playerInId as string);
        const playerOutId = parseInt(req.query.playerOutId as string);
        await matchService.recordSubstitution(matchId, req.body, playerInId, playerOutId);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_SUBSTITUTION_RECORDED',
            targetType: 'Match',
            targetId: matchId,
            summary: `Recorded substitution in match #${matchId} (in #${playerInId}, out #${playerOutId})`,
            metadata: { playerInId, playerOutId }
        });
        return res.sendStatus(200);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/generic-events', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id);
        await matchService.recordGenericEvent(matchId, req.body);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_GENERIC_EVENT_RECORDED',
            targetType: 'Match',
            targetId: matchId,
            summary: `Recorded match event in match #${matchId}`,
            metadata: req.body
        });
        return res.sendStatus(200);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/penalty-shootout', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id, 10);
        const homePenalties = parseInt((req.query.homePenalties ?? req.body?.homePenalties) as string, 10);
        const awayPenalties = parseInt((req.query.awayPenalties ?? req.body?.awayPenalties) as string, 10);
        const match = await matchService.recordPenaltyScore(matchId, homePenalties, awayPenalties);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_PENALTY_SHOOTOUT_RECORDED',
            targetType: 'Match',
            targetId: matchId,
            targetLabel: match.opponentName,
            summary: `Recorded penalty shootout for match #${matchId} (${homePenalties}-${awayPenalties})`,
            metadata: { homePenalties, awayPenalties }
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

// Media Management
router.post('/:matchId/media', authenticateJwt, upload.single('file'), async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.matchId);
        const mediaType = req.body.type || req.query.type;
        const file = req.file;

        if (!file) {
            throw new Error('No file uploaded.');
        }

        const match = await matchService.getMatchById(matchId);
        const s3Url = await storageService.uploadFile(file.buffer, file.originalname, file.mimetype, `matches/${matchId}`);

        const photoRepo = AppDataSource.getRepository(MatchPhoto);
        const videoRepo = AppDataSource.getRepository(MatchVideo);

        if ('video' === String(mediaType).toLowerCase()) {
            const video = videoRepo.create({ matchId, videoUrl: s3Url, match });
            await videoRepo.save(video);
        } else {
            const photo = photoRepo.create({ matchId, photoUrl: s3Url, match });
            await photoRepo.save(photo);
        }

        const updatedMatch = await matchService.getMatchById(matchId);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_MEDIA_UPLOADED',
            targetType: 'Match',
            targetId: matchId,
            targetLabel: match.opponentName,
            summary: `Uploaded ${String(mediaType || 'photo').toLowerCase()} media to match #${matchId}`,
            metadata: { mediaType: String(mediaType || 'photo').toLowerCase(), fileName: file.originalname }
        });
        return res.json(mapToResponseDto(updatedMatch));
    } catch (err) {
        next(err);
    }
});

router.get('/:id/timeline', async (req, res, next) => {
    try {
        const result = await matchService.getMatchTimeline(parseInt(req.params.id));
        return res.json(result);
    } catch (err) {
        next(err);
    }
});

router.delete('/:id/timeline/:source/:eventId', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id, 10);
        const eventId = parseInt(req.params.eventId, 10);
        const rawUpdateScore = req.query.updateScore ?? req.body?.updateScore;
        const updateScore = rawUpdateScore === true || String(rawUpdateScore).toLowerCase() === 'true';
        const match = await matchService.deleteMatchTimelineItem(
            matchId,
            req.params.source,
            eventId,
            updateScore
        );
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_TIMELINE_EVENT_DELETED',
            targetType: 'Match',
            targetId: matchId,
            severity: 'WARNING',
            summary: `Deleted ${req.params.source} event #${eventId} from match #${matchId}`,
            metadata: { source: req.params.source, eventId, updateScore }
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

router.get('/:id/lineup/details', async (req, res, next) => {
    try {
        const result = await matchService.getMatchLineupDetails(parseInt(req.params.id));
        return res.json(result);
    } catch (err) {
        next(err);
    }
});

router.get('/:id/lineup/active', async (req, res, next) => {
    try {
        const result = await matchService.getMatchActiveLineup(parseInt(req.params.id));
        return res.json(result);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/cards', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id);
        const cardType = (req.body.cardType || req.query.cardType) as string;
        const playerId = req.query.playerId ? parseInt(req.query.playerId as string) : undefined;
        const team = (req.body.team || req.query.team) as string;
        const matchTime = (req.body.matchTime || req.query.matchTime) as string;

        await matchService.recordCard(matchId, cardType, playerId, team, matchTime);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_CARD_RECORDED',
            targetType: 'Match',
            targetId: matchId,
            summary: `Recorded ${cardType} card in match #${matchId}`,
            metadata: { cardType, playerId, team, matchTime }
        });
        return res.sendStatus(200);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/corners', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id);
        const team = (req.body.team || req.query.team) as string;
        const matchTime = (req.body.matchTime || req.query.matchTime) as string;
        const rawTakerId =
            req.query.takerPlayerId ?? req.body.takerPlayerId ?? req.query.playerId ?? req.body.playerId;
        const takerPlayerId =
            rawTakerId !== undefined && rawTakerId !== '' && !isNaN(Number(rawTakerId))
                ? parseInt(String(rawTakerId), 10)
                : undefined;

        await matchService.recordCorner(matchId, team, matchTime, takerPlayerId);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_CORNER_RECORDED',
            targetType: 'Match',
            targetId: matchId,
            summary: `Recorded corner kick for ${team} in match #${matchId}`,
            metadata: { team, matchTime, takerPlayerId }
        });
        return res.sendStatus(200);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/events', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id);
        const eventType = (req.body.eventType || req.query.eventType || req.body.actionType || req.query.actionType) as string;
        const team = (req.body.team || req.query.team || 'HOME') as string;
        const matchTime = (req.body.matchTime || req.query.matchTime || '0') as string;
        const rawPlayerId = req.query.playerId ?? req.body.playerId;
        const playerId =
            rawPlayerId !== undefined && rawPlayerId !== '' && !isNaN(Number(rawPlayerId))
                ? parseInt(String(rawPlayerId), 10)
                : undefined;

        await matchService.recordActionEvent(matchId, eventType, team, matchTime, playerId);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_ACTION_EVENT_RECORDED',
            targetType: 'Match',
            targetId: matchId,
            summary: `Recorded ${eventType} event in match #${matchId}`,
            metadata: { eventType, team, matchTime, playerId }
        });
        return res.sendStatus(200);
    } catch (err) {
        next(err);
    }
});

router.post('/:id/freekicks', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id);
        const team = (req.body.team || req.query.team) as string;
        const matchTime = (req.body.matchTime || req.query.matchTime) as string;
        const takerPlayerId = req.query.takerPlayerId ? parseInt(req.query.takerPlayerId as string) : undefined;

        await matchService.recordFreekick(matchId, team, matchTime, takerPlayerId);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_FREEKICK_RECORDED',
            targetType: 'Match',
            targetId: matchId,
            summary: `Recorded freekick for ${team} in match #${matchId}`,
            metadata: { team, matchTime, takerPlayerId }
        });
        return res.sendStatus(200);
    } catch (err) {
        next(err);
    }
});

router.put('/:id/half-duration', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id);
        const duration = parseInt((req.body.duration || req.query.duration) as string);
        const match = await matchService.updateHalfDuration(matchId, duration);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_HALF_DURATION_UPDATED',
            targetType: 'Match',
            targetId: matchId,
            summary: `Updated half duration for match #${matchId} to ${duration} mins`,
            metadata: { duration }
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

router.post('/:id/halftime', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id);
        const match = await matchService.transitionToHalftime(matchId);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_HALFTIME',
            targetType: 'Match',
            targetId: matchId,
            targetLabel: match.opponentName,
            summary: `Transitioned match #${matchId} to halftime`
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

router.post('/:id/start-second-half', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id);
        const match = await matchService.startSecondHalf(matchId);
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_SECOND_HALF_STARTED',
            targetType: 'Match',
            targetId: matchId,
            targetLabel: match.opponentName,
            summary: `Started second half of match #${matchId}`
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

router.put('/:id/score', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
        const matchId = parseInt(req.params.id);
        const { homeTeamScore, awayTeamScore, matchTime, logEvent } = req.body;
        const shouldLogEvent = logEvent === undefined ? true : logEvent === true || String(logEvent).toLowerCase() === 'true';
        const match = await matchService.updateMatchScore(
            matchId, 
            parseInt(homeTeamScore), 
            parseInt(awayTeamScore),
            matchTime,
            shouldLogEvent
        );
        void auditLogService.logFromRequest(req, {
            module: 'MATCHES',
            action: 'MATCH_SCORE_UPDATED',
            targetType: 'Match',
            targetId: matchId,
            targetLabel: match.opponentName,
            summary: `Updated score for match #${matchId} to ${homeTeamScore}-${awayTeamScore}`,
            metadata: { homeTeamScore, awayTeamScore, matchTime }
        });
        return res.json(mapToResponseDto(match));
    } catch (err) {
        next(err);
    }
});

const mapToResponseDto = (match: Match) => {
    return {
        id: Number(match.id),
        opponentName: match.opponentName,
        date: match.date,
        time: match.time,
        venue: match.venue,
        started: match.started,
        isLive: match.isLive,
        ended: match.ended,
        isHomeMatch: match.isHomeMatch,
        isAwayMatch: match.isAwayMatch,
        homeTeamScore: match.homeTeamScore,
        awayTeamScore: match.awayTeamScore,
        type: match.type,
        halfDuration: match.halfDuration,
        isExtraTime: match.isExtraTime,
        isPenaltyShootout: match.isPenaltyShootout,
        homeTeamPenaltyScore: match.homeTeamPenaltyScore,
        awayTeamPenaltyScore: match.awayTeamPenaltyScore,
        status: match.status,
        currentHalfStart: match.currentHalfStart || null,
        categoryId: match.category ? Number(match.category.id) : null,
        categoryName: match.category ? match.category.name : null,
        centreId: match.centre ? Number(match.centre.id) : null,
        centreCode: match.centre ? match.centre.code : null,
        centreName: match.centre ? match.centre.name : null,
        photoUrls: match.photos ? match.photos.map((p) => p.photoUrl) : [],
        videoUrls: match.videos ? match.videos.map((v) => v.videoUrl) : []
    };
};

export default router;
