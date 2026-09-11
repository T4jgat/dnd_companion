import { CharacterModel, EncounterEntityModel, GameSessionModel, IGameRepository } from '../../domain/repositories/IRepositories.js';
import { Role } from '@dnd/contracts';

export type EffectIntent = 'HEAL' | 'DAMAGE' | 'BUFF' | 'NONE' | 'ATTACK';
export type ResolvedTarget =
  | { kind: 'NONE' }
  | { kind: 'CHARACTER'; entity: CharacterModel }
  | { kind: 'ENCOUNTER_ENTITY'; entity: EncounterEntityModel };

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

  async assertCharacterOwnership(characterId: string, playerId: string, role: Role, assignedCharacterId?: string): Promise<void> {
    if (role === 'GM') return;
    const char = await this.repo.getCharacter(characterId);
    if (!char || char.ownerPlayerId !== playerId || !assignedCharacterId || characterId !== assignedCharacterId) {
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

  async resolveTarget(session: GameSessionModel, targetId?: string): Promise<ResolvedTarget> {
    if (!targetId) return { kind: 'NONE' };
    const targetCharacter = await this.repo.getCharacter(targetId);
    if (targetCharacter) {
      if (targetCharacter.campaignId !== session.campaignId) {
        throw new ForbiddenError('Цель находится в другой кампании');
      }
      return { kind: 'CHARACTER', entity: targetCharacter };
    }

    const targetEnemy = await this.repo.getEncounterEntity(targetId);
    if (!targetEnemy || targetEnemy.sessionId !== session.id || targetEnemy.status === 'REMOVED') {
      throw new ForbiddenError('Цель не относится к текущей сессии');
    }
    return { kind: 'ENCOUNTER_ENTITY', entity: targetEnemy };
  }

  async assertActorAllowed(
    session: GameSessionModel,
    actorId: string,
    playerId: string,
    role: Role,
    assignedCharacterId?: string
  ): Promise<void> {
    const actor = await this.resolveTarget(session, actorId);
    if (actor.kind === 'NONE') throw new ForbiddenError('Исполнитель действия не найден');
    if (role === 'PLAYER') {
      if (actor.kind !== 'CHARACTER') throw new ForbiddenError('Игрок может действовать только своим персонажем');
      await this.assertCharacterOwnership(actorId, playerId, role, assignedCharacterId);
    }
  }

  async assertTargetAllowed(
    session: GameSessionModel,
    target: ResolvedTarget,
    intent: EffectIntent,
    role: Role,
    playerId?: string
  ): Promise<void> {
    if (target.kind === 'NONE') return;
    if (role === 'GM') return;

    if (target.kind === 'ENCOUNTER_ENTITY') {
      if (target.entity.hpVisibilityMode === 'HIDDEN' || target.entity.status === 'REMOVED') {
        throw new ForbiddenError('Скрытая цель недоступна игроку');
      }
      if (intent === 'HEAL' || intent === 'BUFF') {
        throw new ForbiddenError('Игрок не может применять этот эффект к существу встречи');
      }
      return;
    }

    const campaign = await this.repo.getCampaign(session.campaignId);
    const allowPvpDamage = campaign?.rules.allowPlayerVsPlayerDamage === true;
    if (intent === 'DAMAGE' && target.entity.ownerPlayerId === playerId) return;
    if ((intent === 'DAMAGE' || intent === 'ATTACK') && !allowPvpDamage) {
      throw new ForbiddenError('Игрок не может наносить урон союзникам, пока PvP отключён');
    }
  }
}
