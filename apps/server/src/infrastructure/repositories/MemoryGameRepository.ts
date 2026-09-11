import { v4 as uuidv4 } from 'uuid';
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

export class MemoryGameRepository implements IGameRepository {
  private campaigns = new Map<string, CampaignModel>();
  private sessions = new Map<string, GameSessionModel>();
  private players = new Map<string, PlayerModel>();
  private participants = new Map<string, ParticipantModel>();
  private characters = new Map<string, CharacterModel>();
  private statDefinitions = new Map<string, StatDefinitionModel>();
  private characterStats = new Map<string, CharacterStatModel>(); // key: `${charId}_${defId}`
  private itemTemplates = new Map<string, ItemTemplateModel>();
  private itemInstances = new Map<string, ItemInstanceModel>();
  private enemyTemplates = new Map<string, EnemyTemplateModel>();
  private encounterEntities = new Map<string, EncounterEntityModel>();
  private gameActions = new Map<string, GameActionModel>();
  private gameEvents: GameEventModel[] = [];
  private bootstrapSecrets: BootstrapSecretModel[] = [];
  private gmRecoverySecrets: GmRecoverySecretModel[] = [];
  private eventIdSeq = 1;
  private transactionTail: Promise<void> = Promise.resolve();

  async runInTransaction<T>(work: (transaction: IGameRepository) => Promise<T>): Promise<T> {
    let release!: () => void;
    const previous = this.transactionTail;
    this.transactionTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;

    const snapshot = {
      campaigns: structuredClone(this.campaigns),
      sessions: structuredClone(this.sessions),
      players: structuredClone(this.players),
      participants: structuredClone(this.participants),
      characters: structuredClone(this.characters),
      statDefinitions: structuredClone(this.statDefinitions),
      characterStats: structuredClone(this.characterStats),
      itemTemplates: structuredClone(this.itemTemplates),
      itemInstances: structuredClone(this.itemInstances),
      enemyTemplates: structuredClone(this.enemyTemplates),
      encounterEntities: structuredClone(this.encounterEntities),
      gameActions: structuredClone(this.gameActions),
      gameEvents: structuredClone(this.gameEvents),
      bootstrapSecrets: structuredClone(this.bootstrapSecrets),
      gmRecoverySecrets: structuredClone(this.gmRecoverySecrets),
      eventIdSeq: this.eventIdSeq,
    };

    try {
      return await work(this);
    } catch (error) {
      Object.assign(this, snapshot);
      throw error;
    } finally {
      release();
    }
  }

  async isReady(): Promise<boolean> {
    return true;
  }

  async lockSession(id: string): Promise<void> {
    if (!this.sessions.has(id)) throw new Error(`Session ${id} not found`);
  }

  // Campaigns
  async getCampaign(id: string): Promise<CampaignModel | null> {
    return this.campaigns.get(id) ?? null;
  }
  async listCampaigns(): Promise<CampaignModel[]> {
    return Array.from(this.campaigns.values());
  }
  async createCampaign(campaign: Omit<CampaignModel, 'id' | 'createdAt'>): Promise<CampaignModel> {
    const item: CampaignModel = {
      ...campaign,
      id: uuidv4(),
      createdAt: new Date(),
    };
    this.campaigns.set(item.id, item);
    return item;
  }

  // Sessions
  async getSession(id: string): Promise<GameSessionModel | null> {
    return this.sessions.get(id) ?? null;
  }
  async getSessionByJoinCode(joinCode: string): Promise<GameSessionModel | null> {
    const norm = joinCode.trim().toUpperCase();
    for (const s of this.sessions.values()) {
      if (s.joinCode.toUpperCase() === norm) return s;
    }
    return null;
  }
  async listSessionsByCampaign(campaignId: string): Promise<GameSessionModel[]> {
    return Array.from(this.sessions.values()).filter((session) => session.campaignId === campaignId);
  }
  async createSession(session: Omit<GameSessionModel, 'id' | 'createdAt' | 'stateVersion'>): Promise<GameSessionModel> {
    if (Array.from(this.sessions.values()).some((existing) => existing.joinCode.toUpperCase() === session.joinCode.toUpperCase())) {
      throw new Error('JOIN_CODE_ALREADY_EXISTS');
    }
    const item: GameSessionModel = {
      ...session,
      id: uuidv4(),
      stateVersion: 1,
      createdAt: new Date(),
    };
    this.sessions.set(item.id, item);
    return item;
  }
  async updateSession(id: string, updates: Partial<GameSessionModel>): Promise<GameSessionModel> {
    const s = this.sessions.get(id);
    if (!s) throw new Error(`Session ${id} not found`);
    const updated = { ...s, ...updates };
    this.sessions.set(id, updated);
    return updated;
  }
  async advanceStateVersion(id: string): Promise<number> {
    const s = this.sessions.get(id);
    if (!s) throw new Error(`Session ${id} not found`);
    s.stateVersion += 1;
    return s.stateVersion;
  }

  // Players
  async getPlayer(id: string): Promise<PlayerModel | null> {
    return this.players.get(id) ?? null;
  }
  async getPlayerByTokenHash(hash: string): Promise<PlayerModel | null> {
    for (const p of this.players.values()) {
      if (p.tokenHash === hash) return p;
    }
    return null;
  }
  async createPlayer(player: Omit<PlayerModel, 'id' | 'createdAt'>): Promise<PlayerModel> {
    const p: PlayerModel = {
      ...player,
      id: uuidv4(),
      createdAt: new Date(),
    };
    this.players.set(p.id, p);
    return p;
  }
  async updatePlayer(id: string, updates: Partial<PlayerModel>): Promise<PlayerModel> {
    const player = this.players.get(id);
    if (!player) throw new Error(`Player ${id} not found`);
    const updated = { ...player, ...updates };
    this.players.set(id, updated);
    return updated;
  }

  // Participants
  async getParticipant(id: string): Promise<ParticipantModel | null> {
    return this.participants.get(id) ?? null;
  }
  async getParticipantByTokenHash(hash: string): Promise<ParticipantModel | null> {
    for (const p of this.participants.values()) {
      if (p.sessionTokenHash === hash) return p;
    }
    return null;
  }
  async listParticipants(sessionId: string): Promise<ParticipantModel[]> {
    return Array.from(this.participants.values()).filter((p) => p.sessionId === sessionId);
  }
  async createParticipant(p: Omit<ParticipantModel, 'id' | 'createdAt'>): Promise<ParticipantModel> {
    const part: ParticipantModel = {
      ...p,
      id: uuidv4(),
      createdAt: new Date(),
    };
    this.participants.set(part.id, part);
    return part;
  }
  async updateParticipant(id: string, updates: Partial<ParticipantModel>): Promise<ParticipantModel> {
    const p = this.participants.get(id);
    if (!p) throw new Error(`Participant ${id} not found`);
    const updated = { ...p, ...updates };
    this.participants.set(id, updated);
    return updated;
  }

  // Characters
  async getCharacter(id: string): Promise<CharacterModel | null> {
    return this.characters.get(id) ?? null;
  }
  async listCharactersByCampaign(campaignId: string): Promise<CharacterModel[]> {
    return Array.from(this.characters.values()).filter((c) => c.campaignId === campaignId);
  }
  async createCharacter(c: Omit<CharacterModel, 'id' | 'createdAt'>): Promise<CharacterModel> {
    if (c.maxHp <= 0 || c.currentHp < 0 || c.currentHp > c.maxHp || c.temporaryHp < 0) {
      throw new Error('INVALID_CHARACTER_HP');
    }
    const char: CharacterModel = {
      ...c,
      id: uuidv4(),
      createdAt: new Date(),
    };
    this.characters.set(char.id, char);
    return char;
  }
  async updateCharacter(id: string, updates: Partial<CharacterModel>): Promise<CharacterModel> {
    const c = this.characters.get(id);
    if (!c) throw new Error(`Character ${id} not found`);
    const updated = { ...c, ...updates };
    this.characters.set(id, updated);
    return updated;
  }

  // Stats
  async listStatDefinitions(campaignId: string): Promise<StatDefinitionModel[]> {
    return Array.from(this.statDefinitions.values())
      .filter((sd) => sd.campaignId === campaignId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }
  async createStatDefinition(sd: Omit<StatDefinitionModel, 'id'>): Promise<StatDefinitionModel> {
    const item: StatDefinitionModel = {
      ...sd,
      id: uuidv4(),
    };
    this.statDefinitions.set(item.id, item);
    return item;
  }
  async getCharacterStats(characterId: string): Promise<Array<StatDefinitionModel & CharacterStatModel>> {
    const result: Array<StatDefinitionModel & CharacterStatModel> = [];
    for (const cs of this.characterStats.values()) {
      if (cs.characterId === characterId) {
        const def = this.statDefinitions.get(cs.definitionId);
        if (def) {
          result.push({ ...def, ...cs });
        }
      }
    }
    return result.sort((a, b) => a.sortOrder - b.sortOrder);
  }
  async setCharacterStat(stat: CharacterStatModel): Promise<void> {
    this.characterStats.set(`${stat.characterId}_${stat.definitionId}`, stat);
  }

  // Items
  async getItemTemplate(id: string): Promise<ItemTemplateModel | null> {
    return this.itemTemplates.get(id) ?? null;
  }
  async listItemTemplates(campaignId: string): Promise<ItemTemplateModel[]> {
    return Array.from(this.itemTemplates.values()).filter((t) => t.campaignId === campaignId);
  }
  async createItemTemplate(t: Omit<ItemTemplateModel, 'id'>): Promise<ItemTemplateModel> {
    if (t.maxStack < 1 || (!t.stackable && t.maxStack !== 1)) throw new Error('INVALID_MAX_STACK');
    const item: ItemTemplateModel = {
      ...t,
      id: uuidv4(),
    };
    this.itemTemplates.set(item.id, item);
    return item;
  }
  async updateItemTemplate(id: string, updates: Partial<ItemTemplateModel>): Promise<ItemTemplateModel> {
    const existing = this.itemTemplates.get(id);
    if (!existing) throw new Error(`Item template ${id} not found`);
    const updated = { ...existing, ...updates };
    this.itemTemplates.set(id, updated);
    return updated;
  }

  async getItemInstance(id: string): Promise<ItemInstanceModel | null> {
    return this.itemInstances.get(id) ?? null;
  }
  async listItemInstancesByCharacter(characterId: string): Promise<Array<ItemInstanceModel & { template: ItemTemplateModel }>> {
    const res: Array<ItemInstanceModel & { template: ItemTemplateModel }> = [];
    for (const inst of this.itemInstances.values()) {
      if (inst.ownerCharacterId === characterId && inst.status === 'ACTIVE') {
        const tmpl = this.itemTemplates.get(inst.templateId);
        if (tmpl) {
          res.push({ ...inst, template: tmpl });
        }
      }
    }
    return res;
  }
  async createItemInstance(inst: Omit<ItemInstanceModel, 'id' | 'createdAt'>): Promise<ItemInstanceModel> {
    if (inst.quantity < 1) throw new Error('INVALID_ITEM_QUANTITY');
    const item: ItemInstanceModel = {
      ...inst,
      id: uuidv4(),
      createdAt: new Date(),
    };
    this.itemInstances.set(item.id, item);
    return item;
  }
  async updateItemInstance(id: string, updates: Partial<ItemInstanceModel>): Promise<ItemInstanceModel> {
    const i = this.itemInstances.get(id);
    if (!i) throw new Error(`ItemInstance ${id} not found`);
    const updated = { ...i, ...updates };
    this.itemInstances.set(id, updated);
    return updated;
  }
  async consumeItemAtomic(instanceId: string): Promise<{ success: boolean; instance?: ItemInstanceModel; error?: string }> {
    const inst = this.itemInstances.get(instanceId);
    if (!inst) {
      return { success: false, error: 'ITEM_NOT_FOUND' };
    }
    if (inst.status !== 'ACTIVE' || inst.quantity <= 0) {
      return { success: false, error: 'ITEM_ALREADY_CONSUMED' };
    }
    inst.quantity -= 1;
    if (inst.quantity === 0) {
      inst.status = 'CONSUMED';
    }
    this.itemInstances.set(instanceId, { ...inst });
    return { success: true, instance: { ...inst } };
  }

  // Enemies
  async getEnemyTemplate(id: string): Promise<EnemyTemplateModel | null> {
    return this.enemyTemplates.get(id) ?? null;
  }
  async listEnemyTemplates(campaignId: string): Promise<EnemyTemplateModel[]> {
    return Array.from(this.enemyTemplates.values()).filter((e) => e.campaignId === campaignId);
  }
  async createEnemyTemplate(et: Omit<EnemyTemplateModel, 'id'>): Promise<EnemyTemplateModel> {
    const item: EnemyTemplateModel = {
      ...et,
      id: uuidv4(),
    };
    this.enemyTemplates.set(item.id, item);
    return item;
  }

  async getEncounterEntity(id: string): Promise<EncounterEntityModel | null> {
    return this.encounterEntities.get(id) ?? null;
  }
  async listEncounterEntities(sessionId: string): Promise<Array<EncounterEntityModel & { template: EnemyTemplateModel }>> {
    const res: Array<EncounterEntityModel & { template: EnemyTemplateModel }> = [];
    for (const ent of this.encounterEntities.values()) {
      if (ent.sessionId === sessionId && ent.status !== 'REMOVED') {
        const tmpl = this.enemyTemplates.get(ent.templateId);
        if (tmpl) {
          res.push({ ...ent, template: tmpl });
        }
      }
    }
    return res;
  }
  async createEncounterEntity(entity: Omit<EncounterEntityModel, 'id' | 'createdAt'>): Promise<EncounterEntityModel> {
    const item: EncounterEntityModel = {
      ...entity,
      id: uuidv4(),
      createdAt: new Date(),
    };
    this.encounterEntities.set(item.id, item);
    return item;
  }
  async updateEncounterEntity(id: string, updates: Partial<EncounterEntityModel>): Promise<EncounterEntityModel> {
    const e = this.encounterEntities.get(id);
    if (!e) throw new Error(`EncounterEntity ${id} not found`);
    const updated = { ...e, ...updates };
    this.encounterEntities.set(id, updated);
    return updated;
  }

  // Actions
  async getActionByCommandId(sessionId: string, clientCommandId: string): Promise<GameActionModel | null> {
    for (const a of this.gameActions.values()) {
      if (a.sessionId === sessionId && a.clientCommandId === clientCommandId) {
        return a;
      }
    }
    return null;
  }
  async createAction(action: Omit<GameActionModel, 'id' | 'createdAt'>): Promise<GameActionModel> {
    if (await this.getActionByCommandId(action.sessionId, action.clientCommandId)) {
      throw new Error('DUPLICATE_COMMAND');
    }
    const a: GameActionModel = {
      ...action,
      id: uuidv4(),
      createdAt: new Date(),
    };
    this.gameActions.set(a.id, a);
    return a;
  }

  // Events
  async listEvents(sessionId: string, limit = 50, beforeId?: number): Promise<GameEventModel[]> {
    return this.gameEvents
      .filter((e) => e.sessionId === sessionId && (beforeId === undefined || e.id < beforeId))
      .slice(-limit)
      .reverse();
  }
  async getEvent(id: number): Promise<GameEventModel | null> {
    return this.gameEvents.find((e) => e.id === id) ?? null;
  }
  async getLatestReversibleEvent(sessionId: string): Promise<GameEventModel | null> {
    for (let i = this.gameEvents.length - 1; i >= 0; i--) {
      const e = this.gameEvents[i];
      if (e.sessionId === sessionId && e.reversible) {
        return e;
      }
    }
    return null;
  }
  async createEvent(event: Omit<GameEventModel, 'id' | 'createdAt'>): Promise<GameEventModel> {
    const item: GameEventModel = {
      ...event,
      id: this.eventIdSeq++,
      createdAt: new Date(),
    };
    this.gameEvents.push(item);
    return item;
  }
  async markEventUndone(id: number): Promise<void> {
    const e = this.gameEvents.find((x) => x.id === id);
    if (e) {
      e.reversible = false;
    }
  }

  // Bootstrap Secrets
  async getLatestBootstrapSecret(): Promise<BootstrapSecretModel | null> {
    return this.bootstrapSecrets[this.bootstrapSecrets.length - 1] ?? null;
  }
  async createBootstrapSecret(secret: Omit<BootstrapSecretModel, 'createdAt'>): Promise<BootstrapSecretModel> {
    const item: BootstrapSecretModel = {
      ...secret,
      createdAt: new Date(),
    };
    this.bootstrapSecrets.push(item);
    return item;
  }
  async claimBootstrapSecret(id: string): Promise<boolean> {
    const s = this.bootstrapSecrets.find((x) => x.id === id);
    if (s && !s.claimed) {
      s.claimed = true;
      s.claimedAt = new Date();
      return true;
    }
    return false;
  }
  async createGmRecoverySecret(secret: Omit<GmRecoverySecretModel, 'createdAt'>): Promise<GmRecoverySecretModel> {
    const item = { ...secret, createdAt: new Date() };
    this.gmRecoverySecrets.push(item);
    return item;
  }
  async getGmRecoverySecretByHash(hash: string): Promise<GmRecoverySecretModel | null> {
    return this.gmRecoverySecrets.find((secret) => secret.codeHash === hash) ?? null;
  }
  async claimGmRecoverySecret(id: string): Promise<boolean> {
    const secret = this.gmRecoverySecrets.find((entry) => entry.id === id);
    if (!secret || secret.claimed) return false;
    secret.claimed = true;
    secret.claimedAt = new Date();
    return true;
  }
}
