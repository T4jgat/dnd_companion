import { IGameRepository, ItemInstanceModel } from '../../domain/repositories/IRepositories.js';
import { DiceService } from '../../domain/DiceService.js';

export class ConflictError extends Error {
  constructor(message: string, public code: string = 'CONFLICT') {
    super(message);
    this.name = 'ConflictError';
  }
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

  async useItem(
    instanceId: string,
    authorName: string,
    sessionId: string,
    targetEntityId?: string
  ): Promise<{
    description: string;
    changeSet: Record<string, unknown>;
    inverseSet: Record<string, unknown>;
  }> {
    const beforeConsume = await this.repo.getItemInstance(instanceId);
    if (!beforeConsume) throw new Error('Экземпляр предмета не найден');
    if (beforeConsume.status !== 'ACTIVE') {
      throw new ConflictError('Предмет уже израсходован другим действием', 'ITEM_ALREADY_CONSUMED');
    }
    const template = await this.repo.getItemTemplate(beforeConsume.templateId);
    if (!template) throw new Error('Шаблон предмета не найден');
    if (template.status !== 'ACTIVE' || !template.consumable) {
      throw new Error('Этот предмет нельзя расходовать');
    }

    // Atomic consume check (AC-07)
    const consumeRes = await this.repo.consumeItemAtomic(instanceId);
    if (!consumeRes.success) {
      if (consumeRes.error === 'ITEM_ALREADY_CONSUMED') {
        throw new ConflictError('Предмет уже израсходован другим действием', 'ITEM_ALREADY_CONSUMED');
      }
      throw new Error(`Ошибка расхода предмета: ${consumeRes.error}`);
    }

    const instance = consumeRes.instance!;
    const targetChar = targetEntityId
      ? await this.repo.getCharacter(targetEntityId)
      : await this.repo.getCharacter(instance.ownerCharacterId);
    const targetEnemy = targetEntityId && !targetChar ? await this.repo.getEncounterEntity(targetEntityId) : null;

    let effectText = '';
    const inverseEffects: Record<string, unknown> = {};

    // 2. Apply item effect if any
    if (template.effect && template.effect.effectType === 'HEAL' && targetChar) {
      const prevHp = targetChar.currentHp;
      let healAmount = template.effect.flatAmount || 0;
      if (template.effect.amountDice) {
        healAmount += DiceService.evaluateDiceString(template.effect.amountDice);
      }
      const newHp = Math.min(targetChar.maxHp, prevHp + healAmount);
      await this.repo.updateCharacter(targetChar.id, { currentHp: newHp });

      effectText = ` (восстановлено +${healAmount} HP: ${prevHp} -> ${newHp})`;
      inverseEffects.characterId = targetChar.id;
      inverseEffects.previousHp = prevHp;
    } else if (template.effect && template.effect.effectType === 'DAMAGE' && (targetChar || targetEnemy)) {
      let damageAmount = template.effect.flatAmount || 0;
      if (template.effect.amountDice) damageAmount += DiceService.evaluateDiceString(template.effect.amountDice);
      if (targetChar) {
        const prevHp = targetChar.currentHp;
        const newHp = Math.max(0, prevHp - damageAmount);
        await this.repo.updateCharacter(targetChar.id, {
          currentHp: newHp,
          status: newHp === 0 ? 'UNCONSCIOUS' : targetChar.status,
        });
        effectText = ` (нанесено ${damageAmount} урона)`;
        inverseEffects.targetType = 'CHARACTER';
        inverseEffects.targetId = targetChar.id;
        inverseEffects.currentHp = prevHp;
        inverseEffects.status = targetChar.status;
      } else if (targetEnemy) {
        const prevHp = targetEnemy.currentHp;
        const newHp = Math.max(0, prevHp - damageAmount);
        await this.repo.updateEncounterEntity(targetEnemy.id, {
          currentHp: newHp,
          status: newHp === 0 ? 'DEFEATED' : targetEnemy.status,
        });
        effectText = ` (нанесено ${damageAmount} урона)`;
        inverseEffects.targetType = 'ENCOUNTER_ENTITY';
        inverseEffects.targetId = targetEnemy.id;
        inverseEffects.currentHp = prevHp;
        inverseEffects.status = targetEnemy.status;
      }
    } else if (!['NONE', 'BUFF'].includes(template.effect.effectType)) {
      throw new Error('Для эффекта предмета требуется допустимая цель');
    }

    const description = `${authorName} использовал [${template.name}]${effectText}`;

    const changeSet = {
      instanceId: instance.id,
      remainingQuantity: instance.quantity,
      status: instance.status,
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
