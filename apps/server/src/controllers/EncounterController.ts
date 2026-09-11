import { Router, Request, Response } from 'express';
import { IGameRepository } from '../domain/repositories/IRepositories.js';
import { SocketGateway } from '../gateways/SocketGateway.js';
import { requireGm } from '../middleware/auth.js';
import { CreateEnemyTemplateSchema, SpawnEnemySchema, UpdateEncounterEntitySchema } from '@dnd/contracts';

export function createEncounterRouter(
  repo: IGameRepository,
  socketGateway: SocketGateway
): Router {
  const router = Router();

  // GM: Create Enemy/Boss template
  router.post('/enemies/templates', requireGm, async (req: Request, res: Response) => {
    try {
      const parsed = CreateEnemyTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_REQUEST',
          message: 'Некорректный шаблон противника',
          fieldErrors: parsed.error.flatten().fieldErrors,
        });
        return;
      }
      if (parsed.data.campaignId !== req.user!.campaignId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нет доступа к этой кампании' });
        return;
      }
      const created = await repo.createEnemyTemplate({
        ...parsed.data,
        status: 'ACTIVE',
        stats: {},
        attacks: [],
      });
      res.json({ success: true, enemyTemplate: created });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка создания противника';
      res.status(400).json({ code: 'ENEMY_TEMPLATE_FAILED', message: msg });
    }
  });

  // GM: Spawn Enemy into current session scene
  router.post('/encounter/spawn', requireGm, async (req: Request, res: Response) => {
    try {
      const parsed = SpawnEnemySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_REQUEST',
          message: 'Некорректные параметры добавления врага',
          fieldErrors: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const { sessionId, templateId, displayName, hpVisibilityMode } = parsed.data;
      if (sessionId !== req.user!.sessionId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нет доступа к этой сессии' });
        return;
      }
      const session = await repo.getSession(sessionId);
      const template = await repo.getEnemyTemplate(templateId);
      if (!template || !session || template.campaignId !== session.campaignId) {
        res.status(404).json({ code: 'TEMPLATE_NOT_FOUND', message: 'Шаблон противника не найден' });
        return;
      }

      const entity = await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(sessionId);
        const existingInSession = await transaction.listEncounterEntities(sessionId);
        const sameTemplateCount = existingInSession.filter((e) => e.templateId === templateId).length;
        const finalName = displayName || (sameTemplateCount > 0 ? `${template.name} #${sameTemplateCount + 1}` : template.name);
        const created = await transaction.createEncounterEntity({
          sessionId,
          templateId,
          displayName: finalName,
          currentHp: template.maxHp,
          temporaryHp: 0,
          initiative: 10,
          hpVisibilityMode: hpVisibilityMode || 'BAR_ONLY',
          status: 'ACTIVE',
        });
        const newVersion = await transaction.advanceStateVersion(sessionId);
        await transaction.createEvent({
          sessionId,
          authorName: req.user!.playerName,
          type: 'enemy.spawned',
          description: `GM добавил в сцену [${finalName}]`,
          changeSet: { entityId: created.id, displayName: finalName },
          inverseSet: {},
          reversible: false,
          stateVersion: newVersion,
        });
        return created;
      });

      await socketGateway.broadcastStateUpdate(sessionId);

      res.json({ success: true, entity });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка спавна противника';
      res.status(400).json({ code: 'SPAWN_FAILED', message: msg });
    }
  });

  // GM: Update enemy (e.g. change HP visibility mode or name)
  router.patch('/encounter/:id', requireGm, async (req: Request, res: Response) => {
    try {
      const parsed = UpdateEncounterEntitySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'Некорректные параметры обновления' });
        return;
      }
      const { hpVisibilityMode, displayName } = parsed.data;
      const entity = await repo.getEncounterEntity(req.params.id);
      if (!entity) {
        res.status(404).json({ code: 'ENTITY_NOT_FOUND', message: 'Противник не найден' });
        return;
      }
      if (entity.sessionId !== req.user!.sessionId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нет доступа к этой сессии' });
        return;
      }
      const updated = await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(entity.sessionId);
        const result = await transaction.updateEncounterEntity(entity.id, {
          ...(hpVisibilityMode ? { hpVisibilityMode } : {}),
          ...(displayName ? { displayName } : {}),
        });
        const stateVersion = await transaction.advanceStateVersion(entity.sessionId);
        await transaction.createEvent({
          sessionId: entity.sessionId,
          authorName: req.user!.playerName,
          type: 'enemy.updated',
          description: 'GM изменил параметры существа',
          changeSet: parsed.data,
          inverseSet: { hpVisibilityMode: entity.hpVisibilityMode, displayName: entity.displayName },
          reversible: false,
          stateVersion,
        });
        return result;
      });

      await socketGateway.broadcastStateUpdate(entity.sessionId);

      res.json({ success: true, entity: updated });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка обновления противника';
      res.status(400).json({ code: 'UPDATE_FAILED', message: msg });
    }
  });

  // GM: Remove enemy from encounter scene
  router.delete('/encounter/:id', requireGm, async (req: Request, res: Response) => {
    try {
      const entity = await repo.getEncounterEntity(req.params.id);
      if (!entity) {
        res.status(404).json({ code: 'ENTITY_NOT_FOUND', message: 'Противник не найден' });
        return;
      }
      if (entity.sessionId !== req.user!.sessionId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нет доступа к этой сессии' });
        return;
      }
      await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(entity.sessionId);
        await transaction.updateEncounterEntity(entity.id, { status: 'REMOVED' });
        const newVersion = await transaction.advanceStateVersion(entity.sessionId);
        await transaction.createEvent({
          sessionId: entity.sessionId,
          authorName: req.user!.playerName,
          type: 'enemy.removed',
          description: `GM удалил [${entity.displayName}] из сцены`,
          changeSet: { entityId: entity.id, status: 'REMOVED' },
          inverseSet: {},
          reversible: false,
          stateVersion: newVersion,
        });
      });

      await socketGateway.broadcastStateUpdate(entity.sessionId);

      res.json({ success: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка удаления противника';
      res.status(400).json({ code: 'REMOVE_FAILED', message: msg });
    }
  });

  return router;
}
