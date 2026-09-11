import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'http';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs/promises';
import path from 'path';
import { io as createSocket } from 'socket.io-client';
import { createApp } from '../src/app.js';
import { BootstrapService } from '../src/application/services/BootstrapService.js';
import { ProjectionService } from '../src/application/services/ProjectionService.js';
import { SocketGateway } from '../src/gateways/SocketGateway.js';
import { MemoryGameRepository } from '../src/infrastructure/repositories/MemoryGameRepository.js';

function cookiesFrom(response: request.Response): { cookie: string; csrf: string } {
  const values = response.headers['set-cookie'] as unknown as string[];
  return {
    cookie: values.map((value) => value.split(';')[0]).join('; '),
    csrf: decodeURIComponent(values.find((value) => value.startsWith('csrf_token='))!.split(';')[0].split('=')[1]),
  };
}

describe('security, isolation and invariant regressions', () => {
  let repo: MemoryGameRepository;
  let bootstrap: BootstrapService;
  let app: ReturnType<typeof createApp>;
  let server: http.Server;
  let gmToken: string;
  let sessionId: string;
  let campaignId: string;
  let joinCode: string;
  let firstCharacterId: string;
  let secondCharacterId: string;
  let playerCookie: string;
  let playerCsrf: string;
  let participantId: string;

  beforeEach(async () => {
    repo = new MemoryGameRepository();
    const projection = new ProjectionService(repo);
    bootstrap = new BootstrapService(repo);
    server = http.createServer();
    const sockets = new SocketGateway(server, repo, projection);
    app = createApp(repo, sockets, bootstrap, projection);
    server.on('request', app);

    const code = await bootstrap.initBootstrapCode();
    const claimed = await bootstrap.claimBootstrap(code, 'GM', 'Security campaign');
    gmToken = claimed.token;
    sessionId = claimed.session.id;
    campaignId = claimed.session.campaignId;
    joinCode = claimed.session.joinCode;
    const characters = await repo.listCharactersByCampaign(campaignId);
    [firstCharacterId, secondCharacterId] = characters.map((character) => character.id);

    const joined = await request(app).post('/api/sessions/join').send({ joinCode, playerName: 'Player One' });
    expect(joined.body.token).toBeUndefined();
    ({ cookie: playerCookie, csrf: playerCsrf } = cookiesFrom(joined));
    participantId = joined.body.participantId;
  });

  afterEach(() => server.close());

  async function approveAndStart(): Promise<void> {
    await request(app)
      .post(`/api/sessions/${sessionId}/approve`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ participantId, characterId: firstCharacterId })
      .expect(200);
    await request(app)
      .post(`/api/sessions/${sessionId}/status`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ status: 'ACTIVE' })
      .expect(200);
  }

  it('keeps pending users out of state while exposing only their approval status', async () => {
    const denied = await request(app).get(`/api/sessions/${sessionId}/state`).set('Cookie', playerCookie);
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('APPROVAL_PENDING');
    expect(denied.body.session).toBeUndefined();

    const status = await request(app).get('/api/join/status').set('Cookie', playerCookie);
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({ approvalStatus: 'PENDING', sessionId, participantId });
  });

  it('requires CSRF for cookie-authenticated mutations', async () => {
    await approveAndStart();
    const response = await request(app)
      .post('/api/actions')
      .set('Cookie', playerCookie)
      .send({
        clientCommandId: uuidv4(), sessionId, actorEntityId: firstCharacterId,
        actionType: 'DAMAGE', targetEntityId: firstCharacterId, amount: 1,
      });
    expect(response.status).toBe(403);
    expect(response.body.code).toBe('CSRF_VALIDATION_FAILED');
  });

  it('recovers GM access with a host-issued single-use code without replacing campaign data', async () => {
    const beforeCampaigns = await repo.listCampaigns();
    const recoveryCode = await bootstrap.issueGmRecoveryCode(sessionId);

    const recovered = await request(app).post('/api/gm/recover').send({ recoveryCode }).expect(200);
    const { cookie } = cookiesFrom(recovered);
    expect(recovered.body).toMatchObject({ role: 'GM', session: { id: sessionId } });
    expect(await repo.listCampaigns()).toEqual(beforeCampaigns);
    await request(app).get(`/api/sessions/${sessionId}/state`).set('Authorization', `Bearer ${gmToken}`).expect(401);
    await request(app).get(`/api/sessions/${sessionId}/state`).set('Cookie', cookie).expect(200);
    await request(app).post('/api/gm/recover').send({ recoveryCode }).expect(400);
  });

  it('allows only GM to create and edit characters, stats and item templates', async () => {
    await approveAndStart();
    const playerDenied = await request(app).post(`/api/sessions/${sessionId}/characters`)
      .set('Cookie', playerCookie).set('x-csrf-token', playerCsrf)
      .send({ name: 'Незваный герой', currentHp: 10, maxHp: 10 });
    expect(playerDenied.status).toBe(403);

    const created = await request(app).post(`/api/sessions/${sessionId}/characters`).set('Authorization', `Bearer ${gmToken}`)
      .send({ name: 'Новый герой', currentHp: 12, maxHp: 12, armorClass: 14, level: 2, stats: [{ key: 'STR', value: 16, modifier: 3 }] })
      .expect(201);
    const characterId = created.body.character.id;
    expect((await repo.getCharacter(characterId))?.name).toBe('Новый герой');

    await request(app).put(`/api/characters/${characterId}/stats`).set('Authorization', `Bearer ${gmToken}`)
      .send({ sessionId, stats: [{ key: 'DEX', value: 18, modifier: 4 }] }).expect(200);
    expect((await repo.getCharacterStats(characterId)).find((stat) => stat.key === 'DEX')).toMatchObject({ value: 18, modifier: 4 });

    const template = await request(app).post('/api/items/templates').set('Authorization', `Bearer ${gmToken}`)
      .send({ campaignId, name: 'GM-зелье', category: 'POTION', consumable: true, effect: { effectType: 'HEAL', flatAmount: 4 } }).expect(200);
    await request(app).patch(`/api/items/templates/${template.body.itemTemplate.id}`).set('Authorization', `Bearer ${gmToken}`)
      .send({ sessionId, name: 'Улучшенное GM-зелье', maxStack: 5 }).expect(200);
    expect((await repo.getItemTemplate(template.body.itemTemplate.id))?.name).toBe('Улучшенное GM-зелье');
  });

  it('prevents a player from changing another character HP and from manual adjustment', async () => {
    await approveAndStart();
    const otherBefore = await repo.getCharacter(secondCharacterId);
    const foreignDamage = await request(app)
      .post('/api/actions').set('Cookie', playerCookie).set('x-csrf-token', playerCsrf)
      .send({
        clientCommandId: uuidv4(), sessionId, actorEntityId: firstCharacterId,
        actionType: 'DAMAGE', targetEntityId: secondCharacterId, amount: 3,
      });
    expect(foreignDamage.status).toBe(403);
    expect((await repo.getCharacter(secondCharacterId))?.currentHp).toBe(otherBefore?.currentHp);

    const manual = await request(app)
      .post('/api/actions').set('Cookie', playerCookie).set('x-csrf-token', playerCsrf)
      .send({
        clientCommandId: uuidv4(), sessionId, actorEntityId: firstCharacterId,
        actionType: 'MANUAL_ADJUSTMENT', targetEntityId: firstCharacterId, amount: 1, reason: 'cheat',
      });
    expect(manual.status).toBe(403);
  });

  it('blocks HIDDEN targets and redacts exact enemy HP and join codes from player events/state', async () => {
    await approveAndStart();
    const enemy = (await repo.listEncounterEntities(sessionId))[0];
    await repo.updateEncounterEntity(enemy.id, { hpVisibilityMode: 'HIDDEN' });

    const denied = await request(app)
      .post('/api/actions').set('Cookie', playerCookie).set('x-csrf-token', playerCsrf)
      .send({
        clientCommandId: uuidv4(), sessionId, actorEntityId: firstCharacterId,
        actionType: 'DAMAGE', targetEntityId: enemy.id, amount: 4,
      });
    expect(denied.status).toBe(403);

    await request(app)
      .post('/api/actions').set('Authorization', `Bearer ${gmToken}`)
      .send({
        clientCommandId: uuidv4(), sessionId, actorEntityId: firstCharacterId,
        actionType: 'DAMAGE', targetEntityId: enemy.id, amount: 4,
      }).expect(200);

    const state = await request(app).get(`/api/sessions/${sessionId}/state`).set('Cookie', playerCookie);
    const projectedEnemy = state.body.encounter.find((entry: { id: string }) => entry.id === enemy.id);
    expect(projectedEnemy.currentHp).toBeUndefined();
    expect(projectedEnemy.maxHp).toBeUndefined();
    expect(state.body.session.joinCode).toBe('');
    expect(JSON.stringify(state.body.events)).not.toContain(`HP: ${enemy.currentHp}`);
    expect(JSON.stringify(state.body.events)).not.toContain(joinCode);
  });

  it('serializes duplicate commands into one mutation/event/version', async () => {
    await approveAndStart();
    const beforeSession = await repo.getSession(sessionId);
    const beforeVersion = beforeSession!.stateVersion;
    const beforeEvents = await repo.listEvents(sessionId, 100);
    const command = {
      clientCommandId: uuidv4(), sessionId, actorEntityId: firstCharacterId,
      actionType: 'DAMAGE', targetEntityId: firstCharacterId, amount: 2,
    };
    const [one, two] = await Promise.all([
      request(app).post('/api/actions').set('Cookie', playerCookie).set('x-csrf-token', playerCsrf).send(command),
      request(app).post('/api/actions').set('Cookie', playerCookie).set('x-csrf-token', playerCsrf).send(command),
    ]);
    expect([one.status, two.status]).toEqual([200, 200]);
    expect([one.body.idempotent, two.body.idempotent].filter(Boolean)).toHaveLength(1);
    expect((await repo.getCharacter(firstCharacterId))?.currentHp).toBe(8);
    expect((await repo.getSession(sessionId))?.stateVersion).toBe(beforeVersion + 1);
    expect((await repo.listEvents(sessionId, 100)).length).toBe(beforeEvents.length + 1);
  });

  it('uses server-side stat modifiers for attacks', async () => {
    await approveAndStart();
    const enemy = (await repo.listEncounterEntities(sessionId))[0];
    const response = await request(app)
      .post('/api/actions').set('Cookie', playerCookie).set('x-csrf-token', playerCsrf)
      .send({
        clientCommandId: uuidv4(), sessionId, actorEntityId: firstCharacterId,
        actionType: 'ATTACK', targetEntityId: enemy.id,
        roll: { dieType: 'D20', value: 10 }, modifierKeys: ['STR'],
      });
    expect(response.status).toBe(200);
    expect(response.body.result.totalRoll).toBe(12);
  });

  it('enforces equip ownership, equippable flag and max stack', async () => {
    await approveAndStart();
    const templates = await repo.listItemTemplates(campaignId);
    const sword = templates.find((item) => item.equippable)!;
    const potion = templates.find((item) => item.consumable)!;

    const grant = await request(app)
      .post(`/api/characters/${firstCharacterId}/items/grant`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ sessionId, templateId: sword.id, quantity: 1 });
    expect(grant.status).toBe(200);
    const equip = await request(app)
      .patch(`/api/items/instances/${grant.body.instance.id}/equip`)
      .set('Cookie', playerCookie).set('x-csrf-token', playerCsrf)
      .send({ sessionId, equipped: true });
    expect(equip.status).toBe(200);
    expect(equip.body.instance.equipped).toBe(true);

    const potionInstance = (await repo.listItemInstancesByCharacter(firstCharacterId))
      .find((item) => item.templateId === potion.id)!;
    const invalidEquip = await request(app)
      .patch(`/api/items/instances/${potionInstance.id}/equip`)
      .set('Cookie', playerCookie).set('x-csrf-token', playerCsrf)
      .send({ sessionId, equipped: true });
    expect(invalidEquip.status).toBe(400);

    const before = potionInstance.quantity;
    const overflow = await request(app)
      .post(`/api/characters/${firstCharacterId}/items/grant`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ sessionId, templateId: potion.id, quantity: potion.maxStack });
    expect(overflow.status).toBe(400);
    expect((await repo.getItemInstance(potionInstance.id))?.quantity).toBe(before);
  });

  it('keeps GM and player tokens scoped to their own session', async () => {
    await approveAndStart();
    const otherCampaign = await repo.createCampaign({ name: 'Other', rules: {}, status: 'ACTIVE' });
    const otherSession = await repo.createSession({
      campaignId: otherCampaign.id,
      name: 'Other session',
      joinCode: 'OTHER1',
      status: 'ACTIVE',
      currentScene: 'Elsewhere',
    });
    const response = await request(app)
      .post('/api/actions').set('Authorization', `Bearer ${gmToken}`)
      .send({
        clientCommandId: uuidv4(), sessionId: otherSession.id, actorEntityId: firstCharacterId,
        actionType: 'DAMAGE', targetEntityId: firstCharacterId, amount: 1,
      });
    expect(response.status).toBe(403);
  });

  it('paginates the role-filtered event log with an opaque numeric cursor', async () => {
    await approveAndStart();
    for (let index = 0; index < 2; index += 1) {
      await request(app)
        .post('/api/actions').set('Authorization', `Bearer ${gmToken}`)
        .send({
          clientCommandId: uuidv4(), sessionId, actorEntityId: firstCharacterId,
          actionType: 'DAMAGE', targetEntityId: firstCharacterId, amount: 1,
        }).expect(200);
    }
    const firstPage = await request(app)
      .get(`/api/sessions/${sessionId}/events?limit=1`).set('Cookie', playerCookie);
    expect(firstPage.status).toBe(200);
    expect(firstPage.body.events).toHaveLength(1);
    expect(firstPage.body.nextCursor).toBeTypeOf('number');
    const secondPage = await request(app)
      .get(`/api/sessions/${sessionId}/events?limit=1&before=${firstPage.body.nextCursor}`).set('Cookie', playerCookie);
    expect(secondPage.status).toBe(200);
    expect(secondPage.body.events[0].id).toBeLessThan(firstPage.body.events[0].id);
    expect(JSON.stringify(firstPage.body.events)).not.toContain('HP:');
  });

  it('delivers a committed versioned update over Socket.IO', async () => {
    await approveAndStart();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    const socket = createSocket(`http://127.0.0.1:${address.port}`, {
      auth: { token: gmToken, sessionId },
      transports: ['websocket'],
    });
    await new Promise<void>((resolve, reject) => {
      socket.once('game:snapshot', () => resolve());
      socket.once('connect_error', reject);
    });

    const updatePromise = new Promise<{ stateVersion: number; payload: { characters: Array<{ id: string; currentHp: number }> } }>((resolve) => {
      socket.once('game:update', resolve);
    });
    const response = await request(`http://127.0.0.1:${address.port}`)
      .post('/api/actions').set('Authorization', `Bearer ${gmToken}`)
      .send({
        clientCommandId: uuidv4(), sessionId, actorEntityId: firstCharacterId,
        actionType: 'DAMAGE', targetEntityId: firstCharacterId, amount: 1,
      });
    expect(response.status).toBe(200);
    const update = await updatePromise;
    expect(update.stateVersion).toBe(response.body.stateVersion);
    expect(update.payload.characters.find((character) => character.id === firstCharacterId)?.currentHp).toBe(9);
    socket.disconnect();
  });

  it('rejects arbitrary CORS origins and accepts localhost', async () => {
    const denied = await request(app).get('/health/live').set('Origin', 'http://attacker.invalid');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    const allowed = await request(app).get('/health/live').set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('validates upload magic bytes and accepts a real PNG signature', async () => {
    const fake = await request(app)
      .post('/api/uploads/icons').set('Authorization', `Bearer ${gmToken}`)
      .attach('file', Buffer.from('not an image'), { filename: 'fake.png', contentType: 'image/png' });
    expect(fake.status).toBe(415);

    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(32)]);
    const valid = await request(app)
      .post('/api/uploads/icons').set('Authorization', `Bearer ${gmToken}`)
      .attach('file', png, { filename: 'pixel.png', contentType: 'image/png' });
    expect(valid.status).toBe(201);
    expect(valid.body.url).toMatch(/^\/uploads\/[0-9a-f-]+\.png$/);
    await fs.unlink(path.join(process.cwd(), valid.body.url));
  });
});

describe('bootstrap lifecycle', () => {
  it('reproduces the active code after restart and never issues another after claim', async () => {
    const repo = new MemoryGameRepository();
    const first = new BootstrapService(repo);
    const code = await first.initBootstrapCode();
    expect(await new BootstrapService(repo).initBootstrapCode()).toBe(code);
    await new BootstrapService(repo).claimBootstrap(code, 'GM', 'Campaign');
    expect(await new BootstrapService(repo).initBootstrapCode()).toBe('');
  });

  it('rolls the entire bootstrap claim back when seeding fails', async () => {
    class FailingRepository extends MemoryGameRepository {
      override async createEnemyTemplate(): Promise<never> {
        throw new Error('forced seed failure');
      }
    }
    const repo = new FailingRepository();
    const bootstrap = new BootstrapService(repo);
    const code = await bootstrap.initBootstrapCode();
    await expect(bootstrap.claimBootstrap(code, 'GM', 'Campaign')).rejects.toThrow('forced seed failure');
    expect((await repo.getLatestBootstrapSecret())?.claimed).toBe(false);
    expect(await repo.listCampaigns()).toHaveLength(0);
  });
});

describe('readiness', () => {
  it('returns 503 when repository readiness fails', async () => {
    class UnreadyRepository extends MemoryGameRepository {
      override async isReady(): Promise<boolean> { return false; }
    }
    const repo = new UnreadyRepository();
    const projection = new ProjectionService(repo);
    const bootstrap = new BootstrapService(repo);
    const server = http.createServer();
    const app = createApp(repo, new SocketGateway(server, repo, projection), bootstrap, projection);
    const response = await request(app).get('/health/ready');
    expect(response.status).toBe(503);
    server.close();
  });
});
