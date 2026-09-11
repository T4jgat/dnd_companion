import { z } from 'zod';

// ==========================================
// Core Enums & Literals
// ==========================================

export const RoleSchema = z.enum(['GM', 'PLAYER']);
export type Role = z.infer<typeof RoleSchema>;

export const SessionStatusSchema = z.enum(['LOBBY', 'ACTIVE', 'PAUSED', 'ENDED']);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const DieTypeSchema = z.enum(['D4', 'D6', 'D8', 'D10', 'D12', 'D20', 'D100', 'CUSTOM']);
export type DieType = z.infer<typeof DieTypeSchema>;

export const ActionTypeSchema = z.enum([
  'ATTACK',
  'DAMAGE',
  'HEAL',
  'ABILITY_CHECK',
  'SAVING_THROW',
  'USE_ITEM',
  'MANUAL_ADJUSTMENT',
]);
export type ActionType = z.infer<typeof ActionTypeSchema>;

export const EntityStatusSchema = z.enum([
  'ACTIVE',
  'DOWN',
  'UNCONSCIOUS',
  'DEFEATED',
  'CONSUMED',
  'REMOVED',
  'INACTIVE',
]);
export type EntityStatus = z.infer<typeof EntityStatusSchema>;

export const HpVisibilityModeSchema = z.enum(['EXACT', 'BAR_ONLY', 'STATUS_ONLY', 'HIDDEN']);
export type HpVisibilityMode = z.infer<typeof HpVisibilityModeSchema>;

export const ItemCategorySchema = z.enum(['WEAPON', 'ARMOR', 'POTION', 'SCROLL', 'TOOL', 'MISC']);
export type ItemCategory = z.infer<typeof ItemCategorySchema>;

export const EnemyTypeSchema = z.enum(['ENEMY', 'BOSS']);
export type EnemyType = z.infer<typeof EnemyTypeSchema>;

// ==========================================
// Domain Entity Interfaces & Schemas
// ==========================================

export const StatSchema = z.object({
  key: z.string(),
  displayName: z.string(),
  value: z.number().int(),
  modifier: z.number().int(),
  minValue: z.number().int().default(1),
  maxValue: z.number().int().default(30),
  visibleToPlayers: z.boolean().default(true),
});
export type Stat = z.infer<typeof StatSchema>;

export const RollDataSchema = z.object({
  dieType: DieTypeSchema,
  value: z.number().int(),
  customMax: z.number().int().optional(),
});
export type RollData = z.infer<typeof RollDataSchema>;

// ==========================================
// Command Envelopes & Request Schemas
// ==========================================

export const ClaimBootstrapSchema = z.object({
  bootstrapCode: z.string().min(6),
  gmName: z.string().min(2).max(50),
  campaignName: z.string().min(2).max(100).default('Главная кампания'),
});
export type ClaimBootstrapDto = z.infer<typeof ClaimBootstrapSchema>;

export const RecoverGmAccessSchema = z.object({
  recoveryCode: z.string().length(12),
});
export type RecoverGmAccessDto = z.infer<typeof RecoverGmAccessSchema>;

export const JoinSessionSchema = z.object({
  joinCode: z.string().length(6),
  playerName: z.string().min(2).max(50),
});
export type JoinSessionDto = z.infer<typeof JoinSessionSchema>;

export const ApproveParticipantSchema = z.object({
  participantId: z.string().uuid(),
  characterId: z.string().uuid().nullable().optional(),
});
export type ApproveParticipantDto = z.infer<typeof ApproveParticipantSchema>;

export const RejectParticipantSchema = z.object({
  participantId: z.string().uuid(),
});
export type RejectParticipantDto = z.infer<typeof RejectParticipantSchema>;

export const PerformActionSchema = z.object({
  clientCommandId: z.string().uuid(),
  sessionId: z.string().uuid(),
  actorEntityId: z.string().uuid(),
  actionType: ActionTypeSchema,
  targetEntityId: z.string().uuid().optional(),
  roll: RollDataSchema.optional(),
  modifierKeys: z.array(z.string()).default([]),
  amount: z.number().int().min(0).optional(),
  reason: z.string().max(250).optional(),
  itemId: z.string().uuid().optional(),
}).superRefine((value, ctx) => {
  if (['DAMAGE', 'HEAL', 'MANUAL_ADJUSTMENT'].includes(value.actionType) && value.amount === undefined && !value.roll) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['amount'], message: 'Необходимо указать amount или roll' });
  }
  if (['DAMAGE', 'HEAL', 'MANUAL_ADJUSTMENT'].includes(value.actionType) && !value.targetEntityId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['targetEntityId'], message: 'Необходимо указать цель' });
  }
});
export type PerformActionDto = z.infer<typeof PerformActionSchema>;

export const GrantItemSchema = z.object({
  sessionId: z.string().uuid(),
  characterId: z.string().uuid(),
  templateId: z.string().uuid(),
  quantity: z.number().int().positive().default(1),
});
export type GrantItemDto = z.infer<typeof GrantItemSchema>;

export const RevokeItemSchema = z.object({
  sessionId: z.string().uuid(),
  instanceId: z.string().uuid(),
  quantity: z.number().int().positive().optional(),
});
export type RevokeItemDto = z.infer<typeof RevokeItemSchema>;

export const UseItemSchema = z.object({
  clientCommandId: z.string().uuid(),
  sessionId: z.string().uuid(),
  instanceId: z.string().uuid(),
  targetEntityId: z.string().uuid().optional(),
});
export type UseItemDto = z.infer<typeof UseItemSchema>;

export const EquipItemSchema = z.object({
  instanceId: z.string().uuid(),
  sessionId: z.string().uuid(),
  equipped: z.boolean(),
});
export type EquipItemDto = z.infer<typeof EquipItemSchema>;

export const CreateCharacterSchema = z.object({
  sessionId: z.string().uuid(),
  name: z.string().min(1).max(100),
  avatar: z.string().max(500).optional(),
  currentHp: z.number().int().min(0).max(9999),
  maxHp: z.number().int().positive().max(9999),
  temporaryHp: z.number().int().min(0).max(9999).default(0),
  armorClass: z.number().int().min(0).max(100).default(10),
  level: z.number().int().min(1).max(99).default(1),
  initiative: z.number().int().min(-100).max(100).default(0),
  status: z.enum(['ACTIVE', 'DOWN', 'UNCONSCIOUS', 'INACTIVE']).default('ACTIVE'),
  notes: z.string().max(2000).optional(),
  stats: z.array(z.object({ key: z.string().min(1).max(32), value: z.number().int().min(-100).max(100), modifier: z.number().int().min(-50).max(50) })).max(32).default([]),
}).refine((value) => value.currentHp <= value.maxHp, { path: ['currentHp'], message: 'Текущий HP не может превышать максимум' });
export type CreateCharacterDto = z.infer<typeof CreateCharacterSchema>;

export const CreateItemTemplateSchema = z.object({
  campaignId: z.string().uuid(),
  name: z.string().min(1).max(100),
  description: z.string().max(1000).default(''),
  icon: z.string().optional(),
  category: ItemCategorySchema.default('MISC'),
  rarity: z.string().default('COMMON'),
  weight: z.number().default(0),
  stackable: z.boolean().default(true),
  maxStack: z.number().int().positive().default(99),
  consumable: z.boolean().default(false),
  equippable: z.boolean().default(false),
  effect: z.object({
    effectType: z.enum(['HEAL', 'DAMAGE', 'BUFF', 'NONE']).default('NONE'),
    amountDice: z.string().optional(),
    flatAmount: z.number().int().default(0),
  }).default({ effectType: 'NONE', flatAmount: 0 }),
  masterNotes: z.string().max(1000).optional(),
});
export type CreateItemTemplateDto = z.infer<typeof CreateItemTemplateSchema>;

export const UpdateCharacterSchema = z.object({
  sessionId: z.string().uuid(), name: z.string().min(1).max(100).optional(), avatar: z.string().max(500).optional(),
  currentHp: z.number().int().min(0).max(9999).optional(), maxHp: z.number().int().positive().max(9999).optional(),
  temporaryHp: z.number().int().min(0).max(9999).optional(), armorClass: z.number().int().min(0).max(100).optional(),
  level: z.number().int().min(1).max(99).optional(), initiative: z.number().int().min(-100).max(100).optional(),
  status: z.enum(['ACTIVE', 'DOWN', 'UNCONSCIOUS', 'INACTIVE']).optional(), notes: z.string().max(2000).optional(),
})
  .refine((value) => Object.keys(value).length > 1, { message: 'Необходимо передать хотя бы одно изменение' });
export type UpdateCharacterDto = z.infer<typeof UpdateCharacterSchema>;

export const UpdateCharacterStatsSchema = z.object({
  sessionId: z.string().uuid(),
  stats: z.array(z.object({ key: z.string().min(1).max(32), value: z.number().int().min(-100).max(100), modifier: z.number().int().min(-50).max(50) })).min(1).max(32),
});
export type UpdateCharacterStatsDto = z.infer<typeof UpdateCharacterStatsSchema>;

export const UpdateItemTemplateSchema = CreateItemTemplateSchema.omit({ campaignId: true }).partial().extend({
  sessionId: z.string().uuid(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
}).refine((value) => Object.keys(value).length > 1, { message: 'Необходимо передать хотя бы одно изменение' });
export type UpdateItemTemplateDto = z.infer<typeof UpdateItemTemplateSchema>;

export const CreateEnemyTemplateSchema = z.object({
  campaignId: z.string().uuid(),
  name: z.string().min(1).max(100),
  icon: z.string().optional(),
  type: EnemyTypeSchema.default('ENEMY'),
  maxHp: z.number().int().positive(),
  armorClass: z.number().int().min(0).default(10),
  description: z.string().max(1000).default(''),
  masterNotes: z.string().max(1000).optional(),
});
export type CreateEnemyTemplateDto = z.infer<typeof CreateEnemyTemplateSchema>;

export const SpawnEnemySchema = z.object({
  sessionId: z.string().uuid(),
  templateId: z.string().uuid(),
  displayName: z.string().min(1).max(100).optional(),
  hpVisibilityMode: HpVisibilityModeSchema.default('BAR_ONLY'),
});
export type SpawnEnemyDto = z.infer<typeof SpawnEnemySchema>;

export const UpdateEncounterEntitySchema = z.object({
  hpVisibilityMode: HpVisibilityModeSchema.optional(),
  displayName: z.string().min(1).max(100).optional(),
}).refine((value) => value.hpVisibilityMode !== undefined || value.displayName !== undefined, {
  message: 'Необходимо передать хотя бы одно изменение',
});
export type UpdateEncounterEntityDto = z.infer<typeof UpdateEncounterEntitySchema>;

export const ManualAdjustmentSchema = z.object({
  clientCommandId: z.string().uuid(),
  sessionId: z.string().uuid(),
  targetType: z.enum(['CHARACTER', 'ENCOUNTER_ENTITY']),
  targetId: z.string().uuid(),
  newHp: z.number().int().min(0).optional(),
  deltaHp: z.number().int().optional(),
  reason: z.string().min(1).max(250),
});
export type ManualAdjustmentDto = z.infer<typeof ManualAdjustmentSchema>;

export const UndoSchema = z.object({
  sessionId: z.string().uuid(),
  reason: z.string().max(250).optional(),
});
export type UndoDto = z.infer<typeof UndoSchema>;

// ==========================================
// Projection DTOs (Safe for transport)
// ==========================================

export interface CharacterProjection {
  id: string;
  name: string;
  avatar?: string;
  currentHp: number;
  maxHp: number;
  temporaryHp: number;
  armorClass: number;
  level: number;
  status: EntityStatus;
  stats: Stat[];
  ownerPlayerId?: string;
  notes?: string;
  isOwner?: boolean;
}

export interface EncounterEntityProjection {
  id: string;
  templateId: string;
  displayName: string;
  type: EnemyType;
  icon?: string;
  armorClass?: number; // stripped if player and master notes/armor hidden
  hpVisibilityMode: HpVisibilityMode;
  status: EntityStatus;
  // Exact numbers are present only if GM or hpVisibilityMode === 'EXACT'
  currentHp?: number;
  maxHp?: number;
  // If BAR_ONLY or STATUS_ONLY:
  hpPercent?: number;
  hpStatus?: 'HEALTHY' | 'WOUNDED' | 'CRITICAL' | 'DEFEATED';
  description?: string;
  masterNotes?: string; // GM only
}

export interface ItemInstanceProjection {
  id: string;
  templateId: string;
  name: string;
  description: string;
  icon?: string;
  category: ItemCategory;
  quantity: number;
  equipped: boolean;
  consumable: boolean;
  equippable: boolean;
  effect?: {
    effectType: string;
    amountDice?: string;
    flatAmount: number;
  };
  ownerCharacterId: string;
  /** Present only in the GM inventory projection. */
  ownerCharacterName?: string;
}

export interface GameEventItem {
  id: number;
  sessionId: string;
  authorName: string;
  type: string;
  description: string;
  createdAt: string;
  stateVersion: number;
  reversible: boolean;
  actionId?: string;
}

export interface ParticipantInfo {
  id: string;
  playerId: string;
  playerName: string;
  role: Role;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  characterId?: string;
  characterName?: string;
}

export interface GameStateProjection {
  session: {
    id: string;
    campaignId: string;
    name: string;
    status: SessionStatus;
    joinCode: string;
    stateVersion: number;
    currentScene?: string;
  };
  currentUser: {
    role: Role;
    playerId: string;
    playerName: string;
    participantId?: string;
    characterId?: string;
  };
  characters: CharacterProjection[];
  encounter: EncounterEntityProjection[];
  inventory: ItemInstanceProjection[];
  participants: ParticipantInfo[];
  events: GameEventItem[];
  // Catalog items only sent to GM
  catalog?: {
    itemTemplates: Array<CreateItemTemplateDto & { id: string }>;
    enemyTemplates: Array<CreateEnemyTemplateDto & { id: string }>;
  };
}

// ==========================================
// WebSocket Events Envelope
// ==========================================

export interface WsEventEnvelope<T = unknown> {
  eventId: number;
  stateVersion: number;
  type: string;
  occurredAt: string;
  payload: T;
}

// Standard Error Response
export interface ApiErrorResponse {
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
  requestId?: string;
}
