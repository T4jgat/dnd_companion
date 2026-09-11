export interface CampaignModel {
  id: string;
  name: string;
  rules: Record<string, unknown>;
  status: string;
  createdAt: Date;
}

export interface GameSessionModel {
  id: string;
  campaignId: string;
  name: string;
  joinCode: string;
  stateVersion: number;
  status: 'LOBBY' | 'ACTIVE' | 'PAUSED' | 'ENDED';
  currentScene: string;
  createdAt: Date;
}

export interface PlayerModel {
  id: string;
  campaignId: string;
  displayName: string;
  isGm: boolean;
  tokenHash: string;
  status: string;
  createdAt: Date;
}

export interface ParticipantModel {
  id: string;
  sessionId: string;
  playerId: string;
  characterId: string | null;
  role: 'GM' | 'PLAYER';
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  sessionTokenHash: string;
  createdAt: Date;
}

export interface CharacterModel {
  id: string;
  campaignId: string;
  ownerPlayerId: string | null;
  name: string;
  avatar?: string;
  currentHp: number;
  maxHp: number;
  temporaryHp: number;
  armorClass: number;
  level: number;
  initiative: number;
  status: 'ACTIVE' | 'DOWN' | 'UNCONSCIOUS' | 'INACTIVE';
  notes?: string;
  createdAt: Date;
}

export interface StatDefinitionModel {
  id: string;
  campaignId: string;
  key: string;
  displayName: string;
  sortOrder: number;
  visibleToPlayers: boolean;
}

export interface CharacterStatModel {
  characterId: string;
  definitionId: string;
  value: number;
  modifier: number;
}

export interface ItemTemplateModel {
  id: string;
  campaignId: string;
  name: string;
  description: string;
  icon?: string;
  category: 'WEAPON' | 'ARMOR' | 'POTION' | 'SCROLL' | 'TOOL' | 'MISC';
  rarity: string;
  weight: number;
  stackable: boolean;
  maxStack: number;
  consumable: boolean;
  equippable: boolean;
  effect: {
    effectType: 'HEAL' | 'DAMAGE' | 'BUFF' | 'NONE';
    amountDice?: string;
    flatAmount: number;
  };
  tags: string[];
  visibleInCatalog: boolean;
  masterNotes?: string;
  status: string;
}

export interface ItemInstanceModel {
  id: string;
  templateId: string;
  ownerCharacterId: string;
  quantity: number;
  durability?: number;
  charges?: number;
  equipped: boolean;
  customName?: string;
  status: 'ACTIVE' | 'CONSUMED' | 'REMOVED';
  createdAt: Date;
}

export interface EnemyTemplateModel {
  id: string;
  campaignId: string;
  name: string;
  icon?: string;
  type: 'ENEMY' | 'BOSS';
  maxHp: number;
  armorClass: number;
  stats: Record<string, number>;
  attacks: Array<{ name: string; bonus: number; damage: string }>;
  description: string;
  masterNotes?: string;
  status: string;
}

export interface EncounterEntityModel {
  id: string;
  sessionId: string;
  templateId: string;
  displayName: string;
  currentHp: number;
  temporaryHp: number;
  initiative: number;
  hpVisibilityMode: 'EXACT' | 'BAR_ONLY' | 'STATUS_ONLY' | 'HIDDEN';
  status: 'ACTIVE' | 'DEFEATED' | 'REMOVED';
  createdAt: Date;
}

export interface GameActionModel {
  id: string;
  sessionId: string;
  clientCommandId: string;
  actorEntityId: string;
  actionType: string;
  targetEntityId?: string;
  roll?: { dieType: string; value: number };
  modifierKeys?: string[];
  result: Record<string, unknown>;
  createdAt: Date;
}

export interface GameEventModel {
  id: number;
  sessionId: string;
  gameActionId?: string;
  authorName: string;
  type: string;
  description: string;
  changeSet: Record<string, unknown>;
  inverseSet: Record<string, unknown>;
  reversible: boolean;
  stateVersion: number;
  createdAt: Date;
}

export interface BootstrapSecretModel {
  id: string;
  codeHash: string;
  claimed: boolean;
  claimedAt?: Date;
  createdAt: Date;
}

export interface GmRecoverySecretModel {
  id: string;
  sessionId: string;
  playerId: string;
  codeHash: string;
  claimed: boolean;
  claimedAt?: Date;
  createdAt: Date;
}

export interface IGameRepository {
  /** Execute all operations through the supplied repository atomically. */
  runInTransaction<T>(work: (transaction: IGameRepository) => Promise<T>): Promise<T>;
  /** Verify that the backing store is reachable. */
  isReady(): Promise<boolean>;
  /** Serialize state mutations for a session inside a transaction. */
  lockSession(id: string): Promise<void>;

  // Campaigns
  getCampaign(id: string): Promise<CampaignModel | null>;
  listCampaigns(): Promise<CampaignModel[]>;
  createCampaign(campaign: Omit<CampaignModel, 'id' | 'createdAt'>): Promise<CampaignModel>;

  // Sessions
  getSession(id: string): Promise<GameSessionModel | null>;
  getSessionByJoinCode(joinCode: string): Promise<GameSessionModel | null>;
  listSessionsByCampaign(campaignId: string): Promise<GameSessionModel[]>;
  createSession(session: Omit<GameSessionModel, 'id' | 'createdAt' | 'stateVersion'>): Promise<GameSessionModel>;
  updateSession(id: string, updates: Partial<GameSessionModel>): Promise<GameSessionModel>;
  advanceStateVersion(id: string): Promise<number>;

  // Players & Participants
  getPlayer(id: string): Promise<PlayerModel | null>;
  getPlayerByTokenHash(hash: string): Promise<PlayerModel | null>;
  createPlayer(player: Omit<PlayerModel, 'id' | 'createdAt'>): Promise<PlayerModel>;
  updatePlayer(id: string, updates: Partial<PlayerModel>): Promise<PlayerModel>;

  getParticipant(id: string): Promise<ParticipantModel | null>;
  getParticipantByTokenHash(hash: string): Promise<ParticipantModel | null>;
  listParticipants(sessionId: string): Promise<ParticipantModel[]>;
  createParticipant(p: Omit<ParticipantModel, 'id' | 'createdAt'>): Promise<ParticipantModel>;
  updateParticipant(id: string, updates: Partial<ParticipantModel>): Promise<ParticipantModel>;

  // Characters
  getCharacter(id: string): Promise<CharacterModel | null>;
  listCharactersByCampaign(campaignId: string): Promise<CharacterModel[]>;
  createCharacter(c: Omit<CharacterModel, 'id' | 'createdAt'>): Promise<CharacterModel>;
  updateCharacter(id: string, updates: Partial<CharacterModel>): Promise<CharacterModel>;

  // Stats
  listStatDefinitions(campaignId: string): Promise<StatDefinitionModel[]>;
  createStatDefinition(sd: Omit<StatDefinitionModel, 'id'>): Promise<StatDefinitionModel>;
  getCharacterStats(characterId: string): Promise<Array<StatDefinitionModel & CharacterStatModel>>;
  setCharacterStat(stat: CharacterStatModel): Promise<void>;

  // Items
  getItemTemplate(id: string): Promise<ItemTemplateModel | null>;
  listItemTemplates(campaignId: string): Promise<ItemTemplateModel[]>;
  createItemTemplate(t: Omit<ItemTemplateModel, 'id'>): Promise<ItemTemplateModel>;
  updateItemTemplate(id: string, updates: Partial<ItemTemplateModel>): Promise<ItemTemplateModel>;

  getItemInstance(id: string): Promise<ItemInstanceModel | null>;
  listItemInstancesByCharacter(characterId: string): Promise<Array<ItemInstanceModel & { template: ItemTemplateModel }>>;
  createItemInstance(inst: Omit<ItemInstanceModel, 'id' | 'createdAt'>): Promise<ItemInstanceModel>;
  updateItemInstance(id: string, updates: Partial<ItemInstanceModel>): Promise<ItemInstanceModel>;
  consumeItemAtomic(instanceId: string): Promise<{ success: boolean; instance?: ItemInstanceModel; error?: string }>;

  // Enemies & Encounter
  getEnemyTemplate(id: string): Promise<EnemyTemplateModel | null>;
  listEnemyTemplates(campaignId: string): Promise<EnemyTemplateModel[]>;
  createEnemyTemplate(et: Omit<EnemyTemplateModel, 'id'>): Promise<EnemyTemplateModel>;

  getEncounterEntity(id: string): Promise<EncounterEntityModel | null>;
  listEncounterEntities(sessionId: string): Promise<Array<EncounterEntityModel & { template: EnemyTemplateModel }>>;
  createEncounterEntity(entity: Omit<EncounterEntityModel, 'id' | 'createdAt'>): Promise<EncounterEntityModel>;
  updateEncounterEntity(id: string, updates: Partial<EncounterEntityModel>): Promise<EncounterEntityModel>;

  // Actions & Audit Events
  getActionByCommandId(sessionId: string, clientCommandId: string): Promise<GameActionModel | null>;
  createAction(action: Omit<GameActionModel, 'id' | 'createdAt'>): Promise<GameActionModel>;

  listEvents(sessionId: string, limit?: number, beforeId?: number): Promise<GameEventModel[]>;
  getEvent(id: number): Promise<GameEventModel | null>;
  getLatestReversibleEvent(sessionId: string): Promise<GameEventModel | null>;
  createEvent(event: Omit<GameEventModel, 'id' | 'createdAt'>): Promise<GameEventModel>;
  markEventUndone(id: number): Promise<void>;

  // Bootstrap Secrets
  getLatestBootstrapSecret(): Promise<BootstrapSecretModel | null>;
  createBootstrapSecret(secret: Omit<BootstrapSecretModel, 'createdAt'>): Promise<BootstrapSecretModel>;
  claimBootstrapSecret(id: string): Promise<boolean>;

  // Host-initiated, one-time GM access recovery
  createGmRecoverySecret(secret: Omit<GmRecoverySecretModel, 'createdAt'>): Promise<GmRecoverySecretModel>;
  getGmRecoverySecretByHash(hash: string): Promise<GmRecoverySecretModel | null>;
  claimGmRecoverySecret(id: string): Promise<boolean>;
}
