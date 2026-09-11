import { Router, Request, Response } from 'express';
import { InventoryService, ConflictError, ItemUseError } from '../application/services/InventoryService.js';
import { IGameRepository } from '../domain/repositories/IRepositories.js';
import { SocketGateway } from '../gateways/SocketGateway.js';
import { requireAuth, requireGm } from '../middleware/auth.js';
import { ForbiddenError, PermissionService } from '../application/services/PermissionService.js';
import {
  CreateItemTemplateSchema,
  GrantItemSchema,
  UseItemSchema,
  EquipItemSchema,
  RevokeItemSchema,
  UpdateItemTemplateSchema,
} from '@dnd/contracts';

export function createItemRouter(
  inventoryService: InventoryService,
  repo: IGameRepository,
  socketGateway: SocketGateway
): Router {
  const router = Router();
  const permissionService = new PermissionService(repo);

  // GM: Create Item Template
  router.post('/items/templates', requireGm, async (req: Request, res: Response) => {
    try {
      const parsed = CreateItemTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_REQUEST',
          message: 'Некорректный шаблон предмета',
          fieldErrors: parsed.error.flatten().fieldErrors,
        });
        return;
      }
      if (parsed.data.campaignId !== req.user!.campaignId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нет доступа к этой кампании' });
        return;
      }
      const created = await repo.createItemTemplate({
        ...parsed.data,
        status: 'ACTIVE',
        tags: [],
        visibleInCatalog: true,
      });
      res.json({ success: true, itemTemplate: created });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка создания шаблона предмета';
      res.status(400).json({ code: 'TEMPLATE_CREATE_FAILED', message: msg });
    }
  });

  router.patch('/items/templates/:id', requireGm, async (req: Request, res: Response) => {
    try {
      const parsed = UpdateItemTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'Некорректное изменение шаблона предмета' });
        return;
      }
      const { sessionId, ...updates } = parsed.data;
      permissionService.assertSessionAccess(sessionId, req.user!.sessionId);
      const [template, session] = await Promise.all([repo.getItemTemplate(req.params.id), repo.getSession(sessionId)]);
      if (!template) { res.status(404).json({ code: 'TEMPLATE_NOT_FOUND', message: 'Шаблон предмета не найден' }); return; }
      if (!session || session.campaignId !== template.campaignId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Шаблон не относится к сессии' });
        return;
      }
      if (updates.stackable === false && updates.maxStack !== undefined && updates.maxStack !== 1) {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'Нестакаемый предмет должен иметь maxStack = 1' });
        return;
      }
      const updated = await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(sessionId);
        const next = await transaction.updateItemTemplate(template.id, updates);
        const stateVersion = await transaction.advanceStateVersion(sessionId);
        await transaction.createEvent({
          sessionId, authorName: req.user!.playerName, type: 'item.template_updated',
          description: `GM изменил шаблон предмета ${next.name}`,
          changeSet: { templateId: next.id, fields: Object.keys(updates) }, inverseSet: {}, reversible: false, stateVersion,
        });
        return next;
      });
      await socketGateway.broadcastStateUpdate(sessionId);
      res.json({ success: true, itemTemplate: updated });
    } catch (err: unknown) {
      res.status(err instanceof ForbiddenError ? 403 : 400).json({ code: err instanceof ForbiddenError ? 'ACTION_FORBIDDEN' : 'TEMPLATE_UPDATE_FAILED', message: err instanceof Error ? err.message : 'Ошибка изменения шаблона предмета' });
    }
  });

  // GM: Grant item instance to a character (AC-02, AC-03)
  router.post('/characters/:id/items/grant', requireGm, async (req: Request, res: Response) => {
    try {
      const parsed = GrantItemSchema.safeParse({
        characterId: req.params.id,
        ...req.body,
      });
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_REQUEST',
          message: 'Некорректные параметры выдачи предмета',
          fieldErrors: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const { characterId, templateId, quantity, sessionId } = parsed.data;
      permissionService.assertSessionAccess(sessionId, req.user!.sessionId);
      const char = await repo.getCharacter(characterId);
      if (!char) {
        res.status(404).json({ code: 'CHARACTER_NOT_FOUND', message: 'Персонаж не найден' });
        return;
      }

      const session = await repo.getSession(sessionId);
      if (!session || session.campaignId !== char.campaignId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Персонаж не относится к сессии' });
        return;
      }

      const result = await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(sessionId);
        const txInventory = new InventoryService(transaction);
        const granted = await txInventory.grantItem(characterId, templateId, quantity, req.user!.playerName, sessionId);
        const newVersion = await transaction.advanceStateVersion(sessionId);
        await transaction.createEvent({
          sessionId,
          authorName: req.user!.playerName,
          type: 'item.granted',
          description: granted.description,
          changeSet: { instanceId: granted.instance.id, quantity: granted.instance.quantity },
          inverseSet: granted.inverseSet,
          reversible: true,
          stateVersion: newVersion,
        });
        return granted;
      });
      await socketGateway.broadcastStateUpdate(sessionId);

      res.json({
        success: true,
        instance: result.instance,
        description: result.description,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка выдачи предмета';
      res.status(err instanceof ForbiddenError ? 403 : 400).json({ code: err instanceof ForbiddenError ? 'ACTION_FORBIDDEN' : 'GRANT_FAILED', message: msg });
    }
  });

  // Player / GM: Use item from inventory (AC-07)
  router.post('/items/use', requireAuth, async (req: Request, res: Response) => {
    try {
      const parsed = UseItemSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_REQUEST',
          message: 'Некорректный запрос использования предмета',
          fieldErrors: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const { instanceId, targetEntityId, sessionId, clientCommandId } = parsed.data;
      permissionService.assertSessionAccess(sessionId, req.user!.sessionId);
      permissionService.assertApproved(req.user!.approvalStatus);
      const instance = await repo.getItemInstance(instanceId);
      if (!instance) {
        res.status(404).json({ code: 'ITEM_NOT_FOUND', message: 'Экземпляр предмета не найден' });
        return;
      }
      const owner = await repo.getCharacter(instance.ownerCharacterId);
      const scopedSession = await repo.getSession(sessionId);
      if (!owner || !scopedSession || owner.campaignId !== scopedSession.campaignId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Предмет не относится к этой сессии' });
        return;
      }

      // If player, assert ownership
      if (req.user!.role === 'PLAYER') {
        if (!req.user!.characterId || instance.ownerCharacterId !== req.user!.characterId) {
          res.status(403).json({
            code: 'ACTION_FORBIDDEN',
            message: 'Вы можете использовать только предметы своего персонажа',
          });
          return;
        }
      }

      const response = await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(sessionId);
        const session = await transaction.getSession(sessionId);
        if (!session) throw new Error('Сессия не найдена');
        permissionService.assertSessionActiveForPlayer(session, req.user!.role);
        const existing = await transaction.getActionByCommandId(sessionId, clientCommandId);
        if (existing) return { idempotent: true, result: existing.result };

        // Always re-read and validate the instance/template inside the transaction.
        // This keeps every rejection before the conditional consume operation.
        const inventory = new InventoryService(transaction);
        const prepared = await inventory.prepareItemUse(instanceId);
        await new PermissionService(transaction).assertItemOwnership(
          prepared.instance.id,
          req.user!.characterId ?? '',
          req.user!.role
        );
        const targetId = targetEntityId ?? ((prepared.intent === 'HEAL' || prepared.intent === 'BUFF')
          ? prepared.instance.ownerCharacterId
          : undefined);
        if (prepared.intent === 'DAMAGE' && !targetId) {
          throw new ItemUseError('Для предмета с уроном необходимо выбрать цель', 'ITEM_TARGET_REQUIRED', 422);
        }
        const txPermission = new PermissionService(transaction);
        const target = prepared.intent === 'NONE'
          ? { kind: 'NONE' as const }
          : await txPermission.resolveTarget(session, targetId);
        await txPermission.assertTargetAllowed(
          session,
          target,
          prepared.intent,
          req.user!.role,
          req.user!.playerId
        );
        const used = await inventory.usePreparedItem(prepared, req.user!.playerName, sessionId, target);
        const newVersion = await transaction.advanceStateVersion(sessionId);
        const action = await transaction.createAction({
          sessionId,
          clientCommandId,
          actorEntityId: instance.ownerCharacterId,
          actionType: 'USE_ITEM',
          targetEntityId: targetId,
          result: used.changeSet,
        });
        const event = await transaction.createEvent({
          sessionId,
          gameActionId: action.id,
          authorName: req.user!.playerName,
          type: 'item.used',
          description: used.description,
          changeSet: used.changeSet,
          inverseSet: used.inverseSet,
          reversible: true,
          stateVersion: newVersion,
        });
        return {
          success: true, actionId: action.id, eventId: event.id, stateVersion: newVersion,
          description: used.description, ...used.changeSet,
        };
      });
      await socketGateway.broadcastStateUpdate(sessionId);
      res.json(response);
    } catch (err: unknown) {
      if (err instanceof ConflictError) {
        // AC-07: 409 ITEM_ALREADY_CONSUMED
        res.status(409).json({
          code: err.code,
          message: err.message,
        });
        return;
      }
      if (err instanceof ItemUseError) {
        res.status(err.status).json({ code: err.code, message: err.message });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Ошибка использования предмета';
      res.status(err instanceof ForbiddenError ? 403 : 400).json({ code: err instanceof ForbiddenError ? 'ACTION_FORBIDDEN' : 'USE_FAILED', message: msg });
    }
  });

  // Equip / Unequip
  router.patch('/items/instances/:id/equip', requireAuth, async (req: Request, res: Response) => {
    try {
      const parsed = EquipItemSchema.safeParse({
        instanceId: req.params.id,
        ...req.body,
      });
      if (!parsed.success) {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'Некорректные параметры' });
        return;
      }
      const { instanceId, equipped, sessionId } = parsed.data;
      permissionService.assertSessionAccess(sessionId, req.user!.sessionId);
      permissionService.assertApproved(req.user!.approvalStatus);
      const existing = await repo.getItemInstance(instanceId);
      if (!existing) {
        res.status(404).json({ code: 'ITEM_NOT_FOUND', message: 'Предмет не найден' });
        return;
      }
      const owner = await repo.getCharacter(existing.ownerCharacterId);
      const scopedSession = await repo.getSession(sessionId);
      if (!owner || !scopedSession || owner.campaignId !== scopedSession.campaignId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Предмет не относится к этой сессии' });
        return;
      }
      if (req.user!.role === 'PLAYER' && existing.ownerCharacterId !== req.user!.characterId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Нельзя экипировать чужой предмет' });
        return;
      }
      const updated = await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(sessionId);
        const result = await new InventoryService(transaction).equipItem(instanceId, equipped);
        const stateVersion = await transaction.advanceStateVersion(sessionId);
        await transaction.createEvent({
          sessionId,
          authorName: req.user!.playerName,
          type: equipped ? 'item.equipped' : 'item.unequipped',
          description: `${req.user!.playerName} ${equipped ? 'экипировал' : 'снял'} предмет`,
          changeSet: { instanceId, equipped },
          inverseSet: { action: 'EQUIP_ITEM', instanceId, equipped: !equipped },
          reversible: true,
          stateVersion,
        });
        return result;
      });
      await socketGateway.broadcastStateUpdate(sessionId);

      res.json({ success: true, instance: updated });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка экипировки предмета';
      res.status(err instanceof ForbiddenError ? 403 : 400).json({ code: err instanceof ForbiddenError ? 'ACTION_FORBIDDEN' : 'EQUIP_FAILED', message: msg });
    }
  });

  router.post('/items/revoke', requireGm, async (req: Request, res: Response) => {
    try {
      const parsed = RevokeItemSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'Некорректные параметры изъятия' });
        return;
      }
      const { sessionId, instanceId, quantity } = parsed.data;
      permissionService.assertSessionAccess(sessionId, req.user!.sessionId);
      const existing = await repo.getItemInstance(instanceId);
      const owner = existing ? await repo.getCharacter(existing.ownerCharacterId) : null;
      const scopedSession = await repo.getSession(sessionId);
      if (!existing || !owner || !scopedSession || owner.campaignId !== scopedSession.campaignId) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: 'Предмет не относится к этой сессии' });
        return;
      }
      const updated = await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(sessionId);
        const result = await new InventoryService(transaction).revokeItem(instanceId, quantity);
        const stateVersion = await transaction.advanceStateVersion(sessionId);
        await transaction.createEvent({
          sessionId,
          authorName: req.user!.playerName,
          type: 'item.revoked',
          description: 'GM изъял предмет из инвентаря',
          changeSet: { instanceId, quantity: result.quantity, status: result.status },
          inverseSet: {},
          reversible: false,
          stateVersion,
        });
        return result;
      });
      await socketGateway.broadcastStateUpdate(sessionId);
      res.json({ success: true, instance: updated });
    } catch (err: unknown) {
      res.status(err instanceof ForbiddenError ? 403 : 400).json({
        code: err instanceof ForbiddenError ? 'ACTION_FORBIDDEN' : 'REVOKE_FAILED',
        message: err instanceof Error ? err.message : 'Ошибка изъятия',
      });
    }
  });

  return router;
}
