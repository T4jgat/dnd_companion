import { Router, Request, Response } from 'express';
import { CombatDomainService } from '../domain/CombatDomainService.js';
import { DiceService, RollOutOfRangeError } from '../domain/DiceService.js';
import { IGameRepository } from '../domain/repositories/IRepositories.js';
import { SocketGateway } from '../gateways/SocketGateway.js';
import { ForbiddenError, PermissionService, SessionPausedError } from '../application/services/PermissionService.js';
import { requireAuth } from '../middleware/auth.js';
import { PerformActionSchema } from '@dnd/contracts';

export function createActionRouter(
  combatService: CombatDomainService,
  repo: IGameRepository,
  socketGateway: SocketGateway,
  permissionService: PermissionService
): Router {
  const router = Router();

  router.post('/actions', requireAuth, async (req: Request, res: Response) => {
    try {
      const parsed = PerformActionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'INVALID_REQUEST',
          message: 'Некорректный формат команды действия',
          fieldErrors: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const dto = parsed.data;

      // Reject malformed physical rolls deterministically before target policy.
      // The domain service repeats this validation inside the transaction.
      if (dto.roll) {
        DiceService.validateRoll(dto.roll.dieType, dto.roll.value, dto.roll.customMax);
      }

      permissionService.assertSessionAccess(dto.sessionId, req.user!.sessionId);
      permissionService.assertApproved(req.user!.approvalStatus);

      const response = await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(dto.sessionId);
        const session = await transaction.getSession(dto.sessionId);
        if (!session) throw new Error('SESSION_NOT_FOUND');
        permissionService.assertSessionActiveForPlayer(session, req.user!.role);

        if (req.user!.role === 'PLAYER' && dto.actionType === 'MANUAL_ADJUSTMENT') {
          throw new ForbiddenError('Ручная корректировка доступна только мастеру');
        }
        const txPermission = new PermissionService(transaction);
        await txPermission.assertActorAllowed(
          session,
          dto.actorEntityId,
          req.user!.playerId,
          req.user!.role,
          req.user!.characterId
        );
        const target = await txPermission.resolveTarget(session, dto.targetEntityId);
        const targetIntent = dto.actionType === 'ATTACK' || dto.actionType === 'DAMAGE' || dto.actionType === 'HEAL'
          ? dto.actionType
          : 'NONE';
        await txPermission.assertTargetAllowed(
          session,
          target,
          targetIntent,
          req.user!.role,
          req.user!.playerId
        );

        const existingAction = await transaction.getActionByCommandId(dto.sessionId, dto.clientCommandId);
        if (existingAction) {
          return {
            idempotent: true,
            actionId: existingAction.id,
            result: existingAction.result,
            stateVersion: session.stateVersion,
          };
        }

        const resolution = await new CombatDomainService(transaction).resolveAction(dto, req.user!.playerName);
        const newVersion = await transaction.advanceStateVersion(dto.sessionId);
        const action = await transaction.createAction({
        sessionId: dto.sessionId,
        clientCommandId: dto.clientCommandId,
        actorEntityId: dto.actorEntityId,
        actionType: dto.actionType,
        targetEntityId: dto.targetEntityId,
        roll: dto.roll ? { dieType: dto.roll.dieType, value: dto.roll.value } : undefined,
        modifierKeys: dto.modifierKeys,
        result: resolution as unknown as Record<string, unknown>,
      });

      const isReversible = ['DAMAGE', 'HEAL', 'MANUAL_ADJUSTMENT'].includes(dto.actionType);

        await transaction.createEvent({
        sessionId: dto.sessionId,
        gameActionId: action.id,
        authorName: req.user!.playerName,
        type: `action.${dto.actionType.toLowerCase()}`,
        description: resolution.description,
        changeSet: resolution.changeSet,
        inverseSet: resolution.inverseSet,
        reversible: isReversible,
        stateVersion: newVersion,
        });
        return { success: true, actionId: action.id, stateVersion: newVersion, result: resolution };
      });

      await socketGateway.broadcastStateUpdate(dto.sessionId);
      res.json(response);
    } catch (err: unknown) {
      if (err instanceof RollOutOfRangeError) {
        // AC-04: roll out of range returns 422
        res.status(422).json({
          code: 'ROLL_OUT_OF_RANGE',
          message: err.message,
        });
        return;
      }
      if (err instanceof ForbiddenError) {
        res.status(403).json({ code: 'ACTION_FORBIDDEN', message: err.message });
        return;
      }
      if (err instanceof SessionPausedError) {
        res.status(409).json({ code: 'SESSION_NOT_ACTIVE', message: err.message });
        return;
      }
      if (err instanceof Error && err.message === 'SESSION_NOT_FOUND') {
        res.status(404).json({ code: 'SESSION_NOT_FOUND', message: 'Сессия не найдена' });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Ошибка выполнения действия';
      res.status(400).json({
        code: 'ACTION_FAILED',
        message: msg,
      });
    }
  });

  return router;
}
