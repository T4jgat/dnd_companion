import { IGameRepository, GameEventModel } from '../../domain/repositories/IRepositories.js';

export class UndoService {
  constructor(private repo: IGameRepository) {}

  async undoLatestAction(sessionId: string, gmName: string): Promise<{
    success: boolean;
    undoneEvent?: GameEventModel;
    description?: string;
  }> {
    return this.repo.runInTransaction(async (transaction) => {
      await transaction.lockSession(sessionId);
      return new UndoService(transaction).undoLatestActionTransactional(sessionId, gmName);
    });
  }

  private async undoLatestActionTransactional(sessionId: string, gmName: string): Promise<{
    success: boolean;
    undoneEvent?: GameEventModel;
    description?: string;
  }> {
    const latest = await this.repo.getLatestReversibleEvent(sessionId);
    if (!latest) {
      return { success: false, description: 'Нет обратимых действий для отмены' };
    }

    const inverse = latest.inverseSet;

    // 1. Compensating HP recovery for CHARACTER
    if (inverse.targetType === 'CHARACTER' && inverse.targetId && inverse.currentHp !== undefined) {
      await this.repo.updateCharacter(inverse.targetId as string, {
        currentHp: inverse.currentHp as number,
        status: (inverse.status as 'ACTIVE' | 'DOWN' | 'UNCONSCIOUS' | 'INACTIVE') ?? 'ACTIVE',
      });
    }

    // 2. Compensating HP recovery for ENCOUNTER_ENTITY
    if (inverse.targetType === 'ENCOUNTER_ENTITY' && inverse.targetId && inverse.currentHp !== undefined) {
      await this.repo.updateEncounterEntity(inverse.targetId as string, {
        currentHp: inverse.currentHp as number,
        status: (inverse.status as 'ACTIVE' | 'DEFEATED' | 'REMOVED') ?? 'ACTIVE',
      });
    }

    // 3. Compensating item grant revoke
    if (inverse.action === 'REVOKE_GRANTED' && inverse.instanceId) {
      const prevQty = (inverse.previousQuantity as number) ?? 0;
      if (inverse.isNewInstance || prevQty <= 0) {
        await this.repo.updateItemInstance(inverse.instanceId as string, {
          quantity: 0,
          status: 'REMOVED',
        });
      } else {
        await this.repo.updateItemInstance(inverse.instanceId as string, {
          quantity: prevQty,
          status: 'ACTIVE',
        });
      }
    }

    // 4. Compensating item consume restore
    if (inverse.action === 'RESTORE_CONSUMED_ITEM' && inverse.instanceId) {
      await this.repo.updateItemInstance(inverse.instanceId as string, {
        quantity: (inverse.restoredQuantity as number) ?? 1,
        status: 'ACTIVE',
      });
      if (inverse.characterId && inverse.previousHp !== undefined) {
        await this.repo.updateCharacter(inverse.characterId as string, {
          currentHp: inverse.previousHp as number,
        });
      }
    }

    if (inverse.action === 'EQUIP_ITEM' && inverse.instanceId) {
      await this.repo.updateItemInstance(inverse.instanceId as string, {
        equipped: Boolean(inverse.equipped),
      });
    }

    // 5. Mark original event as undone
    await this.repo.markEventUndone(latest.id);

    // 6. Advance state version
    const newVersion = await this.repo.advanceStateVersion(sessionId);

    // 7. Write UNDO event into audit log
    const undoDesc = `GM ${gmName} отменил действие: "${latest.description}"`;
    await this.repo.createEvent({
      sessionId,
      authorName: gmName,
      type: 'UNDO',
      description: undoDesc,
      changeSet: { undoneEventId: latest.id },
      inverseSet: {},
      reversible: false,
      stateVersion: newVersion,
    });

    return {
      success: true,
      undoneEvent: latest,
      description: undoDesc,
    };
  }
}
