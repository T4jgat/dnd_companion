import crypto from 'crypto';
import { IGameRepository, GameSessionModel, ParticipantModel, PlayerModel } from '../../domain/repositories/IRepositories.js';
import { ProjectionService } from './ProjectionService.js';
import { GameStateProjection, Role } from '@dnd/contracts';

export class SessionService {
  constructor(
    private repo: IGameRepository,
    private projectionService: ProjectionService
  ) {}

  async joinSession(
    joinCode: string,
    playerName: string
  ): Promise<{
    session: GameSessionModel;
    player: PlayerModel;
    participant: ParticipantModel;
    token: string;
  }> {
    return this.repo.runInTransaction(async (transaction) => {
      return new SessionService(transaction, new ProjectionService(transaction)).joinSessionTransactional(joinCode, playerName);
    });
  }

  private async joinSessionTransactional(
    joinCode: string,
    playerName: string
  ): Promise<{ session: GameSessionModel; player: PlayerModel; participant: ParticipantModel; token: string }> {
    const session = await this.repo.getSessionByJoinCode(joinCode);
    if (!session) {
      throw new Error(`Комната с кодом "${joinCode}" не найдена`);
    }

    if (session.status === 'ENDED') {
      throw new Error('Данная игровая сессия уже завершена');
    }
    await this.repo.lockSession(session.id);

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const player = await this.repo.createPlayer({
      campaignId: session.campaignId,
      displayName: playerName.trim(),
      isGm: false,
      tokenHash,
      status: 'ACTIVE',
    });

    const participant = await this.repo.createParticipant({
      sessionId: session.id,
      playerId: player.id,
      characterId: null,
      role: 'PLAYER',
      approvalStatus: 'PENDING',
      sessionTokenHash: tokenHash,
    });

    const stateVersion = await this.repo.advanceStateVersion(session.id);
    await this.repo.createEvent({
      sessionId: session.id,
      authorName: playerName,
      type: 'PLAYER_JOIN_REQUEST',
      description: `Игрок [${playerName}] ожидает подтверждения мастера`,
      changeSet: { participantId: participant.id },
      inverseSet: {},
      reversible: false,
      stateVersion,
    });

    return { session, player, participant, token };
  }

  async approveParticipant(
    sessionId: string,
    participantId: string,
    characterId?: string | null
  ): Promise<ParticipantModel> {
    return this.repo.runInTransaction(async (transaction) => {
      return new SessionService(transaction, new ProjectionService(transaction))
        .approveParticipantTransactional(sessionId, participantId, characterId);
    });
  }

  private async approveParticipantTransactional(
    sessionId: string,
    participantId: string,
    characterId?: string | null
  ): Promise<ParticipantModel> {
    await this.repo.lockSession(sessionId);
    const participant = await this.repo.getParticipant(participantId);
    if (!participant || participant.sessionId !== sessionId) {
      throw new Error('Запрос на участие не найден');
    }

    const updated = await this.repo.updateParticipant(participantId, {
      approvalStatus: 'APPROVED',
      characterId: characterId ?? null,
    });

    if (characterId) {
      const session = await this.repo.getSession(sessionId);
      const selectedCharacter = await this.repo.getCharacter(characterId);
      if (!session || !selectedCharacter || selectedCharacter.campaignId !== session.campaignId) {
        throw new Error('Персонаж не относится к кампании этой сессии');
      }
      if (selectedCharacter.ownerPlayerId && selectedCharacter.ownerPlayerId !== participant.playerId) {
        throw new Error('Персонаж уже назначен другому игроку');
      }
      await this.repo.updateCharacter(characterId, { ownerPlayerId: participant.playerId });
    }

    const player = await this.repo.getPlayer(participant.playerId);
    const char = characterId ? await this.repo.getCharacter(characterId) : null;
    const charName = char ? ` (персонаж: ${char.name})` : '';

    const newVersion = await this.repo.advanceStateVersion(sessionId);

    await this.repo.createEvent({
      sessionId,
      authorName: 'GM',
      type: 'PLAYER_APPROVED',
      description: `GM одобрил игрока [${player?.displayName ?? 'Игрок'}]${charName}`,
      changeSet: { participantId, characterId },
      inverseSet: {},
      reversible: false,
      stateVersion: newVersion,
    });

    return updated;
  }

  async rejectParticipant(sessionId: string, participantId: string): Promise<ParticipantModel> {
    return this.repo.runInTransaction(async (transaction) => {
      await transaction.lockSession(sessionId);
      const participant = await transaction.getParticipant(participantId);
      if (!participant || participant.sessionId !== sessionId || participant.role === 'GM') {
        throw new Error('Запрос на участие не найден');
      }
      const updated = await transaction.updateParticipant(participantId, {
        approvalStatus: 'REJECTED',
        characterId: null,
      });
      const newVersion = await transaction.advanceStateVersion(sessionId);
      await transaction.createEvent({
        sessionId,
        authorName: 'GM',
        type: 'PLAYER_REJECTED',
        description: 'GM отклонил запрос игрока',
        changeSet: { participantId },
        inverseSet: {},
        reversible: false,
        stateVersion: newVersion,
      });
      return updated;
    });
  }

  async setSessionStatus(
    sessionId: string,
    status: 'LOBBY' | 'ACTIVE' | 'PAUSED' | 'ENDED',
    authorName: string
  ): Promise<GameSessionModel> {
    return this.repo.runInTransaction(async (transaction) => {
      await transaction.lockSession(sessionId);
      const session = await transaction.updateSession(sessionId, { status });
      const newVersion = await transaction.advanceStateVersion(sessionId);

    const statusLabels = {
      LOBBY: 'Лобби',
      ACTIVE: 'Активная игра',
      PAUSED: 'Пауза',
      ENDED: 'Завершена',
    };

      await transaction.createEvent({
      sessionId,
      authorName,
      type: 'SESSION_STATUS_CHANGED',
      description: `Статус сессии изменен: [${statusLabels[status]}]`,
      changeSet: { status },
      inverseSet: {},
      reversible: false,
      stateVersion: newVersion,
    });

      return { ...session, stateVersion: newVersion };
    });
  }

  async getSessionSnapshot(
    sessionId: string,
    currentUser: {
      role: Role;
      playerId: string;
      playerName: string;
      participantId?: string;
      characterId?: string;
    }
  ): Promise<GameStateProjection> {
    const session = await this.repo.getSession(sessionId);
    if (!session) {
      throw new Error('Сессия не найдена');
    }
    return this.projectionService.buildProjection(session, currentUser);
  }
}
