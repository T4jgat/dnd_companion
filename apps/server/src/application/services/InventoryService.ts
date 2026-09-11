import { IGameRepository, ItemInstanceModel } from '../../domain/repositories/IRepositories.js';
import { DiceService } from '../../domain/DiceService.js';
import { EffectIntent, ResolvedTarget } from './PermissionService.js';

export class ConflictError extends Error {
  constructor(message: string, public code: string = 'CONFLICT') {
    super(message);
    this.name = 'ConflictError';
  }
}

export class ItemUseError extends Error {
  constructor(message: string, public code: string, public status: 404 | 409 | 422 = 422) {
    super(message);
    this.name = 'ItemUseError';
  }
}

export interface PreparedItemUse {
  instance: ItemInstanceModel;
  template: { id: string; name: string; effect: unknown };
  intent: Exclude<EffectIntent, 'ATTACK'>;
  flatAmount: number;
  amountDice?: string;
}

function normalizeEffect(effect: unknown): Pick<PreparedItemUse, 'intent' | 'flatAmount' | 'amountDice'> {
  if (!effect || typeof effect !== 'object') {
    throw new ItemUseError('Эффект шаблона предмета повреждён', 'ITEM_TEMPLATE_INVALID', 409);
  }
  const value = effect as Record<string, unknown>;
  const intent = value.effectType;
  if (intent !== 'HEAL' && intent !== 'DAMAGE' && intent !== 'BUFF' && intent !== 'NONE') {
    throw new ItemUseError('Тип эффекта шаблона предмета некорректен', 'ITEM_TEMPLATE_INVALID', 409);
  }
  const flatAmount = value.flatAmount ?? 0;
  if (typeof flatAmount !== 'number' || !Number.isFinite(flatAmount) || flatAmount < 0 || !Number.isInteger(flatAmount)) {
    throw new ItemUseError('Числовое значение эффекта предмета некорректно', 'ITEM_TEMPLATE_INVALID', 409);
  }
  const amountDice = value.amountDice;
  if (amountDice !== undefined && (typeof amountDice !== 'string' || !/^(?:\d+|\d+d[1-9]\d*(?:[+-]\d+)?)$/i.test(amountDice.trim()))) {
    throw new ItemUseError('Формула эффекта предмета некорректна', 'ITEM_TEMPLATE_INVALID', 409);
  }
  return { intent, flatAmount, amountDice: amountDice as string | undefined };
}

export class InventoryService {
  constructor(private repo: IGameRepository) {}

  async grantItem(
    characterId: string,
    templateId: string,
    quantity: number,
    authorName: string,
    sessionId: string
  ): Promise<{ instance: ItemInstanceModel; description: string; inverseSet: Record<string, unknown> }> {
    const template = await this.repo.getItemTemplate(templateId);
    if (!template) throw new Error('Шаблон предмета не найден');
    if (template.status !== 'ACTIVE') throw new Error('Шаблон предмета неактивен');
    if (!template.stackable && quantity !== 1) throw new Error('Нештабелируемый предмет можно выдавать только по одному');
    if (quantity > template.maxStack) throw new Error(`Количество превышает максимум стака (${template.maxStack})`);

    const character = await this.repo.getCharacter(characterId);
    if (!character) throw new Error('Персонаж не найден');
    if (template.campaignId !== character.campaignId) throw new Error('Предмет и персонаж относятся к разным кампаниям');

    // Check if stackable existing item exists
    const existing = await this.repo.listItemInstancesByCharacter(characterId);
    const stack = existing.find((i) => i.templateId === templateId && template.stackable);

    let instance: ItemInstanceModel;
    let prevQty = 0;

    if (stack) {
      prevQty = stack.quantity;
      const newQty = stack.quantity + quantity;
      if (newQty > template.maxStack) throw new Error(`Количество превышает максимум стака (${template.maxStack})`);
      instance = await this.repo.updateItemInstance(stack.id, { quantity: newQty });
    } else {
      instance = await this.repo.createItemInstance({
        templateId,
        ownerCharacterId: characterId,
        quantity,
        equipped: false,
        status: 'ACTIVE',
      });
    }

    const description = `GM выдал [${template.name} x${quantity}] персонажу [${character.name}]`;
    const inverseSet = {
      action: 'REVOKE_GRANTED',
      instanceId: instance.id,
      previousQuantity: prevQty,
      isNewInstance: !stack,
      sessionId,
    };

    return { instance, description, inverseSet };
  }

  async prepareItemUse(instanceId: string): Promise<PreparedItemUse> {
    const instance = await this.repo.getItemInstance(instanceId);
    if (!instance) throw new ItemUseError('Экземпляр предмета не найден', 'ITEM_NOT_FOUND', 404);
    if (instance.status !== 'ACTIVE' || instance.quantity <= 0) {
      throw new ConflictError('Предмет уже израсходован другим действием', 'ITEM_ALREADY_CONSUMED');
    }
    const template = await this.repo.getItemTemplate(instance.templateId);
    if (!template) throw new ItemUseError('Шаблон предмета не найден', 'ITEM_TEMPLATE_NOT_FOUND', 404);
    if (template.status !== 'ACTIVE' || !template.consumable) {
      throw new ItemUseError('Этот предмет нельзя расходовать', 'ITEM_TARGET_NOT_ALLOWED', 422);
    }
    return { instance, template, ...normalizeEffect(template.effect) };
  }

  async usePreparedItem(
    prepared: PreparedItemUse,
    authorName: string,
    sessionId: string,
    target: ResolvedTarget
  ): Promise<{
    description: string;
    changeSet: Record<string, unknown>;
    inverseSet: Record<string, unknown>;
  }> {
    const rolledAmount = prepared.amountDice ? DiceService.evaluateDiceString(prepared.amountDice) : 0;
    const amount = prepared.flatAmount + rolledAmount;
    const consumeRes = await this.repo.consumeItemAtomic(prepared.instance.id);
    if (!consumeRes.success) {
      if (consumeRes.error === 'ITEM_ALREADY_CONSUMED') {
        throw new ConflictError('Предмет уже израсходован другим действием', 'ITEM_ALREADY_CONSUMED');
      }
      throw new Error(`Ошибка расхода предмета: ${consumeRes.error}`);
    }

    const instance = consumeRes.instance!;

    let effectText = '';
    const inverseEffects: Record<string, unknown> = {};
    let hpDelta = 0;
    let targetType: 'CHARACTER' | 'ENCOUNTER_ENTITY' | 'NONE' = 'NONE';
    let targetId: string | undefined;

    if (prepared.intent === 'HEAL' && target.kind === 'CHARACTER') {
      const targetChar = target.entity;
      const prevHp = targetChar.currentHp;
      const newHp = Math.min(targetChar.maxHp, prevHp + amount);
      const newStatus = targetChar.status === 'UNCONSCIOUS' && newHp > 0 ? 'ACTIVE' : targetChar.status;
      await this.repo.updateCharacter(targetChar.id, { currentHp: newHp, status: newStatus });

      hpDelta = newHp - prevHp;
      targetType = 'CHARACTER'; targetId = targetChar.id;
      effectText = ` (восстановлено +${hpDelta} HP: ${prevHp} -> ${newHp})`;
      inverseEffects.targetType = targetType; inverseEffects.targetId = targetId;
      inverseEffects.currentHp = prevHp; inverseEffects.status = targetChar.status;
    } else if (prepared.intent === 'DAMAGE' && target.kind !== 'NONE') {
      if (target.kind === 'CHARACTER') {
        const targetChar = target.entity;
        const prevHp = targetChar.currentHp;
        const newHp = Math.max(0, prevHp - amount);
        await this.repo.updateCharacter(targetChar.id, {
          currentHp: newHp,
          status: newHp === 0 ? 'UNCONSCIOUS' : targetChar.status,
        });
        hpDelta = newHp - prevHp; targetType = 'CHARACTER'; targetId = targetChar.id;
        effectText = ` (нанесено ${-hpDelta} урона)`;
        inverseEffects.targetType = targetType;
        inverseEffects.targetId = targetChar.id;
        inverseEffects.currentHp = prevHp;
        inverseEffects.status = targetChar.status;
      } else {
        const targetEnemy = target.entity;
        const prevHp = targetEnemy.currentHp;
        const newHp = Math.max(0, prevHp - amount);
        await this.repo.updateEncounterEntity(targetEnemy.id, {
          currentHp: newHp,
          status: newHp === 0 ? 'DEFEATED' : targetEnemy.status,
        });
        hpDelta = newHp - prevHp; targetType = 'ENCOUNTER_ENTITY'; targetId = targetEnemy.id;
        effectText = ` (нанесено ${-hpDelta} урона)`;
        inverseEffects.targetType = targetType;
        inverseEffects.targetId = targetEnemy.id;
        inverseEffects.currentHp = prevHp;
        inverseEffects.status = targetEnemy.status;
      }
    } else if (prepared.intent === 'BUFF') {
      if (target.kind !== 'NONE') { targetType = target.kind; targetId = target.entity.id; }
      effectText = ' (эффект усиления применён)';
    } else if (prepared.intent === 'DAMAGE' || prepared.intent === 'HEAL') {
      throw new ItemUseError('Для эффекта предмета требуется допустимая цель', 'ITEM_TARGET_NOT_ALLOWED', 422);
    }

    const description = `${authorName} использовал [${prepared.template.name}]${effectText}`;

    const changeSet = {
      instanceId: instance.id,
      remainingQuantity: instance.quantity,
      status: instance.status,
      effectType: prepared.intent,
      targetType,
      targetId,
      hpDelta,
    };

    const inverseSet = {
      action: 'RESTORE_CONSUMED_ITEM',
      instanceId: instance.id,
      restoredQuantity: instance.quantity + 1,
      ...inverseEffects,
      sessionId,
    };

    return { description, changeSet, inverseSet };
  }

  async equipItem(instanceId: string, equipped: boolean): Promise<ItemInstanceModel> {
    const instance = await this.repo.getItemInstance(instanceId);
    if (!instance || instance.status !== 'ACTIVE') throw new Error('Активный предмет не найден');
    const template = await this.repo.getItemTemplate(instance.templateId);
    if (!template?.equippable || template.status !== 'ACTIVE') throw new Error('Этот предмет нельзя экипировать');
    return this.repo.updateItemInstance(instanceId, { equipped });
  }

  async revokeItem(instanceId: string, quantity?: number): Promise<ItemInstanceModel> {
    const instance = await this.repo.getItemInstance(instanceId);
    if (!instance || instance.status !== 'ACTIVE') throw new Error('Активный предмет не найден');
    const remove = quantity ?? instance.quantity;
    if (remove > instance.quantity) throw new Error('Нельзя изъять больше имеющегося количества');
    const nextQuantity = instance.quantity - remove;
    return this.repo.updateItemInstance(instanceId, {
      quantity: nextQuantity,
      status: nextQuantity === 0 ? 'REMOVED' : 'ACTIVE',
      equipped: nextQuantity === 0 ? false : instance.equipped,
    });
  }
}
