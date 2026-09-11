import { Router, Request, Response } from 'express';
import { UndoService } from '../application/services/UndoService.js';
import { IGameRepository } from '../domain/repositories/IRepositories.js';
import { SocketGateway } from '../gateways/SocketGateway.js';
import { requireAuth, requireGm } from '../middleware/auth.js';
import { ProjectionService } from '../application/services/ProjectionService.js';

export function createEventLogRouter(
  undoService: UndoService,
  repo: IGameRepository,
  socketGateway: SocketGateway
): Router {
  const router = Router();

  // GM: Undo latest action (AC-08)
  router.post('/sessions/:id/undo', requireGm, async (req: Request, res: Response) => {
    try {
      const sessionId = req.params.id;
      if (req.user!.sessionId !== sessionId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нет доступа к этой сессии' });
        return;
      }
      const result = await undoService.undoLatestAction(
        sessionId,
        req.user?.playerName ?? 'GM'
      );

      if (!result.success) {
        res.status(400).json({
          code: 'UNDO_NOT_AVAILABLE',
          message: result.description,
        });
        return;
      }

      // Broadcast update across all devices (AC-08)
      await socketGateway.broadcastStateUpdate(sessionId);

      res.json({
        success: true,
        description: result.description,
        undoneEvent: result.undoneEvent,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка выполнения Undo';
      res.status(400).json({ code: 'UNDO_FAILED', message: msg });
    }
  });

  // Get session events
  router.get('/sessions/:id/events', requireAuth, async (req: Request, res: Response) => {
    try {
      if (req.user!.sessionId !== req.params.id || req.user!.approvalStatus !== 'APPROVED') {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нет доступа к журналу сессии' });
        return;
      }
      const limit = Math.min(100, Math.max(1, parseInt((req.query.limit as string) || '50', 10) || 50));
      const before = req.query.before ? Number(req.query.before) : undefined;
      if (before !== undefined && (!Number.isSafeInteger(before) || before <= 0)) {
        res.status(400).json({ code: 'INVALID_CURSOR', message: 'Некорректный cursor журнала' });
        return;
      }
      const session = await repo.getSession(req.params.id);
      if (!session) {
        res.status(404).json({ code: 'SESSION_NOT_FOUND', message: 'Сессия не найдена' });
        return;
      }
      const rows = await repo.listEvents(req.params.id, limit + 1, before);
      const hasMore = rows.length > limit;
      const page = rows.slice(0, limit);
      const events = new ProjectionService(repo).projectEvents(page, req.user!.role === 'GM');
      res.json({ success: true, events, nextCursor: hasMore ? page.at(-1)?.id : null });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка загрузки журнала';
      res.status(400).json({ code: 'LOG_FETCH_FAILED', message: msg });
    }
  });

  return router;
}
