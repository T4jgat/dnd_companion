import { Request, Response, Router } from 'express';
import { CreateCharacterSchema, UpdateCharacterSchema, UpdateCharacterStatsSchema } from '@dnd/contracts';
import { IGameRepository } from '../domain/repositories/IRepositories.js';
import { SocketGateway } from '../gateways/SocketGateway.js';
import { requireGm } from '../middleware/auth.js';
import { ForbiddenError, PermissionService } from '../application/services/PermissionService.js';

export function createCharacterRouter(repo: IGameRepository, socketGateway: SocketGateway): Router {
  const router = Router();
  const permissions = new PermissionService(repo);

  router.post('/sessions/:id/characters', requireGm, async (req: Request, res: Response) => {
    try {
      const parsed = CreateCharacterSchema.safeParse({ ...req.body, sessionId: req.params.id });
      if (!parsed.success) {
        res.status(400).json({ code: 'INVALID_REQUEST', message: 'Некорректный персонаж', fieldErrors: parsed.error.flatten().fieldErrors });
        return;
      }
      const dto = parsed.data;
      permissions.assertSessionAccess(dto.sessionId, req.user!.sessionId);
      const session = await repo.getSession(dto.sessionId);
      if (!session) { res.status(404).json({ code: 'SESSION_NOT_FOUND', message: 'Сессия не найдена' }); return; }

      const character = await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(dto.sessionId);
        const created = await transaction.createCharacter({
          campaignId: session.campaignId,
          name: dto.name,
          avatar: dto.avatar,
          currentHp: dto.currentHp,
          maxHp: dto.maxHp,
          temporaryHp: dto.temporaryHp,
          armorClass: dto.armorClass,
          level: dto.level,
          initiative: dto.initiative,
          status: dto.status,
          notes: dto.notes,
          ownerPlayerId: null,
        });
        const definitions = await transaction.listStatDefinitions(session.campaignId);
        const supplied = new Map(dto.stats.map((stat) => [stat.key.toUpperCase(), stat]));
        if (supplied.size !== dto.stats.length || [...supplied.keys()].some((key) => !definitions.some((definition) => definition.key === key))) {
          throw new Error('Передана неизвестная или повторяющаяся характеристика');
        }
        for (const definition of definitions) {
          const stat = supplied.get(definition.key) ?? { value: 10, modifier: 0 };
          await transaction.setCharacterStat({ characterId: created.id, definitionId: definition.id, value: stat.value, modifier: stat.modifier });
        }
        const stateVersion = await transaction.advanceStateVersion(dto.sessionId);
        await transaction.createEvent({
          sessionId: dto.sessionId, authorName: req.user!.playerName, type: 'character.created',
          description: `GM создал персонажа ${created.name}`,
          changeSet: { characterId: created.id }, inverseSet: {}, reversible: false, stateVersion,
        });
        return created;
      });
      await socketGateway.broadcastStateUpdate(dto.sessionId);
      res.status(201).json({ success: true, character });
    } catch (error: unknown) {
      res.status(error instanceof ForbiddenError ? 403 : 400).json({ code: error instanceof ForbiddenError ? 'ACTION_FORBIDDEN' : 'CHARACTER_CREATE_FAILED', message: error instanceof Error ? error.message : 'Ошибка создания персонажа' });
    }
  });

  router.patch('/characters/:id', requireGm, async (req: Request, res: Response) => {
    try {
      const parsed = UpdateCharacterSchema.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ code: 'INVALID_REQUEST', message: 'Некорректное изменение персонажа' }); return; }
      const dto = parsed.data;
      permissions.assertSessionAccess(dto.sessionId, req.user!.sessionId);
      const existing = await repo.getCharacter(req.params.id);
      const session = await repo.getSession(dto.sessionId);
      if (!existing) { res.status(404).json({ code: 'CHARACTER_NOT_FOUND', message: 'Персонаж не найден' }); return; }
      if (!session || session.campaignId !== existing.campaignId) throw new ForbiddenError('Персонаж не относится к сессии');
      const maxHp = dto.maxHp ?? existing.maxHp;
      if ((dto.currentHp ?? existing.currentHp) > maxHp) throw new Error('Текущий HP не может превышать максимум');

      const updated = await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(dto.sessionId);
        const { sessionId: _sessionId, ...updates } = dto;
        const next = await transaction.updateCharacter(existing.id, updates);
        const stateVersion = await transaction.advanceStateVersion(dto.sessionId);
        await transaction.createEvent({ sessionId: dto.sessionId, authorName: req.user!.playerName, type: 'character.updated', description: `GM изменил персонажа ${next.name}`, changeSet: { characterId: next.id, fields: Object.keys(updates) }, inverseSet: {}, reversible: false, stateVersion });
        return next;
      });
      await socketGateway.broadcastStateUpdate(dto.sessionId);
      res.json({ success: true, character: updated });
    } catch (error: unknown) {
      res.status(error instanceof ForbiddenError ? 403 : 400).json({ code: error instanceof ForbiddenError ? 'ACTION_FORBIDDEN' : 'CHARACTER_UPDATE_FAILED', message: error instanceof Error ? error.message : 'Ошибка изменения персонажа' });
    }
  });

  router.put('/characters/:id/stats', requireGm, async (req: Request, res: Response) => {
    try {
      const parsed = UpdateCharacterStatsSchema.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ code: 'INVALID_REQUEST', message: 'Некорректные характеристики' }); return; }
      const dto = parsed.data;
      permissions.assertSessionAccess(dto.sessionId, req.user!.sessionId);
      const [character, session] = await Promise.all([repo.getCharacter(req.params.id), repo.getSession(dto.sessionId)]);
      if (!character) { res.status(404).json({ code: 'CHARACTER_NOT_FOUND', message: 'Персонаж не найден' }); return; }
      if (!session || session.campaignId !== character.campaignId) throw new ForbiddenError('Персонаж не относится к сессии');

      await repo.runInTransaction(async (transaction) => {
        await transaction.lockSession(dto.sessionId);
        const definitions = await transaction.listStatDefinitions(character.campaignId);
        const byKey = new Map(definitions.map((definition) => [definition.key, definition]));
        const seen = new Set<string>();
        for (const stat of dto.stats) {
          const definition = byKey.get(stat.key.toUpperCase());
          if (!definition || seen.has(definition.key)) throw new Error('Передана неизвестная или повторяющаяся характеристика');
          seen.add(definition.key);
          await transaction.setCharacterStat({ characterId: character.id, definitionId: definition.id, value: stat.value, modifier: stat.modifier });
        }
        const stateVersion = await transaction.advanceStateVersion(dto.sessionId);
        await transaction.createEvent({ sessionId: dto.sessionId, authorName: req.user!.playerName, type: 'character.stats_updated', description: `GM изменил характеристики ${character.name}`, changeSet: { characterId: character.id, keys: [...seen] }, inverseSet: {}, reversible: false, stateVersion });
      });
      await socketGateway.broadcastStateUpdate(dto.sessionId);
      res.json({ success: true });
    } catch (error: unknown) {
      res.status(error instanceof ForbiddenError ? 403 : 400).json({ code: error instanceof ForbiddenError ? 'ACTION_FORBIDDEN' : 'STATS_UPDATE_FAILED', message: error instanceof Error ? error.message : 'Ошибка изменения характеристик' });
    }
  });

  return router;
}
