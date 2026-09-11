import pg from 'pg';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, desc, lt, sql } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';
import * as schema from '../db/schema.js';
import {
  IGameRepository,
  CampaignModel,
  GameSessionModel,
  PlayerModel,
  ParticipantModel,
  CharacterModel,
  StatDefinitionModel,
  CharacterStatModel,
  ItemTemplateModel,
  ItemInstanceModel,
  EnemyTemplateModel,
  EncounterEntityModel,
  GameActionModel,
  GameEventModel,
  BootstrapSecretModel,
  GmRecoverySecretModel,
} from '../../domain/repositories/IRepositories.js';

export class PgGameRepository implements IGameRepository {
  private pool: pg.Pool | null;
  private queryable: pg.Pool | pg.PoolClient;
  private db: NodePgDatabase<typeof schema>;
  private readonly transactional: boolean;

  constructor(connectionString: string, client?: pg.PoolClient) {
    this.pool = client ? null : new pg.Pool({ connectionString });
    this.queryable = client ?? this.pool!;
    this.db = drizzle(this.queryable, { schema });
    this.transactional = Boolean(client);
  }

  async close(): Promise<void> {
    await this.pool?.end();
  }

  async runInTransaction<T>(work: (transaction: IGameRepository) => Promise<T>): Promise<T> {
    if (this.transactional) return work(this);
    const client = await this.pool!.connect();
    try {
      await client.query('BEGIN');
      const result = await work(new PgGameRepository('', client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async isReady(): Promise<boolean> {
    try {
      await this.queryable.query('SELECT 1');
      await this.queryable.query('SELECT display_name FROM encounter_entities LIMIT 0');
      return true;
    } catch {
      return false;
    }
  }

  async lockSession(id: string): Promise<void> {
    const result = await this.queryable.query('SELECT id FROM game_sessions WHERE id = $1 FOR UPDATE', [id]);
    if (result.rowCount === 0) throw new Error(`Session ${id} not found`);
  }

  // Campaigns
  async getCampaign(id: string): Promise<CampaignModel | null> {
    const res = await this.db.select().from(schema.campaigns).where(eq(schema.campaigns.id, id)).limit(1);
    return (res[0] as unknown as CampaignModel) ?? null;
  }
  async listCampaigns(): Promise<CampaignModel[]> {
    const res = await this.db.select().from(schema.campaigns);
    return res as unknown as CampaignModel[];
  }
  async createCampaign(campaign: Omit<CampaignModel, 'id' | 'createdAt'>): Promise<CampaignModel> {
    const res = await this.db
      .insert(schema.campaigns)
      .values({
        id: uuidv4(),
        name: campaign.name,
        rules: campaign.rules,
        status: campaign.status,
      })
      .returning();
    return res[0] as unknown as CampaignModel;
  }

  // Sessions
  async getSession(id: string): Promise<GameSessionModel | null> {
    const res = await this.db.select().from(schema.gameSessions).where(eq(schema.gameSessions.id, id)).limit(1);
    return (res[0] as unknown as GameSessionModel) ?? null;
  }
  async getSessionByJoinCode(joinCode: string): Promise<GameSessionModel | null> {
    const res = await this.db
      .select()
      .from(schema.gameSessions)
      .where(sql`upper(${schema.gameSessions.joinCode}) = upper(${joinCode.trim()})`)
      .limit(1);
    return (res[0] as unknown as GameSessionModel) ?? null;
  }
  async listSessionsByCampaign(campaignId: string): Promise<GameSessionModel[]> {
    const res = await this.db.select().from(schema.gameSessions).where(eq(schema.gameSessions.campaignId, campaignId));
    return res as unknown as GameSessionModel[];
  }
  async createSession(session: Omit<GameSessionModel, 'id' | 'createdAt' | 'stateVersion'>): Promise<GameSessionModel> {
    const res = await this.db
      .insert(schema.gameSessions)
      .values({
        id: uuidv4(),
        campaignId: session.campaignId,
        name: session.name,
        joinCode: session.joinCode.toUpperCase(),
        status: session.status,
        currentScene: session.currentScene,
        stateVersion: 1,
      })
      .returning();
    return res[0] as unknown as GameSessionModel;
  }
  async updateSession(id: string, updates: Partial<GameSessionModel>): Promise<GameSessionModel> {
    const res = await this.db
      .update(schema.gameSessions)
      .set(updates)
      .where(eq(schema.gameSessions.id, id))
      .returning();
    return res[0] as unknown as GameSessionModel;
  }
  async advanceStateVersion(id: string): Promise<number> {
    const res = await this.db
      .update(schema.gameSessions)
      .set({ stateVersion: sql`${schema.gameSessions.stateVersion} + 1` })
      .where(eq(schema.gameSessions.id, id))
      .returning({ stateVersion: schema.gameSessions.stateVersion });
    return Number(res[0].stateVersion);
  }

  // Players
  async getPlayer(id: string): Promise<PlayerModel | null> {
    const res = await this.db.select().from(schema.players).where(eq(schema.players.id, id)).limit(1);
    return (res[0] as unknown as PlayerModel) ?? null;
  }
  async getPlayerByTokenHash(hash: string): Promise<PlayerModel | null> {
    const res = await this.db.select().from(schema.players).where(eq(schema.players.tokenHash, hash)).limit(1);
    return (res[0] as unknown as PlayerModel) ?? null;
  }
  async createPlayer(player: Omit<PlayerModel, 'id' | 'createdAt'>): Promise<PlayerModel> {
    const res = await this.db
      .insert(schema.players)
      .values({
        id: uuidv4(),
        campaignId: player.campaignId,
        displayName: player.displayName,
        isGm: player.isGm,
        tokenHash: player.tokenHash,
        status: player.status,
      })
      .returning();
    return res[0] as unknown as PlayerModel;
  }
  async updatePlayer(id: string, updates: Partial<PlayerModel>): Promise<PlayerModel> {
    const res = await this.db.update(schema.players).set(updates).where(eq(schema.players.id, id)).returning();
    return res[0] as unknown as PlayerModel;
  }

  // Participants
  async getParticipant(id: string): Promise<ParticipantModel | null> {
    const res = await this.db.select().from(schema.sessionParticipants).where(eq(schema.sessionParticipants.id, id)).limit(1);
    return (res[0] as unknown as ParticipantModel) ?? null;
  }
  async getParticipantByTokenHash(hash: string): Promise<ParticipantModel | null> {
    const res = await this.db.select().from(schema.sessionParticipants).where(eq(schema.sessionParticipants.sessionTokenHash, hash)).limit(1);
    return (res[0] as unknown as ParticipantModel) ?? null;
  }
  async listParticipants(sessionId: string): Promise<ParticipantModel[]> {
    const res = await this.db.select().from(schema.sessionParticipants).where(eq(schema.sessionParticipants.sessionId, sessionId));
    return res as unknown as ParticipantModel[];
  }
  async createParticipant(p: Omit<ParticipantModel, 'id' | 'createdAt'>): Promise<ParticipantModel> {
    const res = await this.db
      .insert(schema.sessionParticipants)
      .values({
        id: uuidv4(),
        sessionId: p.sessionId,
        playerId: p.playerId,
        characterId: p.characterId ?? null,
        role: p.role,
        approvalStatus: p.approvalStatus,
        sessionTokenHash: p.sessionTokenHash,
      })
      .returning();
    return res[0] as unknown as ParticipantModel;
  }
  async updateParticipant(id: string, updates: Partial<ParticipantModel>): Promise<ParticipantModel> {
    const res = await this.db
      .update(schema.sessionParticipants)
      .set(updates)
      .where(eq(schema.sessionParticipants.id, id))
      .returning();
    return res[0] as unknown as ParticipantModel;
  }

  // Characters
  async getCharacter(id: string): Promise<CharacterModel | null> {
    const res = await this.db.select().from(schema.characters).where(eq(schema.characters.id, id)).limit(1);
    return (res[0] as unknown as CharacterModel) ?? null;
  }
  async listCharactersByCampaign(campaignId: string): Promise<CharacterModel[]> {
    const res = await this.db.select().from(schema.characters).where(eq(schema.characters.campaignId, campaignId));
    return res as unknown as CharacterModel[];
  }
  async createCharacter(c: Omit<CharacterModel, 'id' | 'createdAt'>): Promise<CharacterModel> {
    const res = await this.db
      .insert(schema.characters)
      .values({
        id: uuidv4(),
        campaignId: c.campaignId,
        ownerPlayerId: c.ownerPlayerId ?? null,
        name: c.name,
        avatar: c.avatar,
        currentHp: c.currentHp,
        maxHp: c.maxHp,
        temporaryHp: c.temporaryHp,
        armorClass: c.armorClass,
        level: c.level,
        initiative: c.initiative,
        status: c.status,
        notes: c.notes,
      })
      .returning();
    return res[0] as unknown as CharacterModel;
  }
  async updateCharacter(id: string, updates: Partial<CharacterModel>): Promise<CharacterModel> {
    const res = await this.db
      .update(schema.characters)
      .set(updates)
      .where(eq(schema.characters.id, id))
      .returning();
    return res[0] as unknown as CharacterModel;
  }

  // Stats
  async listStatDefinitions(campaignId: string): Promise<StatDefinitionModel[]> {
    const res = await this.db.select().from(schema.statDefinitions).where(eq(schema.statDefinitions.campaignId, campaignId));
    return res as unknown as StatDefinitionModel[];
  }
  async createStatDefinition(sd: Omit<StatDefinitionModel, 'id'>): Promise<StatDefinitionModel> {
    const res = await this.db
      .insert(schema.statDefinitions)
      .values({
        id: uuidv4(),
        campaignId: sd.campaignId,
        key: sd.key,
        displayName: sd.displayName,
        sortOrder: sd.sortOrder,
        visibleToPlayers: sd.visibleToPlayers,
      })
      .returning();
    return res[0] as unknown as StatDefinitionModel;
  }
  async getCharacterStats(characterId: string): Promise<Array<StatDefinitionModel & CharacterStatModel>> {
    const res = await this.db
      .select({
        id: schema.statDefinitions.id,
        campaignId: schema.statDefinitions.campaignId,
        key: schema.statDefinitions.key,
        displayName: schema.statDefinitions.displayName,
        sortOrder: schema.statDefinitions.sortOrder,
        visibleToPlayers: schema.statDefinitions.visibleToPlayers,
        characterId: schema.characterStats.characterId,
        definitionId: schema.characterStats.definitionId,
        value: schema.characterStats.value,
        modifier: schema.characterStats.modifier,
      })
      .from(schema.characterStats)
      .innerJoin(schema.statDefinitions, eq(schema.characterStats.definitionId, schema.statDefinitions.id))
      .where(eq(schema.characterStats.characterId, characterId));
    return res as unknown as Array<StatDefinitionModel & CharacterStatModel>;
  }
  async setCharacterStat(stat: CharacterStatModel): Promise<void> {
    await this.db
      .insert(schema.characterStats)
      .values(stat)
      .onConflictDoUpdate({
        target: [schema.characterStats.characterId, schema.characterStats.definitionId],
        set: { value: stat.value, modifier: stat.modifier },
      });
  }

  // Items
  async getItemTemplate(id: string): Promise<ItemTemplateModel | null> {
    const res = await this.db.select().from(schema.itemTemplates).where(eq(schema.itemTemplates.id, id)).limit(1);
    return (res[0] as unknown as ItemTemplateModel) ?? null;
  }
  async listItemTemplates(campaignId: string): Promise<ItemTemplateModel[]> {
    const res = await this.db.select().from(schema.itemTemplates).where(eq(schema.itemTemplates.campaignId, campaignId));
    return res as unknown as ItemTemplateModel[];
  }
  async createItemTemplate(t: Omit<ItemTemplateModel, 'id'>): Promise<ItemTemplateModel> {
    const res = await this.db
      .insert(schema.itemTemplates)
      .values({
        id: uuidv4(),
        campaignId: t.campaignId,
        name: t.name,
        description: t.description,
        icon: t.icon,
        category: t.category,
        rarity: t.rarity,
        weight: t.weight,
        stackable: t.stackable,
        maxStack: t.maxStack,
        consumable: t.consumable,
        equippable: t.equippable,
        effect: t.effect,
        tags: t.tags,
        visibleInCatalog: t.visibleInCatalog,
        masterNotes: t.masterNotes,
        status: t.status,
      })
      .returning();
    return res[0] as unknown as ItemTemplateModel;
  }
  async updateItemTemplate(id: string, updates: Partial<ItemTemplateModel>): Promise<ItemTemplateModel> {
    const res = await this.db.update(schema.itemTemplates).set(updates).where(eq(schema.itemTemplates.id, id)).returning();
    return res[0] as unknown as ItemTemplateModel;
  }

  async getItemInstance(id: string): Promise<ItemInstanceModel | null> {
    const res = await this.db.select().from(schema.itemInstances).where(eq(schema.itemInstances.id, id)).limit(1);
    return (res[0] as unknown as ItemInstanceModel) ?? null;
  }
  async listItemInstancesByCharacter(characterId: string): Promise<Array<ItemInstanceModel & { template: ItemTemplateModel }>> {
    const res = await this.db
      .select({
        instance: schema.itemInstances,
        template: schema.itemTemplates,
      })
      .from(schema.itemInstances)
      .innerJoin(schema.itemTemplates, eq(schema.itemInstances.templateId, schema.itemTemplates.id))
      .where(and(eq(schema.itemInstances.ownerCharacterId, characterId), eq(schema.itemInstances.status, 'ACTIVE')));
    return res.map((r) => ({
      ...(r.instance as unknown as ItemInstanceModel),
      template: r.template as unknown as ItemTemplateModel,
    }));
  }
  async createItemInstance(inst: Omit<ItemInstanceModel, 'id' | 'createdAt'>): Promise<ItemInstanceModel> {
    const res = await this.db
      .insert(schema.itemInstances)
      .values({
        id: uuidv4(),
        templateId: inst.templateId,
        ownerCharacterId: inst.ownerCharacterId,
        quantity: inst.quantity,
        durability: inst.durability,
        charges: inst.charges,
        equipped: inst.equipped,
        customName: inst.customName,
        status: inst.status,
      })
      .returning();
    return res[0] as unknown as ItemInstanceModel;
  }
  async updateItemInstance(id: string, updates: Partial<ItemInstanceModel>): Promise<ItemInstanceModel> {
    const res = await this.db
      .update(schema.itemInstances)
      .set(updates)
      .where(eq(schema.itemInstances.id, id))
      .returning();
    return res[0] as unknown as ItemInstanceModel;
  }

  // Conditional update is atomic and also participates in an outer transaction.
  async consumeItemAtomic(instanceId: string): Promise<{ success: boolean; instance?: ItemInstanceModel; error?: string }> {
    const result = await this.db
      .update(schema.itemInstances)
      .set({
        quantity: sql`${schema.itemInstances.quantity} - 1`,
        status: sql`CASE WHEN ${schema.itemInstances.quantity} = 1 THEN 'CONSUMED' ELSE 'ACTIVE' END`,
      })
      .where(and(
        eq(schema.itemInstances.id, instanceId),
        eq(schema.itemInstances.status, 'ACTIVE'),
        sql`${schema.itemInstances.quantity} > 0`,
      ))
      .returning();
    if (result[0]) return { success: true, instance: result[0] as unknown as ItemInstanceModel };
    const exists = await this.getItemInstance(instanceId);
    return { success: false, error: exists ? 'ITEM_ALREADY_CONSUMED' : 'ITEM_NOT_FOUND' };
  }

  // Enemies
  async getEnemyTemplate(id: string): Promise<EnemyTemplateModel | null> {
    const res = await this.db.select().from(schema.enemyTemplates).where(eq(schema.enemyTemplates.id, id)).limit(1);
    return (res[0] as unknown as EnemyTemplateModel) ?? null;
  }
  async listEnemyTemplates(campaignId: string): Promise<EnemyTemplateModel[]> {
    const res = await this.db.select().from(schema.enemyTemplates).where(eq(schema.enemyTemplates.campaignId, campaignId));
    return res as unknown as EnemyTemplateModel[];
  }
  async createEnemyTemplate(et: Omit<EnemyTemplateModel, 'id'>): Promise<EnemyTemplateModel> {
    const res = await this.db
      .insert(schema.enemyTemplates)
      .values({
        id: uuidv4(),
        campaignId: et.campaignId,
        name: et.name,
        icon: et.icon,
        type: et.type,
        maxHp: et.maxHp,
        armorClass: et.armorClass,
        stats: et.stats,
        attacks: et.attacks,
        description: et.description,
        masterNotes: et.masterNotes,
        status: et.status,
      })
      .returning();
    return res[0] as unknown as EnemyTemplateModel;
  }

  async getEncounterEntity(id: string): Promise<EncounterEntityModel | null> {
    const res = await this.db.select().from(schema.encounterEntities).where(eq(schema.encounterEntities.id, id)).limit(1);
    return (res[0] as unknown as EncounterEntityModel) ?? null;
  }
  async listEncounterEntities(sessionId: string): Promise<Array<EncounterEntityModel & { template: EnemyTemplateModel }>> {
    const res = await this.db
      .select({
        entity: schema.encounterEntities,
        template: schema.enemyTemplates,
      })
      .from(schema.encounterEntities)
      .innerJoin(schema.enemyTemplates, eq(schema.encounterEntities.templateId, schema.enemyTemplates.id))
      .where(and(eq(schema.encounterEntities.sessionId, sessionId), sql`${schema.encounterEntities.status} != 'REMOVED'`));
    return res.map((r) => ({
      ...(r.entity as unknown as EncounterEntityModel),
      template: r.template as unknown as EnemyTemplateModel,
    }));
  }
  async createEncounterEntity(entity: Omit<EncounterEntityModel, 'id' | 'createdAt'>): Promise<EncounterEntityModel> {
    const res = await this.db
      .insert(schema.encounterEntities)
      .values({
        id: uuidv4(),
        sessionId: entity.sessionId,
        templateId: entity.templateId,
        displayName: entity.displayName,
        currentHp: entity.currentHp,
        temporaryHp: entity.temporaryHp,
        initiative: entity.initiative,
        hpVisibilityMode: entity.hpVisibilityMode,
        status: entity.status,
      })
      .returning();
    return res[0] as unknown as EncounterEntityModel;
  }
  async updateEncounterEntity(id: string, updates: Partial<EncounterEntityModel>): Promise<EncounterEntityModel> {
    const res = await this.db
      .update(schema.encounterEntities)
      .set(updates)
      .where(eq(schema.encounterEntities.id, id))
      .returning();
    return res[0] as unknown as EncounterEntityModel;
  }

  // Actions
  async getActionByCommandId(sessionId: string, clientCommandId: string): Promise<GameActionModel | null> {
    const res = await this.db
      .select()
      .from(schema.gameActions)
      .where(and(eq(schema.gameActions.sessionId, sessionId), eq(schema.gameActions.clientCommandId, clientCommandId)))
      .limit(1);
    return (res[0] as unknown as GameActionModel) ?? null;
  }
  async createAction(action: Omit<GameActionModel, 'id' | 'createdAt'>): Promise<GameActionModel> {
    const res = await this.db
      .insert(schema.gameActions)
      .values({
        id: uuidv4(),
        sessionId: action.sessionId,
        clientCommandId: action.clientCommandId,
        actorEntityId: action.actorEntityId,
        actionType: action.actionType,
        targetEntityId: action.targetEntityId,
        roll: action.roll,
        modifierKeys: action.modifierKeys,
        result: action.result,
      })
      .returning();
    return res[0] as unknown as GameActionModel;
  }

  // Events
  async listEvents(sessionId: string, limit = 50, beforeId?: number): Promise<GameEventModel[]> {
    const res = await this.db
      .select()
      .from(schema.gameEvents)
      .where(beforeId === undefined
        ? eq(schema.gameEvents.sessionId, sessionId)
        : and(eq(schema.gameEvents.sessionId, sessionId), lt(schema.gameEvents.id, beforeId)))
      .orderBy(desc(schema.gameEvents.id))
      .limit(limit);
    return res as unknown as GameEventModel[];
  }
  async getEvent(id: number): Promise<GameEventModel | null> {
    const res = await this.db.select().from(schema.gameEvents).where(eq(schema.gameEvents.id, id)).limit(1);
    return (res[0] as unknown as GameEventModel) ?? null;
  }
  async getLatestReversibleEvent(sessionId: string): Promise<GameEventModel | null> {
    const res = await this.db
      .select()
      .from(schema.gameEvents)
      .where(and(eq(schema.gameEvents.sessionId, sessionId), eq(schema.gameEvents.reversible, true)))
      .orderBy(desc(schema.gameEvents.id))
      .limit(1);
    return (res[0] as unknown as GameEventModel) ?? null;
  }
  async createEvent(event: Omit<GameEventModel, 'id' | 'createdAt'>): Promise<GameEventModel> {
    const res = await this.db
      .insert(schema.gameEvents)
      .values({
        sessionId: event.sessionId,
        gameActionId: event.gameActionId,
        authorName: event.authorName,
        type: event.type,
        description: event.description,
        changeSet: event.changeSet,
        inverseSet: event.inverseSet,
        reversible: event.reversible,
        stateVersion: event.stateVersion,
      })
      .returning();
    return res[0] as unknown as GameEventModel;
  }
  async markEventUndone(id: number): Promise<void> {
    await this.db
      .update(schema.gameEvents)
      .set({ reversible: false })
      .where(eq(schema.gameEvents.id, id));
  }

  // Bootstrap Secrets
  async getLatestBootstrapSecret(): Promise<BootstrapSecretModel | null> {
    const res = await this.db
      .select()
      .from(schema.bootstrapSecrets)
      .orderBy(desc(schema.bootstrapSecrets.createdAt))
      .limit(1);
    return (res[0] as unknown as BootstrapSecretModel) ?? null;
  }
  async createBootstrapSecret(secret: Omit<BootstrapSecretModel, 'createdAt'>): Promise<BootstrapSecretModel> {
    const res = await this.db
      .insert(schema.bootstrapSecrets)
      .values({
        id: secret.id,
        codeHash: secret.codeHash,
        claimed: secret.claimed,
      })
      .returning();
    return res[0] as unknown as BootstrapSecretModel;
  }
  async claimBootstrapSecret(id: string): Promise<boolean> {
    const result = await this.db
      .update(schema.bootstrapSecrets)
      .set({ claimed: true, claimedAt: new Date() })
      .where(and(eq(schema.bootstrapSecrets.id, id), eq(schema.bootstrapSecrets.claimed, false)))
      .returning({ id: schema.bootstrapSecrets.id });
    return result.length === 1;
  }

  async createGmRecoverySecret(secret: Omit<GmRecoverySecretModel, 'createdAt'>): Promise<GmRecoverySecretModel> {
    const res = await this.db.insert(schema.gmRecoverySecrets).values({
      id: secret.id,
      sessionId: secret.sessionId,
      playerId: secret.playerId,
      codeHash: secret.codeHash,
      claimed: secret.claimed,
    }).returning();
    return res[0] as unknown as GmRecoverySecretModel;
  }
  async getGmRecoverySecretByHash(hash: string): Promise<GmRecoverySecretModel | null> {
    const res = await this.db.select().from(schema.gmRecoverySecrets)
      .where(eq(schema.gmRecoverySecrets.codeHash, hash)).limit(1);
    return (res[0] as unknown as GmRecoverySecretModel) ?? null;
  }
  async claimGmRecoverySecret(id: string): Promise<boolean> {
    const res = await this.db.update(schema.gmRecoverySecrets).set({ claimed: true, claimedAt: new Date() })
      .where(and(eq(schema.gmRecoverySecrets.id, id), eq(schema.gmRecoverySecrets.claimed, false)))
      .returning({ id: schema.gmRecoverySecrets.id });
    return res.length === 1;
  }
}
