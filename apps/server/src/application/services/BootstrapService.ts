import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { IGameRepository, PlayerModel, GameSessionModel } from '../../domain/repositories/IRepositories.js';

export class BootstrapService {
  constructor(private repo: IGameRepository) {}

  private codeForSecret(id: string): string {
    const key = process.env.SESSION_SECRET || 'development-only-bootstrap-secret-change-me';
    return crypto.createHmac('sha256', key).update(`bootstrap:${id}`).digest('hex').slice(0, 8).toUpperCase();
  }

  private recoveryCodeForSecret(id: string): string {
    const key = process.env.SESSION_SECRET || 'development-only-bootstrap-secret-change-me';
    return crypto.createHmac('sha256', key).update(`gm-recovery:${id}`).digest('hex').slice(0, 12).toUpperCase();
  }

  async initBootstrapCode(): Promise<string> {
    const existingSecret = await this.repo.getLatestBootstrapSecret();
    if (existingSecret && !existingSecret.claimed) {
      const code = this.codeForSecret(existingSecret.id);
      this.logBootstrapCode(code);
      return code;
    }
    if (existingSecret?.claimed) {
      return '';
    }

    // The code is reproducible after restart without storing plaintext in DB.
    const id = uuidv4();
    const code = this.codeForSecret(id);
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');

    await this.repo.createBootstrapSecret({
      id,
      codeHash,
      claimed: false,
    });

    this.logBootstrapCode(code);
    return code;
  }

  private logBootstrapCode(code: string): void {
    console.log('\n======================================================');
    console.log('🛡️  D&D COMPANION: GM BOOTSTRAP ONE-TIME CODE:');
    console.log(`🔑  ${code}`);
    console.log('======================================================\n');
  }

  async claimBootstrap(
    code: string,
    gmName: string,
    campaignName: string
  ): Promise<{
    player: PlayerModel;
    session: GameSessionModel;
    token: string;
  }> {
    return this.repo.runInTransaction(async (transaction) => {
      return new BootstrapService(transaction).claimBootstrapTransactional(code, gmName, campaignName);
    });
  }

  /** Creates a code that can only be issued from the host CLI, never HTTP. */
  async issueGmRecoveryCode(sessionId: string): Promise<string> {
    return this.repo.runInTransaction(async (transaction) => {
      await transaction.lockSession(sessionId);
      const session = await transaction.getSession(sessionId);
      if (!session) throw new Error('Игровая сессия не найдена');
      const gms = (await transaction.listParticipants(sessionId))
        .filter((participant) => participant.role === 'GM' && participant.approvalStatus === 'APPROVED');
      if (gms.length !== 1) {
        throw new Error('Для восстановления в сессии должен быть ровно один утверждённый мастер');
      }
      const player = await transaction.getPlayer(gms[0].playerId);
      if (!player?.isGm) throw new Error('Учётная запись мастера не найдена');

      const id = uuidv4();
      const code = this.recoveryCodeForSecret(id);
      await transaction.createGmRecoverySecret({
        id,
        sessionId,
        playerId: player.id,
        codeHash: crypto.createHash('sha256').update(code).digest('hex'),
        claimed: false,
      });
      return code;
    });
  }

  async recoverGmAccess(code: string): Promise<{ player: PlayerModel; session: GameSessionModel; token: string }> {
    return this.repo.runInTransaction(async (transaction) => {
      const codeHash = crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
      const secret = await transaction.getGmRecoverySecretByHash(codeHash);
      if (!secret || secret.claimed) throw new Error('Код восстановления недействителен или уже использован');

      await transaction.lockSession(secret.sessionId);
      if (!await transaction.claimGmRecoverySecret(secret.id)) {
        throw new Error('Код восстановления уже использован');
      }
      const [player, session] = await Promise.all([
        transaction.getPlayer(secret.playerId),
        transaction.getSession(secret.sessionId),
      ]);
      const participant = (await transaction.listParticipants(secret.sessionId))
        .find((entry) => entry.playerId === secret.playerId && entry.role === 'GM' && entry.approvalStatus === 'APPROVED');
      if (!player?.isGm || !session || !participant) throw new Error('Восстановление мастера невозможно для этой сессии');

      const token = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      await transaction.updatePlayer(player.id, { tokenHash });
      await transaction.updateParticipant(participant.id, { sessionTokenHash: tokenHash });
      const stateVersion = await transaction.advanceStateVersion(session.id);
      await transaction.createEvent({
        sessionId: session.id,
        authorName: 'System',
        type: 'GM_ACCESS_RECOVERED',
        description: 'Доступ мастера восстановлен с host recovery code',
        changeSet: { playerId: player.id },
        inverseSet: {},
        reversible: false,
        stateVersion,
      });
      return { player, session, token };
    });
  }

  private async claimBootstrapTransactional(
    code: string,
    gmName: string,
    campaignName: string
  ): Promise<{ player: PlayerModel; session: GameSessionModel; token: string }> {
    const secret = await this.repo.getLatestBootstrapSecret();
    if (!secret || secret.claimed) {
      throw new Error('Код мастера уже был использован или не активен');
    }

    const inputHash = crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
    if (inputHash !== secret.codeHash) {
      throw new Error('Неверный код мастера игры (Bootstrap Code)');
    }

    // 1. Claim secret
    if (!await this.repo.claimBootstrapSecret(secret.id)) {
      throw new Error('Код мастера уже был использован');
    }

    // 2. Create default Campaign
    const campaign = await this.repo.createCampaign({
      name: campaignName || 'Подземелья Вестфолла',
      rules: {
        criticals: 'AUTOMATIC',
        allowHealOverMax: false,
        allowPlayerVsPlayerDamage: false,
      },
      status: 'ACTIVE',
    });

    // 3. Create GM Player
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const player = await this.repo.createPlayer({
      campaignId: campaign.id,
      displayName: gmName,
      isGm: true,
      tokenHash,
      status: 'ACTIVE',
    });

    // 4. Create primary Game Session
    const joinCode = crypto.randomBytes(3).toString('hex').toUpperCase(); // 6 chars
    const session = await this.repo.createSession({
      campaignId: campaign.id,
      name: 'Основная игровая сессия',
      joinCode,
      status: 'LOBBY',
      currentScene: 'Таверна "Горный приют"',
    });

    // 5. Register GM as approved session participant
    await this.repo.createParticipant({
      sessionId: session.id,
      playerId: player.id,
      characterId: null,
      role: 'GM',
      approvalStatus: 'APPROVED',
      sessionTokenHash: tokenHash,
    });

    // 6. Seed Stat Definitions (SPECIAL or D&D)
    const statsDef = [
      { key: 'STR', displayName: 'Сила', sortOrder: 1 },
      { key: 'DEX', displayName: 'Ловкость', sortOrder: 2 },
      { key: 'CON', displayName: 'Телосложение', sortOrder: 3 },
      { key: 'INT', displayName: 'Интеллект', sortOrder: 4 },
      { key: 'WIS', displayName: 'Мудрость', sortOrder: 5 },
      { key: 'CHA', displayName: 'Харизма', sortOrder: 6 },
    ];
    const createdStats = [];
    for (const sd of statsDef) {
      createdStats.push(
        await this.repo.createStatDefinition({
          campaignId: campaign.id,
          key: sd.key,
          displayName: sd.displayName,
          sortOrder: sd.sortOrder,
          visibleToPlayers: true,
        })
      );
    }

    // 7. Seed Demo Characters
    const char1 = await this.repo.createCharacter({
      campaignId: campaign.id,
      ownerPlayerId: null,
      name: 'Аружан (Следопыт)',
      avatar: '/avatars/ranger.png',
      currentHp: 10,
      maxHp: 10,
      temporaryHp: 0,
      armorClass: 14,
      level: 1,
      initiative: 0,
      status: 'ACTIVE',
      notes: 'Меткий стрелок из лесов Элвинна',
    });

    const char2 = await this.repo.createCharacter({
      campaignId: campaign.id,
      ownerPlayerId: null,
      name: 'Бран (Паладин)',
      avatar: '/avatars/paladin.png',
      currentHp: 12,
      maxHp: 12,
      temporaryHp: 0,
      armorClass: 16,
      level: 1,
      initiative: 0,
      status: 'ACTIVE',
      notes: 'Служитель Ордена Серебряной Длани',
    });

    for (const def of createdStats) {
      await this.repo.setCharacterStat({
        characterId: char1.id,
        definitionId: def.id,
        value: 14,
        modifier: 2,
      });
      await this.repo.setCharacterStat({
        characterId: char2.id,
        definitionId: def.id,
        value: 16,
        modifier: 3,
      });
    }

    // 8. Seed Demo Item Templates
    const potionTemplate = await this.repo.createItemTemplate({
      campaignId: campaign.id,
      name: 'Зелье лечения',
      description: 'Флакон с рубиновой жидкостью. Восстанавливает 2d4+2 здоровья.',
      icon: '/items/potion_red.png',
      category: 'POTION',
      rarity: 'COMMON',
      weight: 1,
      stackable: true,
      maxStack: 10,
      consumable: true,
      equippable: false,
      effect: { effectType: 'HEAL', amountDice: '2d4+2', flatAmount: 0 },
      tags: ['potion', 'healing'],
      visibleInCatalog: true,
      masterNotes: 'Обычное лечебное зелье алхимика',
      status: 'ACTIVE',
    });

    await this.repo.createItemTemplate({
      campaignId: campaign.id,
      name: 'Стальной длинный меч',
      description: 'Остро заточенный клинок из закаленной стали.',
      icon: '/items/sword.png',
      category: 'WEAPON',
      rarity: 'COMMON',
      weight: 3,
      stackable: false,
      maxStack: 1,
      consumable: false,
      equippable: true,
      effect: { effectType: 'DAMAGE', amountDice: '1d8', flatAmount: 0 },
      tags: ['weapon', 'sword'],
      visibleInCatalog: true,
      masterNotes: '+1 к атаке',
      status: 'ACTIVE',
    });

    // Give 1 potion to Aruzhan
    await this.repo.createItemInstance({
      templateId: potionTemplate.id,
      ownerCharacterId: char1.id,
      quantity: 1,
      equipped: false,
      status: 'ACTIVE',
    });

    // 9. Seed Demo Enemies & Boss
    const goblinTemplate = await this.repo.createEnemyTemplate({
      campaignId: campaign.id,
      name: 'Гоблин-налётчик',
      icon: '/enemies/goblin.png',
      type: 'ENEMY',
      maxHp: 12,
      armorClass: 13,
      stats: { STR: 8, DEX: 14, CON: 10 },
      attacks: [{ name: 'Кинжал', bonus: 4, damage: '1d4+2' }],
      description: 'Маленький злобный гуманоид с ржавым тесаком.',
      masterNotes: 'Убегает, если HP падает ниже 4',
      status: 'ACTIVE',
    });

    const bossTemplate = await this.repo.createEnemyTemplate({
      campaignId: campaign.id,
      name: 'Военачальник Драконьего Пика',
      icon: '/enemies/boss_dragon.png',
      type: 'BOSS',
      maxHp: 65,
      armorClass: 17,
      stats: { STR: 18, DEX: 12, CON: 16 },
      attacks: [
        { name: 'Сокрушающий молот', bonus: 7, damage: '2d6+4' },
        { name: 'Дыхание пепла', bonus: 6, damage: '3d8' },
      ],
      description: 'Могучий вождь в латных доспехах, объятый пламенем.',
      masterNotes: 'Фаза 2 начинается при 50% HP (32 HP)',
      status: 'ACTIVE',
    });

    // Spawn 2 Goblins and 1 Boss into session encounter
    await this.repo.createEncounterEntity({
      sessionId: session.id,
      templateId: bossTemplate.id,
      displayName: 'Военачальник Драконьего Пика',
      currentHp: bossTemplate.maxHp,
      temporaryHp: 0,
      initiative: 12,
      hpVisibilityMode: 'EXACT',
      status: 'ACTIVE',
    });

    await this.repo.createEncounterEntity({
      sessionId: session.id,
      templateId: goblinTemplate.id,
      displayName: 'Гоблин #1',
      currentHp: goblinTemplate.maxHp,
      temporaryHp: 0,
      initiative: 15,
      hpVisibilityMode: 'BAR_ONLY',
      status: 'ACTIVE',
    });

    await this.repo.createEncounterEntity({
      sessionId: session.id,
      templateId: goblinTemplate.id,
      displayName: 'Гоблин #2',
      currentHp: goblinTemplate.maxHp,
      temporaryHp: 0,
      initiative: 14,
      hpVisibilityMode: 'BAR_ONLY',
      status: 'ACTIVE',
    });

    // 10. Initial Welcome Event
    await this.repo.createEvent({
      sessionId: session.id,
      authorName: gmName,
      type: 'SESSION_CREATED',
      description: `Мастер ${gmName} открыл игровую сессию. Код подключения: ${joinCode}`,
      changeSet: {},
      inverseSet: {},
      reversible: false,
      stateVersion: 1,
    });

    return { player, session, token };
  }
}
