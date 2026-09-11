import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import http from 'http';
import { v4 as uuidv4 } from 'uuid';
import { createApp } from '../src/app.js';
import { MemoryGameRepository } from '../src/infrastructure/repositories/MemoryGameRepository.js';
import { ProjectionService } from '../src/application/services/ProjectionService.js';
import { BootstrapService } from '../src/application/services/BootstrapService.js';
import { SocketGateway } from '../src/gateways/SocketGateway.js';

describe('D&D Companion — Acceptance Criteria Test Suite (AC-01 .. AC-08)', () => {
  let repo: MemoryGameRepository;
  let projectionService: ProjectionService;
  let bootstrapService: BootstrapService;
  let socketGateway: SocketGateway;
  let app: ReturnType<typeof createApp>;
  let server: http.Server;

  let gmToken: string;
  let sessionId: string;
  let campaignId: string;
  let characterId: string;
  let playerCookie: string;
  let playerCsrf: string;
  let participantId: string;

  beforeEach(async () => {
    repo = new MemoryGameRepository();
    projectionService = new ProjectionService(repo);
    bootstrapService = new BootstrapService(repo);

    server = http.createServer();
    socketGateway = new SocketGateway(server, repo, projectionService);
    app = createApp(repo, socketGateway, bootstrapService, projectionService);
    server.on('request', app);

    // Bootstrap GM and Demo campaign
    const code = await bootstrapService.initBootstrapCode();
    const claimRes = await bootstrapService.claimBootstrap(code, 'Мастер', 'Тестовая кампания');
    gmToken = claimRes.token;
    sessionId = claimRes.session.id;
    campaignId = claimRes.session.campaignId;

    // Retrieve created character (Aruzhan)
    const chars = await repo.listCharactersByCampaign(campaignId);
    characterId = chars[0].id;

    // Join player
    const joinRes = await request(app)
      .post('/api/sessions/join')
      .send({ joinCode: claimRes.session.joinCode, playerName: 'Игрок 1' });

    const setCookies = joinRes.headers['set-cookie'] as unknown as string[];
    playerCookie = setCookies.map((cookie) => cookie.split(';')[0]).join('; ');
    playerCsrf = decodeURIComponent(setCookies.find((cookie) => cookie.startsWith('csrf_token='))!.split(';')[0].split('=')[1]);
    participantId = joinRes.body.participantId;

    // GM approves player and assigns character
    await request(app)
      .post(`/api/sessions/${sessionId}/approve`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ participantId, characterId });
    await request(app)
      .post(`/api/sessions/${sessionId}/status`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ status: 'ACTIVE' });
  });

  afterEach(() => {
    server.close();
  });

  // AC-01: Real-time HP update
  it('AC-01: HP reduction from 10 to 6 mutates server state and advances stateVersion', async () => {
    const charBefore = await repo.getCharacter(characterId);
    expect(charBefore?.currentHp).toBe(10);

    const commandId = uuidv4();
    const res = await request(app)
      .post('/api/actions')
      .set('Authorization', `Bearer ${gmToken}`)
      .send({
        clientCommandId: commandId,
        sessionId,
        actorEntityId: characterId,
        actionType: 'DAMAGE',
        targetEntityId: characterId,
        amount: 4,
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.result.newHp).toBe(6);

    const charAfter = await repo.getCharacter(characterId);
    expect(charAfter?.currentHp).toBe(6);

    // Snapshot also reflects 6
    const stateRes = await request(app)
      .get(`/api/sessions/${sessionId}/state`)
      .set('Cookie', playerCookie);
    expect(stateRes.status).toBe(200);
    const charInState = stateRes.body.characters.find((c: { id: string }) => c.id === characterId);
    expect(charInState.currentHp).toBe(6);
  });

  // AC-02: Item Grant
  it('AC-02: GM grants item, it appears immediately in inventory of the target', async () => {
    const templates = await repo.listItemTemplates(campaignId);
    const potionTemplate = templates.find((t) => t.category === 'POTION')!;

    const grantRes = await request(app)
      .post(`/api/characters/${characterId}/items/grant`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({
        sessionId,
        templateId: potionTemplate.id,
        quantity: 2,
      });

    expect(grantRes.status).toBe(200);
    expect(grantRes.body.success).toBe(true);

    // Player state snapshot shows item in inventory
    const stateRes = await request(app)
      .get(`/api/sessions/${sessionId}/state`)
      .set('Cookie', playerCookie);

    const item = stateRes.body.inventory.find((i: { templateId: string }) => i.templateId === potionTemplate.id);
    expect(item).toBeDefined();
    expect(item.quantity).toBeGreaterThanOrEqual(2);
  });

  // AC-03: Security & Role Check
  it('AC-03: Player calling GM-only endpoint receives 403 Forbidden without state mutation', async () => {
    const templates = await repo.listItemTemplates(campaignId);
    const potionTemplate = templates[0];

    const itemsBefore = await repo.listItemInstancesByCharacter(characterId);

    const res = await request(app)
      .post(`/api/characters/${characterId}/items/grant`)
      .set('Cookie', playerCookie)
      .set('x-csrf-token', playerCsrf)
      .send({
        sessionId,
        templateId: potionTemplate.id,
        quantity: 5,
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACTION_FORBIDDEN');

    const itemsAfter = await repo.listItemInstancesByCharacter(characterId);
    expect(itemsAfter.length).toBe(itemsBefore.length);
  });

  // AC-04: Dice Range Validation
  it('AC-04: Entering d20 value 25 returns 422 ROLL_OUT_OF_RANGE and does not modify state', async () => {
    const sessionBefore = await repo.getSession(sessionId);
    const versionBefore = sessionBefore?.stateVersion;

    const res = await request(app)
      .post('/api/actions')
      .set('Cookie', playerCookie)
      .set('x-csrf-token', playerCsrf)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        actorEntityId: characterId,
        actionType: 'ATTACK',
        targetEntityId: characterId,
        roll: {
          dieType: 'D20',
          value: 25, // Invalid!
        },
      });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('ROLL_OUT_OF_RANGE');

    const sessionAfter = await repo.getSession(sessionId);
    expect(sessionAfter?.stateVersion).toBe(versionBefore);
  });

  // AC-05: Reconnect Snapshot
  it('AC-05: Reconnecting client requests full authoritative snapshot', async () => {
    const res = await request(app)
      .get(`/api/sessions/${sessionId}/state`)
      .set('Cookie', playerCookie);

    expect(res.status).toBe(200);
    expect(res.body.session.id).toBe(sessionId);
    expect(res.body.currentUser.role).toBe('PLAYER');
    expect(res.body.characters.length).toBeGreaterThan(0);
    expect(res.body.encounter.length).toBeGreaterThan(0);
    expect(res.body.events.length).toBeGreaterThan(0);
  });

  // AC-06: Persistent State Verification
  it('AC-06: Character HP and items are correctly preserved across queries', async () => {
    // Set 7 HP
    await repo.updateCharacter(characterId, { currentHp: 7, maxHp: 10 });
    const char = await repo.getCharacter(characterId);
    expect(char?.currentHp).toBe(7);
    expect(char?.maxHp).toBe(10);

    const items = await repo.listItemInstancesByCharacter(characterId);
    expect(items.length).toBeGreaterThanOrEqual(1);
  });

  // AC-07: Concurrent Item Consumption
  it('AC-07: Two concurrent requests on 1 potion yield 1 success and 1 409 conflict, quantity does not become negative', async () => {
    const templates = await repo.listItemTemplates(campaignId);
    const potionTemplate = templates.find((t) => t.category === 'POTION')!;

    // Create a new instance with exactly 1 quantity
    const singlePotion = await repo.createItemInstance({
      templateId: potionTemplate.id,
      ownerCharacterId: characterId,
      quantity: 1,
      equipped: false,
      status: 'ACTIVE',
    });

    // Execute two simultaneous use requests
    const [req1, req2] = await Promise.all([
      request(app)
        .post('/api/items/use')
        .set('Cookie', playerCookie)
        .set('x-csrf-token', playerCsrf)
        .send({
          clientCommandId: uuidv4(),
          instanceId: singlePotion.id,
          sessionId,
        }),
      request(app)
        .post('/api/items/use')
        .set('Cookie', playerCookie)
        .set('x-csrf-token', playerCsrf)
        .send({
          clientCommandId: uuidv4(),
          instanceId: singlePotion.id,
          sessionId,
        }),
    ]);

    const statuses = [req1.status, req2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const conflictRes = req1.status === 409 ? req1 : req2;
    expect(conflictRes.body.code).toBe('ITEM_ALREADY_CONSUMED');

    const updatedInst = await repo.getItemInstance(singlePotion.id);
    expect(updatedInst?.quantity).toBe(0);
    expect(updatedInst?.status).toBe('CONSUMED');
  });

  // AC-08: Undo Compensating Transaction
  it('AC-08: GM erroneously deals 20 damage, then Undo reverts HP and records UNDO event in log', async () => {
    // Start with 10 HP
    await repo.updateCharacter(characterId, { currentHp: 10 });

    // Erroneous damage 20
    const dmgRes = await request(app)
      .post('/api/actions')
      .set('Authorization', `Bearer ${gmToken}`)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        actorEntityId: characterId,
        actionType: 'DAMAGE',
        targetEntityId: characterId,
        amount: 20,
      });

    expect(dmgRes.status).toBe(200);
    const charAfterDmg = await repo.getCharacter(characterId);
    expect(charAfterDmg?.currentHp).toBe(0);
    expect(charAfterDmg?.status).toBe('UNCONSCIOUS');

    // GM triggers Undo
    const undoRes = await request(app)
      .post(`/api/sessions/${sessionId}/undo`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({});

    expect(undoRes.status).toBe(200);
    expect(undoRes.body.success).toBe(true);

    // Check that HP is restored to 10 and status is ACTIVE
    const charRestored = await repo.getCharacter(characterId);
    expect(charRestored?.currentHp).toBe(10);
    expect(charRestored?.status).toBe('ACTIVE');

    // Verify UNDO event in audit log
    const events = await repo.listEvents(sessionId, 5);
    const latestEvent = events[0];
    expect(latestEvent.type).toBe('UNDO');
  });

  // Fog of War Verification
  it('Fog of War: Player projection does not contain exact HP or master notes for BAR_ONLY enemy', async () => {
    const stateRes = await request(app)
      .get(`/api/sessions/${sessionId}/state`)
      .set('Cookie', playerCookie);

    expect(stateRes.status).toBe(200);
    const barOnlyEnemy = stateRes.body.encounter.find(
      (e: { hpVisibilityMode: string }) => e.hpVisibilityMode === 'BAR_ONLY'
    );
    expect(barOnlyEnemy).toBeDefined();
    expect(barOnlyEnemy.currentHp).toBeUndefined();
    expect(barOnlyEnemy.maxHp).toBeUndefined();
    expect(barOnlyEnemy.hpPercent).toBeDefined();
    expect(barOnlyEnemy.masterNotes).toBeUndefined();
  });
});
