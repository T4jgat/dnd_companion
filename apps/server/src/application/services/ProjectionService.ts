import {
  IGameRepository,
  GameSessionModel,
  EncounterEntityModel,
  EnemyTemplateModel,
} from '../../domain/repositories/IRepositories.js';
import {
  GameStateProjection,
  CharacterProjection,
  EncounterEntityProjection,
  ItemInstanceProjection,
  ParticipantInfo,
  Role,
  GameEventItem,
} from '@dnd/contracts';
import { GameEventModel } from '../../domain/repositories/IRepositories.js';

export class ProjectionService {
  constructor(private repo: IGameRepository) {}

  async buildProjection(
    session: GameSessionModel,
    currentUser: {
      role: Role;
      playerId: string;
      playerName: string;
      participantId?: string;
      characterId?: string;
    }
  ): Promise<GameStateProjection> {
    const isGm = currentUser.role === 'GM';

    // 1. Fetch participants
    const participantsList = await this.repo.listParticipants(session.id);
    const participantInfos: ParticipantInfo[] = [];
    for (const p of participantsList) {
      const player = await this.repo.getPlayer(p.playerId);
      let charName: string | undefined;
      if (p.characterId) {
        const c = await this.repo.getCharacter(p.characterId);
        charName = c?.name;
      }
      participantInfos.push({
        id: p.id,
        playerId: p.playerId,
        playerName: player?.displayName ?? 'Неизвестный',
        role: p.role,
        approvalStatus: p.approvalStatus,
        characterId: p.characterId ?? undefined,
        characterName: charName,
      });
    }

    // 2. Fetch characters
    const charsList = await this.repo.listCharactersByCampaign(session.campaignId);
    const characterProjections: CharacterProjection[] = [];
    for (const c of charsList) {
      const stats = await this.repo.getCharacterStats(c.id);
      const isOwner = currentUser.characterId === c.id || currentUser.playerId === c.ownerPlayerId;

      characterProjections.push({
        id: c.id,
        name: c.name,
        avatar: c.avatar,
        currentHp: c.currentHp,
        maxHp: c.maxHp,
        temporaryHp: c.temporaryHp,
        armorClass: c.armorClass,
        level: c.level,
        status: c.status,
        stats: stats
          .filter((s) => isGm || s.visibleToPlayers)
          .map((s) => ({
            key: s.key,
            displayName: s.displayName,
            value: s.value,
            modifier: s.modifier,
            minValue: 1,
            maxValue: 30,
            visibleToPlayers: s.visibleToPlayers,
          })),
        ownerPlayerId: isGm ? (c.ownerPlayerId ?? undefined) : undefined,
        notes: isGm || isOwner ? (c.notes ?? undefined) : undefined,
        isOwner,
      });
    }

    // 3. Fetch encounter entities (with Fog of War!)
    const encounterList = await this.repo.listEncounterEntities(session.id);
    const encounterProjections: EncounterEntityProjection[] = [];

    for (const item of encounterList) {
      const entity = item as EncounterEntityModel & { template: EnemyTemplateModel };
      const maxHp = entity.template.maxHp;
      const currentHp = entity.currentHp;
      const hpPercent = maxHp > 0 ? Math.round((Math.max(0, currentHp) / maxHp) * 100) : 0;

      let hpStatus: 'HEALTHY' | 'WOUNDED' | 'CRITICAL' | 'DEFEATED' = 'HEALTHY';
      if (currentHp <= 0) {
        hpStatus = 'DEFEATED';
      } else if (hpPercent < 40) {
        hpStatus = 'CRITICAL';
      } else if (hpPercent < 75) {
        hpStatus = 'WOUNDED';
      }

      const base: EncounterEntityProjection = {
        id: entity.id,
        templateId: entity.templateId,
        displayName: entity.displayName,
        type: entity.template.type,
        icon: entity.template.icon,
        status: entity.status,
        hpVisibilityMode: entity.hpVisibilityMode,
        description: entity.template.description,
      };

      if (isGm) {
        // GM sees everything
        base.currentHp = currentHp;
        base.maxHp = maxHp;
        base.hpPercent = hpPercent;
        base.hpStatus = hpStatus;
        base.armorClass = entity.template.armorClass;
        base.masterNotes = entity.template.masterNotes;
      } else {
        // Player projection strictly respects Fog of War
        switch (entity.hpVisibilityMode) {
          case 'EXACT':
            base.currentHp = currentHp;
            base.maxHp = maxHp;
            base.hpPercent = hpPercent;
            base.hpStatus = hpStatus;
            break;
          case 'BAR_ONLY':
            base.hpPercent = hpPercent;
            break;
          case 'STATUS_ONLY':
            base.hpStatus = hpStatus;
            break;
          case 'HIDDEN':
            // No HP data provided to player
            break;
        }
      }

      encounterProjections.push(base);
    }

    // 4. Fetch inventory items
    // If GM: list all items for all characters in campaign
    // If Player: list only items belonging to assigned character
    const inventoryProjections: ItemInstanceProjection[] = [];
    if (isGm) {
      for (const char of charsList) {
        const items = await this.repo.listItemInstancesByCharacter(char.id);
        for (const it of items) {
          inventoryProjections.push({
            id: it.id,
            templateId: it.templateId,
            name: it.template.name,
            description: it.template.description,
            icon: it.template.icon,
            category: it.template.category,
            quantity: it.quantity,
            equipped: it.equipped,
            consumable: it.template.consumable,
            equippable: it.template.equippable,
            effect: it.template.effect,
            ownerCharacterId: it.ownerCharacterId,
            ownerCharacterName: char.name,
          });
        }
      }
    } else if (currentUser.characterId) {
      const items = await this.repo.listItemInstancesByCharacter(currentUser.characterId);
      for (const it of items) {
        inventoryProjections.push({
          id: it.id,
          templateId: it.templateId,
          name: it.template.name,
          description: it.template.description,
          icon: it.template.icon,
          category: it.template.category,
          quantity: it.quantity,
          equipped: it.equipped,
          consumable: it.template.consumable,
          equippable: it.template.equippable,
          effect: it.template.effect,
          ownerCharacterId: it.ownerCharacterId,
        });
      }
    }

    // 5. Fetch events
    const events = await this.repo.listEvents(session.id, 30);
    const eventItems = this.projectEvents(events, isGm);

    // 6. GM Catalogs
    let catalog: GameStateProjection['catalog'] = undefined;
    if (isGm) {
      const itemTemplates = await this.repo.listItemTemplates(session.campaignId);
      const enemyTemplates = await this.repo.listEnemyTemplates(session.campaignId);
      catalog = {
        itemTemplates: itemTemplates.map((t) => ({ ...t })),
        enemyTemplates: enemyTemplates.map((e) => ({ ...e })),
      };
    }

    return {
      session: {
        id: session.id,
        campaignId: session.campaignId,
        name: session.name,
        status: session.status,
        joinCode: isGm ? session.joinCode : '',
        stateVersion: session.stateVersion,
        currentScene: session.currentScene,
      },
      currentUser,
      characters: characterProjections,
      encounter: encounterProjections,
      inventory: inventoryProjections,
      participants: participantInfos,
      events: eventItems,
      catalog,
    };
  }

  projectEvents(events: GameEventModel[], isGm: boolean): GameEventItem[] {
    return events.map((e) => ({
      id: e.id,
      sessionId: e.sessionId,
      authorName: e.authorName,
      type: e.type,
      description: isGm ? e.description : this.publicEventDescription(e.type, e.authorName, e.inverseSet),
      createdAt: e.createdAt.toISOString(),
      stateVersion: e.stateVersion,
      reversible: isGm ? e.reversible : false,
      actionId: e.gameActionId,
    }));
  }

  private publicEventDescription(type: string, authorName: string, inverseSet: Record<string, unknown>): string {
    if (type === 'SESSION_CREATED') return 'Игровая сессия создана';
    if (type.startsWith('enemy.')) return 'Мастер изменил состав сцены';
    if (type.startsWith('action.') && inverseSet.targetType === 'ENCOUNTER_ENTITY') {
      return `${authorName} выполнил действие против существа`;
    }
    if (type === 'item.granted') return 'Мастер обновил инвентарь';
    return type.startsWith('action.') ? `${authorName} выполнил игровое действие` : type.replaceAll('_', ' ');
  }
}
