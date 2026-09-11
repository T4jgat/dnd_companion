import {
  IGameRepository,
  CharacterModel,
  EncounterEntityModel,
} from './repositories/IRepositories.js';
import { DiceService } from './DiceService.js';
import { PerformActionDto } from '@dnd/contracts';

export interface ActionResolutionResult {
  actionType: string;
  actorName: string;
  targetName?: string;
  totalRoll?: number;
  hit?: boolean;
  critical?: boolean;
  deltaHp?: number;
  newHp?: number;
  previousHp?: number;
  targetType?: 'CHARACTER' | 'ENCOUNTER_ENTITY';
  targetId?: string;
  description: string;
  changeSet: Record<string, unknown>;
  inverseSet: Record<string, unknown>;
}

export class CombatDomainService {
  constructor(private repo: IGameRepository) {}

  async resolveAction(dto: PerformActionDto, authorName: string): Promise<ActionResolutionResult> {
    // 1. Validate dice roll if present
    if (dto.roll) {
      DiceService.validateRoll(dto.roll.dieType, dto.roll.value, dto.roll.customMax);
    }

    // 2. Fetch actor info
    const actorChar = await this.repo.getCharacter(dto.actorEntityId);
    let actorEnemy: (EncounterEntityModel & { template: unknown }) | null = null;
    if (!actorChar) {
      const allEnemies = await this.repo.listEncounterEntities(dto.sessionId);
      actorEnemy = allEnemies.find((e) => e.id === dto.actorEntityId) ?? null;
    }
    const actorName = actorChar ? actorChar.name : actorEnemy ? actorEnemy.displayName : 'Неизвестный участник';
    if (!actorChar && !actorEnemy) throw new Error('Исполнитель действия не найден в сессии');
    if (actorChar && actorChar.campaignId !== (await this.repo.getSession(dto.sessionId))?.campaignId) {
      throw new Error('Исполнитель действия относится к другой кампании');
    }

    let modifier = 0;
    if (dto.modifierKeys.length > 0) {
      if (!actorChar) throw new Error('Модификаторы характеристик применимы только к персонажу');
      const stats = await this.repo.getCharacterStats(actorChar.id);
      for (const key of dto.modifierKeys) {
        const stat = stats.find((candidate) => candidate.key === key);
        if (!stat) throw new Error(`Неизвестный модификатор характеристики: ${key}`);
        modifier += stat.modifier;
      }
    }

    // 3. Fetch target info if specified
    let targetChar: CharacterModel | null = null;
    let targetEnemy: (EncounterEntityModel & { template: { armorClass: number; maxHp: number } }) | null = null;
    let targetName: string | undefined;

    if (dto.targetEntityId) {
      targetChar = await this.repo.getCharacter(dto.targetEntityId);
      if (!targetChar) {
        const allEnemies = await this.repo.listEncounterEntities(dto.sessionId);
        targetEnemy = allEnemies.find((e) => e.id === dto.targetEntityId) ?? null;
      }
      targetName = targetChar ? targetChar.name : targetEnemy ? targetEnemy.displayName : undefined;
    }

    switch (dto.actionType) {
      case 'ATTACK': {
        const rollValue = dto.roll?.value ?? 10;
        const total = rollValue + modifier;
        const targetAc = targetChar ? targetChar.armorClass : targetEnemy ? targetEnemy.template.armorClass : 10;
        const isNat20 = dto.roll?.dieType === 'D20' && rollValue === 20;
        const isNat1 = dto.roll?.dieType === 'D20' && rollValue === 1;

        const hit = isNat20 ? true : isNat1 ? false : total >= targetAc;
        const critText = isNat20 ? ' (Критическое попадание!)' : isNat1 ? ' (Критический промах!)' : '';
        const outcomeText = hit ? 'Попадание' : 'Промах';
        const targetStr = targetName ? ` по [${targetName}]` : '';

        const modifierText = modifier === 0 ? '' : ` ${modifier > 0 ? '+' : ''}${modifier}`;
        const description = `${authorName} (${actorName}): бросок атаки d20 = ${rollValue}${modifierText}, итог ${total} против КБ ${targetAc}${targetStr} -> ${outcomeText}${critText}`;

        return {
          actionType: 'ATTACK',
          actorName,
          targetName,
          totalRoll: total,
          hit,
          critical: isNat20,
          description,
          changeSet: { hit, totalRoll: total, targetAc },
          inverseSet: {}, // Attacks without damage don't mutate persistent HP
        };
      }

      case 'DAMAGE': {
        const amount = dto.amount ?? dto.roll?.value ?? 0;
        if (!dto.targetEntityId || (!targetChar && !targetEnemy)) {
          throw new Error('Для нанесения урона необходимо указать допустимую цель');
        }

        if (targetChar) {
          const prevHp = targetChar.currentHp;
          const newHp = Math.max(0, prevHp - amount);
          const newStatus = newHp === 0 ? 'UNCONSCIOUS' : targetChar.status;
          await this.repo.updateCharacter(targetChar.id, { currentHp: newHp, status: newStatus });

          const description = `${authorName}: урон ${amount} по [${targetChar.name}]. HP: ${prevHp} -> ${newHp}`;
          return {
            actionType: 'DAMAGE',
            actorName,
            targetName: targetChar.name,
            targetType: 'CHARACTER',
            targetId: targetChar.id,
            deltaHp: -amount,
            previousHp: prevHp,
            newHp,
            description,
            changeSet: { currentHp: newHp, status: newStatus },
            inverseSet: { targetType: 'CHARACTER', targetId: targetChar.id, currentHp: prevHp, status: targetChar.status },
          };
        } else if (targetEnemy) {
          const prevHp = targetEnemy.currentHp;
          const newHp = Math.max(0, prevHp - amount);
          const newStatus = newHp === 0 ? 'DEFEATED' : targetEnemy.status;
          await this.repo.updateEncounterEntity(targetEnemy.id, { currentHp: newHp, status: newStatus });

          const description = `${authorName}: урон ${amount} по [${targetEnemy.displayName}]. HP: ${prevHp} -> ${newHp}`;
          return {
            actionType: 'DAMAGE',
            actorName,
            targetName: targetEnemy.displayName,
            targetType: 'ENCOUNTER_ENTITY',
            targetId: targetEnemy.id,
            deltaHp: -amount,
            previousHp: prevHp,
            newHp,
            description,
            changeSet: { currentHp: newHp, status: newStatus },
            inverseSet: { targetType: 'ENCOUNTER_ENTITY', targetId: targetEnemy.id, currentHp: prevHp, status: targetEnemy.status },
          };
        }
        break;
      }

      case 'HEAL': {
        const amount = dto.amount ?? dto.roll?.value ?? 0;
        if (!dto.targetEntityId || (!targetChar && !targetEnemy)) {
          throw new Error('Для лечения необходимо указать допустимую цель');
        }

        if (targetChar) {
          const prevHp = targetChar.currentHp;
          const newHp = Math.min(targetChar.maxHp, prevHp + amount);
          const newStatus = targetChar.status === 'UNCONSCIOUS' && newHp > 0 ? 'ACTIVE' : targetChar.status;
          await this.repo.updateCharacter(targetChar.id, { currentHp: newHp, status: newStatus });

          const description = `${authorName}: лечение +${amount} для [${targetChar.name}]. HP: ${prevHp} -> ${newHp}`;
          return {
            actionType: 'HEAL',
            actorName,
            targetName: targetChar.name,
            targetType: 'CHARACTER',
            targetId: targetChar.id,
            deltaHp: amount,
            previousHp: prevHp,
            newHp,
            description,
            changeSet: { currentHp: newHp, status: newStatus },
            inverseSet: { targetType: 'CHARACTER', targetId: targetChar.id, currentHp: prevHp, status: targetChar.status },
          };
        } else if (targetEnemy) {
          const prevHp = targetEnemy.currentHp;
          const newHp = Math.min(targetEnemy.template.maxHp, prevHp + amount);
          const newStatus = targetEnemy.status === 'DEFEATED' && newHp > 0 ? 'ACTIVE' : targetEnemy.status;
          await this.repo.updateEncounterEntity(targetEnemy.id, { currentHp: newHp, status: newStatus });

          const description = `${authorName}: лечение +${amount} для [${targetEnemy.displayName}]. HP: ${prevHp} -> ${newHp}`;
          return {
            actionType: 'HEAL',
            actorName,
            targetName: targetEnemy.displayName,
            targetType: 'ENCOUNTER_ENTITY',
            targetId: targetEnemy.id,
            deltaHp: amount,
            previousHp: prevHp,
            newHp,
            description,
            changeSet: { currentHp: newHp, status: newStatus },
            inverseSet: { targetType: 'ENCOUNTER_ENTITY', targetId: targetEnemy.id, currentHp: prevHp, status: targetEnemy.status },
          };
        }
        break;
      }

      case 'ABILITY_CHECK':
      case 'SAVING_THROW': {
        const rollValue = dto.roll?.value ?? 10;
        const total = rollValue + modifier;
        const kind = dto.actionType === 'SAVING_THROW' ? 'Спасбросок' : 'Проверка характеристики';
        const description = `${authorName} (${actorName}): ${kind} ${dto.roll?.dieType ?? 'd20'} = ${rollValue}, итог ${total}`;
        return {
          actionType: dto.actionType,
          actorName,
          totalRoll: total,
          description,
          changeSet: { roll: rollValue, modifier, totalRoll: total },
          inverseSet: {},
        };
      }

      case 'MANUAL_ADJUSTMENT': {
        const reason = dto.reason ?? 'Ручная корректировка мастером';
        if (targetChar) {
          const prevHp = targetChar.currentHp;
          const newHp = dto.amount !== undefined ? Math.min(targetChar.maxHp, Math.max(0, dto.amount)) : prevHp;
          await this.repo.updateCharacter(targetChar.id, { currentHp: newHp });
          const description = `GM скорректировал HP [${targetChar.name}]: ${prevHp} -> ${newHp} (${reason})`;
          return {
            actionType: 'MANUAL_ADJUSTMENT',
            actorName: authorName,
            targetName: targetChar.name,
            targetType: 'CHARACTER',
            targetId: targetChar.id,
            previousHp: prevHp,
            newHp,
            description,
            changeSet: { currentHp: newHp },
            inverseSet: { targetType: 'CHARACTER', targetId: targetChar.id, currentHp: prevHp },
          };
        } else if (targetEnemy) {
          const prevHp = targetEnemy.currentHp;
          const newHp = dto.amount !== undefined ? Math.min(targetEnemy.template.maxHp, Math.max(0, dto.amount)) : prevHp;
          await this.repo.updateEncounterEntity(targetEnemy.id, { currentHp: newHp });
          const description = `GM скорректировал HP [${targetEnemy.displayName}]: ${prevHp} -> ${newHp} (${reason})`;
          return {
            actionType: 'MANUAL_ADJUSTMENT',
            actorName: authorName,
            targetName: targetEnemy.displayName,
            targetType: 'ENCOUNTER_ENTITY',
            targetId: targetEnemy.id,
            previousHp: prevHp,
            newHp,
            description,
            changeSet: { currentHp: newHp },
            inverseSet: { targetType: 'ENCOUNTER_ENTITY', targetId: targetEnemy.id, currentHp: prevHp },
          };
        }
        break;
      }
    }

    throw new Error(`Неподдерживаемый тип действия: ${dto.actionType}`);
  }
}
