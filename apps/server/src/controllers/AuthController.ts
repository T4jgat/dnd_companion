import { Router, Request, Response } from 'express';
import { BootstrapService } from '../application/services/BootstrapService.js';
import { IGameRepository } from '../domain/repositories/IRepositories.js';
import { ClaimBootstrapSchema, RecoverGmAccessSchema } from '@dnd/contracts';
import { createRateLimiter, issueSessionCookies } from '../middleware/security.js';

export function createAuthRouter(bootstrapService: BootstrapService, repo: IGameRepository): Router {
  const router = Router();

  // Status of GM bootstrap
  router.get('/bootstrap/status', async (req: Request, res: Response) => {
    const secret = await repo.getLatestBootstrapSecret();
    res.json({
      claimed: !!secret?.claimed,
    });
  });

  // Claim GM role
  router.post('/bootstrap/claim', createRateLimiter(8, 15 * 60_000), async (req: Request, res: Response) => {
    try {
      const parsed = ClaimBootstrapSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_REQUEST',
          message: 'Некорректные параметры запроса',
          fieldErrors: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const { bootstrapCode, gmName, campaignName } = parsed.data;
      const result = await bootstrapService.claimBootstrap(bootstrapCode, gmName, campaignName);

      // Set session cookie
      const csrfToken = issueSessionCookies(res, result.token);

      res.json({
        success: true,
        role: 'GM',
        player: {
          id: result.player.id,
          displayName: result.player.displayName,
          isGm: true,
        },
        session: {
          id: result.session.id,
          name: result.session.name,
          joinCode: result.session.joinCode,
        },
        csrfToken,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка при клейме мастера';
      res.status(400).json({
        code: 'BOOTSTRAP_FAILED',
        message: msg,
      });
    }
  });

  // A recovery code can only be minted by a host-side command. It grants a
  // fresh cookie for the existing GM and never creates or resets campaign data.
  router.post('/gm/recover', createRateLimiter(8, 15 * 60_000), async (req: Request, res: Response) => {
    try {
      const parsed = RecoverGmAccessSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'Некорректный код восстановления' });
        return;
      }
      const result = await bootstrapService.recoverGmAccess(parsed.data.recoveryCode);
      const csrfToken = issueSessionCookies(res, result.token);
      res.json({
        success: true,
        role: 'GM',
        player: { id: result.player.id, displayName: result.player.displayName, isGm: true },
        session: { id: result.session.id, name: result.session.name, joinCode: result.session.joinCode },
        csrfToken,
      });
    } catch (err: unknown) {
      res.status(400).json({
        code: 'GM_RECOVERY_FAILED',
        message: err instanceof Error ? err.message : 'Не удалось восстановить доступ мастера',
      });
    }
  });

  // Current session/user info
  router.get('/auth/me', (req: Request, res: Response) => {
    if (!req.user) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        message: 'Не авторизован',
      });
      return;
    }
    res.json(req.user);
  });

  // Logout
  router.post('/auth/logout', (req: Request, res: Response) => {
    res.clearCookie('session_token', { path: '/' });
    res.clearCookie('csrf_token', { path: '/' });
    res.json({ success: true });
  });

  return router;
}
