import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { IGameRepository } from '../domain/repositories/IRepositories.js';
import { Role } from '@dnd/contracts';

declare global {
  namespace Express {
    interface Request {
      user?: {
        role: Role;
        playerId: string;
        playerName: string;
        participantId?: string;
        characterId?: string;
        sessionId?: string;
        campaignId?: string;
        approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
      };
    }
  }
}

export function createAuthMiddleware(repo: IGameRepository) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const authHeader = req.headers.authorization;
      const cookieToken = req.cookies?.session_token;
      const customToken = req.headers['x-session-token'] as string | undefined;

      let rawToken: string | undefined;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        rawToken = authHeader.substring(7);
      } else if (cookieToken) {
        rawToken = cookieToken;
      } else if (customToken) {
        rawToken = customToken;
      }

      if (!rawToken) {
        return next();
      }

      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

      // Participant credentials are session-scoped (including the GM).
      const participant = await repo.getParticipantByTokenHash(tokenHash);
      if (participant) {
        const pPlayer = await repo.getPlayer(participant.playerId);
        req.user = {
          role: participant.role,
          playerId: participant.playerId,
          playerName: pPlayer?.displayName ?? 'Игрок',
          participantId: participant.id,
          characterId: participant.characterId ?? undefined,
          sessionId: participant.sessionId,
          campaignId: pPlayer?.campaignId,
          approvalStatus: participant.approvalStatus,
        };
        return next();
      }

      // Legacy GM credentials without a participant remain identifiable, but
      // scoped endpoints will reject them until session membership is known.
      const player = await repo.getPlayerByTokenHash(tokenHash);
      if (player && player.isGm) {
        req.user = {
          role: 'GM',
          playerId: player.id,
          playerName: player.displayName,
          campaignId: player.campaignId,
        };
        return next();
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({
      code: 'AUTH_REQUIRED',
      message: 'Требуется авторизация для выполнения действия',
    });
    return;
  }
  next();
}

export function requireGm(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({
      code: 'AUTH_REQUIRED',
      message: 'Требуется авторизация',
    });
    return;
  }
  if (req.user.role !== 'GM') {
    res.status(403).json({
      code: 'ACTION_FORBIDDEN',
      message: 'Действие разрешено исключительно мастеру игры (GM)',
    });
    return;
  }
  next();
}
