import { Router, Request, Response } from 'express';
import { SessionService } from '../application/services/SessionService.js';
import { SocketGateway } from '../gateways/SocketGateway.js';
import { requireAuth, requireGm } from '../middleware/auth.js';
import { JoinSessionSchema, ApproveParticipantSchema, RejectParticipantSchema } from '@dnd/contracts';
import { createRateLimiter, issueSessionCookies } from '../middleware/security.js';

export function createSessionRouter(
  sessionService: SessionService,
  socketGateway: SocketGateway
): Router {
  const router = Router();

  // Player joins a session with joinCode
  router.post('/sessions/join', createRateLimiter(20, 15 * 60_000), async (req: Request, res: Response) => {
    try {
      const parsed = JoinSessionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_REQUEST',
          message: 'Некорректный код комнаты или имя игрока',
          fieldErrors: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const { joinCode, playerName } = parsed.data;
      const result = await sessionService.joinSession(joinCode, playerName);

      // Set session cookie
      const csrfToken = issueSessionCookies(res, result.token);

      // Broadcast update to GM so pending request is visible live
      await socketGateway.broadcastStateUpdate(result.session.id);

      res.json({
        success: true,
        role: 'PLAYER',
        approvalStatus: result.participant.approvalStatus,
        session: {
          id: result.session.id,
          name: result.session.name,
          status: result.session.status,
          joinCode: result.session.joinCode,
        },
        player: {
          id: result.player.id,
          displayName: result.player.displayName,
        },
        participantId: result.participant.id,
        csrfToken,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка подключения к сессии';
      res.status(400).json({
        code: 'JOIN_FAILED',
        message: msg,
      });
    }
  });

  // GM approves a pending participant and assigns character
  router.post('/sessions/:id/approve', requireGm, async (req: Request, res: Response) => {
    try {
      if (req.user!.sessionId !== req.params.id) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нет доступа к этой сессии' });
        return;
      }
      const parsed = ApproveParticipantSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_REQUEST',
          message: 'Некорректные параметры подтверждения',
          fieldErrors: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const { participantId, characterId } = parsed.data;
      const updated = await sessionService.approveParticipant(req.params.id, participantId, characterId);

      // Broadcast update
      await socketGateway.broadcastStateUpdate(req.params.id);

      res.json({
        success: true,
        participant: updated,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка подтверждения участника';
      res.status(400).json({
        code: 'APPROVE_FAILED',
        message: msg,
      });
    }
  });

  router.post('/sessions/:id/reject', requireGm, async (req: Request, res: Response) => {
    try {
      if (req.user!.sessionId !== req.params.id) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нет доступа к этой сессии' });
        return;
      }
      const parsed = RejectParticipantSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'Некорректные параметры отклонения' });
        return;
      }
      const participant = await sessionService.rejectParticipant(req.params.id, parsed.data.participantId);
      await socketGateway.broadcastStateUpdate(req.params.id);
      res.json({ success: true, participant });
    } catch (err: unknown) {
      res.status(400).json({ code: 'REJECT_FAILED', message: err instanceof Error ? err.message : 'Ошибка отклонения' });
    }
  });

  // GM updates session lifecycle status
  router.post('/sessions/:id/status', requireGm, async (req: Request, res: Response) => {
    try {
      if (req.user!.sessionId !== req.params.id) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нет доступа к этой сессии' });
        return;
      }
      const { status } = req.body;
      if (!['LOBBY', 'ACTIVE', 'PAUSED', 'ENDED'].includes(status)) {
        res.status(400).json({ code: 'INVALID_STATUS', message: 'Неверный статус сессии' });
        return;
      }

      const updated = await sessionService.setSessionStatus(
        req.params.id,
        status,
        req.user?.playerName ?? 'GM'
      );

      await socketGateway.broadcastStateUpdate(req.params.id);

      res.json({
        success: true,
        session: updated,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка изменения статуса';
      res.status(400).json({ code: 'STATUS_UPDATE_FAILED', message: msg });
    }
  });

  // Authoritative State Snapshot (AC-05: Reconnect recovers complete state)
  router.get('/sessions/:id/state', requireAuth, async (req: Request, res: Response) => {
    try {
      if (req.user!.sessionId !== req.params.id) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нет доступа к этой сессии' });
        return;
      }
      if (req.user!.approvalStatus !== 'APPROVED') {
        res.status(403).json({
          code: req.user!.approvalStatus === 'REJECTED' ? 'PARTICIPANT_REJECTED' : 'APPROVAL_PENDING',
          message: req.user!.approvalStatus === 'REJECTED' ? 'Запрос отклонён мастером' : 'Ожидается подтверждение мастера',
          approvalStatus: req.user!.approvalStatus,
        });
        return;
      }
      const snapshot = await sessionService.getSessionSnapshot(req.params.id, {
        role: req.user!.role,
        playerId: req.user!.playerId,
        playerName: req.user!.playerName,
        participantId: req.user!.participantId,
        characterId: req.user!.characterId,
      });

      res.json(snapshot);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка получения состояния сессии';
      res.status(404).json({ code: 'STATE_NOT_FOUND', message: msg });
    }
  });

  router.get('/join/status', requireAuth, (req: Request, res: Response) => {
    res.json({
      approvalStatus: req.user!.approvalStatus,
      sessionId: req.user!.sessionId,
      participantId: req.user!.participantId,
      characterId: req.user!.characterId,
    });
  });

  return router;
}
