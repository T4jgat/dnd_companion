import { IGameRepository, GameSessionModel } from '../../domain/repositories/IRepositories.js';
import { Role } from '@dnd/contracts';

export class ForbiddenError extends Error {
  constructor(message: string = 'Доступ запрещен: действие разрешено только мастеру') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class SessionPausedError extends Error {
  constructor(message: string = 'Сессия приостановлена мастером') {
    super(message);
    this.name = 'SessionPausedError';
  }
}

export class PermissionService {
  constructor(private repo: IGameRepository) {}

  assertIsGm(role: Role): void {
    if (role !== 'GM') {
      throw new ForbiddenError('Действие доступно исключительно мастеру игры (GM)');
    }
  }

  assertSessionActiveForPlayer(session: GameSessionModel, role: Role): void {
    if (role === 'GM') return; // GM can act in any status
    if (session.status !== 'ACTIVE') {
      throw new SessionPausedError(`Действия игрока недоступны, пока сессия имеет статус ${session.status}`);
    }
  }

  assertSessionAccess(sessionId: string, userSessionId?: string): void {
    if (!userSessionId || userSessionId !== sessionId) {
      throw new ForbiddenError('Токен не даёт доступа к этой игровой сессии');
    }
  }

  assertApproved(approvalStatus?: string): void {
    if (approvalStatus !== 'APPROVED') {
      throw new ForbiddenError('Участие в сессии ещё не подтверждено мастером');
    }
  }

  async assertCharacterOwnership(characterId: string, playerId: string, role: Role): Promise<void> {
    if (role === 'GM') return;
    const char = await this.repo.getCharacter(characterId);
    if (!char || char.ownerPlayerId !== playerId) {
      throw new ForbiddenError('Вы можете управлять только своим назначенным персонажем');
    }
  }

  async assertItemOwnership(instanceId: string, characterId: string, role: Role): Promise<void> {
    if (role === 'GM') return;
    const inst = await this.repo.getItemInstance(instanceId);
    if (!inst || inst.ownerCharacterId !== characterId) {
      throw new ForbiddenError('Вы можете использовать только предметы из своего личного инвентаря');
    }
  }

  async assertTargetAllowed(
    session: GameSessionModel,
    targetId: string | undefined,
    actorId: string,
    actionType: string,
    playerId: string,
    role: Role
  ): Promise<void> {
    if (role === 'GM' || !targetId) return;
    if (actionType === 'MANUAL_ADJUSTMENT') {
      throw new ForbiddenError('Ручная корректировка доступна только мастеру');
    }

    const targetCharacter = await this.repo.getCharacter(targetId);
    if (targetCharacter) {
      if (targetCharacter.campaignId !== session.campaignId) {
        throw new ForbiddenError('Цель находится в другой кампании');
      }
      if (['DAMAGE', 'HEAL'].includes(actionType) && targetCharacter.ownerPlayerId !== playerId) {
        throw new ForbiddenError('Игрок не может напрямую изменять HP чужого персонажа');
      }
      return;
    }

    const targetEnemy = await this.repo.getEncounterEntity(targetId);
    if (!targetEnemy || targetEnemy.sessionId !== session.id || targetEnemy.status === 'REMOVED') {
      throw new ForbiddenError('Цель не относится к текущей сессии');
    }
    if (targetEnemy.hpVisibilityMode === 'HIDDEN') {
      throw new ForbiddenError('Скрытая цель недоступна игроку');
    }
  }
}
