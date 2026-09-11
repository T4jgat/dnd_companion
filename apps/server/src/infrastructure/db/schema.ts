import { pgTable, text, integer, boolean, timestamp, uuid, jsonb, bigserial, bigint, primaryKey } from 'drizzle-orm/pg-core';

export const campaigns = pgTable('campaigns', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  rules: jsonb('rules').notNull().default({}),
  status: text('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const gameSessions = pgTable('game_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  campaignId: uuid('campaign_id').notNull().references(() => campaigns.id),
  name: text('name').notNull(),
  joinCode: text('join_code').notNull(),
  stateVersion: bigint('state_version', { mode: 'number' }).notNull().default(1),
  status: text('status').notNull().default('LOBBY'),
  currentScene: text('current_scene').default('Таверна "Зеленый дракон"'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const players = pgTable('players', {
  id: uuid('id').primaryKey().defaultRandom(),
  campaignId: uuid('campaign_id').notNull().references(() => campaigns.id),
  displayName: text('display_name').notNull(),
  isGm: boolean('is_gm').notNull().default(false),
  tokenHash: text('token_hash').notNull(),
  status: text('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessionParticipants = pgTable('session_participants', {
  id: uuid('id').primaryKey().defaultRandom(),
  sessionId: uuid('session_id').notNull().references(() => gameSessions.id),
  playerId: uuid('player_id').notNull().references(() => players.id),
  characterId: uuid('character_id'),
  role: text('role').notNull().default('PLAYER'),
  approvalStatus: text('approval_status').notNull().default('PENDING'),
  sessionTokenHash: text('session_token_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const characters = pgTable('characters', {
  id: uuid('id').primaryKey().defaultRandom(),
  campaignId: uuid('campaign_id').notNull().references(() => campaigns.id),
  ownerPlayerId: uuid('owner_player_id').references(() => players.id),
  name: text('name').notNull(),
  avatar: text('avatar'),
  currentHp: integer('current_hp').notNull(),
  maxHp: integer('max_hp').notNull(),
  temporaryHp: integer('temporary_hp').notNull().default(0),
  armorClass: integer('armor_class').notNull().default(10),
  level: integer('level').notNull().default(1),
  initiative: integer('initiative').notNull().default(0),
  status: text('status').notNull().default('ACTIVE'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const statDefinitions = pgTable('stat_definitions', {
  id: uuid('id').primaryKey().defaultRandom(),
  campaignId: uuid('campaign_id').notNull().references(() => campaigns.id),
  key: text('key').notNull(),
  displayName: text('display_name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  visibleToPlayers: boolean('visible_to_players').notNull().default(true),
});

export const characterStats = pgTable('character_stats', {
  characterId: uuid('character_id').notNull().references(() => characters.id),
  definitionId: uuid('definition_id').notNull().references(() => statDefinitions.id),
  value: integer('value').notNull(),
  modifier: integer('modifier').notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.characterId, table.definitionId] }),
}));

export const itemTemplates = pgTable('item_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  campaignId: uuid('campaign_id').notNull().references(() => campaigns.id),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  icon: text('icon'),
  category: text('category').notNull().default('MISC'),
  rarity: text('rarity').notNull().default('COMMON'),
  weight: integer('weight').notNull().default(0),
  stackable: boolean('stackable').notNull().default(true),
  maxStack: integer('max_stack').notNull().default(99),
  consumable: boolean('consumable').notNull().default(false),
  equippable: boolean('equippable').notNull().default(false),
  effect: jsonb('effect').notNull().default({ effectType: 'NONE', flatAmount: 0 }),
  tags: jsonb('tags').notNull().default([]),
  visibleInCatalog: boolean('visible_in_catalog').notNull().default(true),
  masterNotes: text('master_notes'),
  status: text('status').notNull().default('ACTIVE'),
});

export const itemInstances = pgTable('item_instances', {
  id: uuid('id').primaryKey().defaultRandom(),
  templateId: uuid('template_id').notNull().references(() => itemTemplates.id),
  ownerCharacterId: uuid('owner_character_id').notNull().references(() => characters.id),
  quantity: integer('quantity').notNull().default(1),
  durability: integer('durability'),
  charges: integer('charges'),
  equipped: boolean('equipped').notNull().default(false),
  customName: text('custom_name'),
  status: text('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const enemyTemplates = pgTable('enemy_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  campaignId: uuid('campaign_id').notNull().references(() => campaigns.id),
  name: text('name').notNull(),
  icon: text('icon'),
  type: text('type').notNull().default('ENEMY'),
  maxHp: integer('max_hp').notNull(),
  armorClass: integer('armor_class').notNull().default(10),
  stats: jsonb('stats').notNull().default({}),
  attacks: jsonb('attacks').notNull().default([]),
  description: text('description').notNull().default(''),
  masterNotes: text('master_notes'),
  status: text('status').notNull().default('ACTIVE'),
});

export const encounterEntities = pgTable('encounter_entities', {
  id: uuid('id').primaryKey().defaultRandom(),
  sessionId: uuid('session_id').notNull().references(() => gameSessions.id),
  templateId: uuid('template_id').notNull().references(() => enemyTemplates.id),
  displayName: text('display_name').notNull(),
  currentHp: integer('current_hp').notNull(),
  temporaryHp: integer('temporary_hp').notNull().default(0),
  initiative: integer('initiative').notNull().default(0),
  hpVisibilityMode: text('hp_visibility_mode').notNull().default('BAR_ONLY'),
  status: text('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const gameActions = pgTable('game_actions', {
  id: uuid('id').primaryKey().defaultRandom(),
  sessionId: uuid('session_id').notNull().references(() => gameSessions.id),
  clientCommandId: uuid('client_command_id').notNull(),
  actorEntityId: uuid('actor_entity_id').notNull(),
  actionType: text('action_type').notNull(),
  targetEntityId: uuid('target_entity_id'),
  roll: jsonb('roll'),
  modifierKeys: jsonb('modifier_keys'),
  result: jsonb('result').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const gameEvents = pgTable('game_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  sessionId: uuid('session_id').notNull().references(() => gameSessions.id),
  gameActionId: uuid('game_action_id').references(() => gameActions.id),
  authorName: text('author_name').notNull(),
  type: text('type').notNull(),
  description: text('description').notNull(),
  changeSet: jsonb('change_set').notNull().default({}),
  inverseSet: jsonb('inverse_set').notNull().default({}),
  reversible: boolean('reversible').notNull().default(true),
  stateVersion: bigint('state_version', { mode: 'number' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const bootstrapSecrets = pgTable('bootstrap_secrets', {
  id: uuid('id').primaryKey().defaultRandom(),
  codeHash: text('code_hash').notNull(),
  claimed: boolean('claimed').notNull().default(false),
  claimedAt: timestamp('claimed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const gmRecoverySecrets = pgTable('gm_recovery_secrets', {
  id: uuid('id').primaryKey(),
  sessionId: uuid('session_id').notNull().references(() => gameSessions.id),
  playerId: uuid('player_id').notNull().references(() => players.id),
  codeHash: text('code_hash').notNull().unique(),
  claimed: boolean('claimed').notNull().default(false),
  claimedAt: timestamp('claimed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
