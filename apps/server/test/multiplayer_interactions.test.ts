import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import http from 'http';
import { v4 as uuidv4 } from 'uuid';
import { createApp } from '../src/app.js';
import { MemoryGameRepository } from '../src/infrastructure/repositories/MemoryGameRepository.js';
import { ProjectionService } from '../src/application/services/ProjectionService.js';
import { BootstrapService } from '../src/application/services/BootstrapService.js';
import { SocketGateway } from '../src/gateways/SocketGateway.js';

describe('Multi-Player Interactions Test Suite (Items, Damage, Healing, Targets)', () => {
  let repo: MemoryGameRepository;
  let projectionService: ProjectionService;
  let bootstrapService: BootstrapService;
  let socketGateway: SocketGateway;
  let app: ReturnType<typeof createApp>;
  let server: http.Server;

  let gmToken: string;
  let sessionId: string;
  let campaignId: string;

  let char1Id: string;
  let char2Id: string;

  let player1Token: string;
  let player1Id: string;
  let participant1Id: string;

  let player2Token: string;
  let player2Id: string;
  let participant2Id: string;

  let enemyId: string;
  let bossId: string;

  let healPotionTemplateId: string;
  let acidFlaskTemplateId: string;

  beforeEach(async () => {
    repo = new MemoryGameRepository();
    projectionService = new ProjectionService(repo);
    bootstrapService = new BootstrapService(repo);

    server = http.createServer();
    socketGateway = new SocketGateway(server, repo, projectionService);
    app = createApp(repo, socketGateway, bootstrapService, projectionService);
    server.on('request', app);

    // 1. Bootstrap GM and session
    const code = await bootstrapService.initBootstrapCode();
    const claimRes = await bootstrapService.claimBootstrap(code, 'Мастер', 'Кампания Героев');
    gmToken = claimRes.token;
    sessionId = claimRes.session.id;
    campaignId = claimRes.session.campaignId;

    // Retrieve default character 1 and create character 2
    const chars = await repo.listCharactersByCampaign(campaignId);
    char1Id = chars[0].id;

    const char2 = await repo.createCharacter({
      campaignId,
      name: 'Борик Дворф',
      currentHp: 20,
      maxHp: 20,
      temporaryHp: 0,
      armorClass: 16,
      level: 2,
      initiative: 0,
      status: 'ACTIVE',
      notes: 'Воин',
    });
    char2Id = char2.id;

    // 2. Join Player 1
    const join1 = await request(app)
      .post('/api/sessions/join')
      .send({ joinCode: claimRes.session.joinCode, playerName: 'Игрок 1 (Аружан)' });
    const cookie1 = (join1.headers['set-cookie'] as string[]).find((c) => c.startsWith('session_token='));
    player1Token = decodeURIComponent(cookie1!.split(';')[0].split('=')[1]);
    player1Id = join1.body.player.id;
    participant1Id = join1.body.participantId;

    // 3. Join Player 2
    const join2 = await request(app)
      .post('/api/sessions/join')
      .send({ joinCode: claimRes.session.joinCode, playerName: 'Игрок 2 (Борик)' });
    const cookie2 = (join2.headers['set-cookie'] as string[]).find((c) => c.startsWith('session_token='));
    player2Token = decodeURIComponent(cookie2!.split(';')[0].split('=')[1]);
    player2Id = join2.body.player.id;
    participant2Id = join2.body.participantId;

    // 4. GM approves both players
    await request(app)
      .post(`/api/sessions/${sessionId}/approve`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ participantId: participant1Id, characterId: char1Id });

    await request(app)
      .post(`/api/sessions/${sessionId}/approve`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ participantId: participant2Id, characterId: char2Id });

    // Set session active
    await request(app)
      .post(`/api/sessions/${sessionId}/status`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ status: 'ACTIVE' });

    // 5. Spawn Enemy & Boss
    const enemyTpl = await repo.createEnemyTemplate({
      campaignId,
      name: 'Гоблин-разведчик',
      type: 'ENEMY',
      maxHp: 12,
      armorClass: 12,
      description: 'Мелкий гоблин с кинжалом',
    });
    const bossTpl = await repo.createEnemyTemplate({
      campaignId,
      name: 'Огненный Дракон',
      type: 'BOSS',
      maxHp: 50,
      armorClass: 18,
      description: 'Древний дракон',
    });

    const enemySpawn = await repo.createEncounterEntity({
      sessionId,
      templateId: enemyTpl.id,
      displayName: 'Гоблин 1',
      currentHp: 12,
      hpVisibilityMode: 'BAR_ONLY',
      status: 'ACTIVE',
    });
    enemyId = enemySpawn.id;

    const bossSpawn = await repo.createEncounterEntity({
      sessionId,
      templateId: bossTpl.id,
      displayName: 'Огненный Дракон',
      currentHp: 50,
      hpVisibilityMode: 'EXACT',
      status: 'ACTIVE',
    });
    bossId = bossSpawn.id;

    // 6. Create Item Templates
    const healTpl = await repo.createItemTemplate({
      campaignId,
      name: 'Зелье лечения',
      description: 'Восстанавливает 5 HP',
      category: 'POTION',
      rarity: 'COMMON',
      weight: 0.5,
      stackable: true,
      maxStack: 10,
      consumable: true,
      equippable: false,
      effect: { effectType: 'HEAL', flatAmount: 5 },
      visibleInCatalog: true,
      status: 'ACTIVE',
      tags: ['potion'],
    });
    healPotionTemplateId = healTpl.id;

    const acidTpl = await repo.createItemTemplate({
      campaignId,
      name: 'Флакон кислоты',
      description: 'Наносит 7 урона',
      category: 'POTION',
      rarity: 'COMMON',
      weight: 0.5,
      stackable: true,
      maxStack: 5,
      consumable: true,
      equippable: false,
      effect: { effectType: 'DAMAGE', flatAmount: 7 },
      visibleInCatalog: true,
      status: 'ACTIVE',
      tags: ['combat'],
    });
    acidFlaskTemplateId = acidTpl.id;
  });

  afterEach(() => {
    server.close();
  });

  // Test 1: GM grants items to Character 1 and Character 2
  it('TEST-1: GM can grant items to Character 1 and Character 2', async () => {
    const res1 = await request(app)
      .post(`/api/characters/${char1Id}/items/grant`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ sessionId, templateId: healPotionTemplateId, quantity: 2 });
    expect(res1.status).toBe(200);

    const res2 = await request(app)
      .post(`/api/characters/${char2Id}/items/grant`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ sessionId, templateId: acidFlaskTemplateId, quantity: 1 });
    expect(res2.status).toBe(200);

    // Player cannot grant items
    const resPlayer = await request(app)
      .post(`/api/characters/${char1Id}/items/grant`)
      .set('Authorization', `Bearer ${player1Token}`)
      .send({ sessionId, templateId: healPotionTemplateId, quantity: 1 });
    expect(resPlayer.status).toBe(403);
  });

  // Test 2: Player 1 uses their own healing potion on themselves
  it('TEST-2: Player 1 can use own healing potion to heal themselves', async () => {
    // Damage char 1 first (10 -> 4)
    await repo.updateCharacter(char1Id, { currentHp: 4 });

    // Grant 1 healing potion to char 1
    const grant = await request(app)
      .post(`/api/characters/${char1Id}/items/grant`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ sessionId, templateId: healPotionTemplateId, quantity: 1 });
    const instanceId = grant.body.instance.id;

    // Player 1 uses item on self (targetEntityId = char1Id or undefined)
    const useRes = await request(app)
      .post('/api/items/use')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        instanceId,
      });

    expect(useRes.status).toBe(200);
    const updatedChar1 = await repo.getCharacter(char1Id);
    expect(updatedChar1?.currentHp).toBe(9); // 4 + 5 = 9
  });

  // Test 3: Player 1 attempts to use healing potion to heal ALLY Player 2
  it('TEST-3: Can Player 1 use healing potion to heal ally Player 2?', async () => {
    // Damage char 2 (20 -> 10)
    await repo.updateCharacter(char2Id, { currentHp: 10 });

    // Grant 1 healing potion to char 1
    const grant = await request(app)
      .post(`/api/characters/${char1Id}/items/grant`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ sessionId, templateId: healPotionTemplateId, quantity: 1 });
    const instanceId = grant.body.instance.id;

    // Player 1 attempts to use potion targeting char 2
    const useRes = await request(app)
      .post('/api/items/use')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        instanceId,
        targetEntityId: char2Id,
      });

    // Check status and response
    console.log('TEST-3 Result:', useRes.status, useRes.body);
  });

  // Test 4: Player 1 uses a DAMAGE item (Acid Flask)
  it('TEST-4: Player 1 uses a DAMAGE item targeting an Enemy vs without target', async () => {
    // Grant acid flask to char 1
    const grant = await request(app)
      .post(`/api/characters/${char1Id}/items/grant`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ sessionId, templateId: acidFlaskTemplateId, quantity: 1 });
    const instanceId = grant.body.instance.id;

    // What happens if Player 1 uses damage flask with targetEntityId = enemyId?
    const useResTargetEnemy = await request(app)
      .post('/api/items/use')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        instanceId,
        targetEntityId: enemyId,
      });

    console.log('TEST-4 (Target Enemy) Result:', useResTargetEnemy.status, useResTargetEnemy.body);

    // Now test what happens if used WITHOUT target (as in the UI!)
    const grant2 = await request(app)
      .post(`/api/characters/${char1Id}/items/grant`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ sessionId, templateId: acidFlaskTemplateId, quantity: 1 });
    const instance2Id = grant2.body.instance.id;

    const charHpBefore = (await repo.getCharacter(char1Id))?.currentHp;
    const useResNoTarget = await request(app)
      .post('/api/items/use')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        instanceId: instance2Id,
      });

    const charHpAfter = (await repo.getCharacter(char1Id))?.currentHp;
    console.log('TEST-4 (No Target in UI) Result:', useResNoTarget.status, useResNoTarget.body, { charHpBefore, charHpAfter });
  });

  // Test 5: Player 1 attempts to HEAL or DAMAGE another Player directly via action
  it('TEST-5: Player 1 actions targeting Player 2 (HEAL / DAMAGE)', async () => {
    // Player 1 heals Player 2
    const healRes = await request(app)
      .post('/api/actions')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        actorEntityId: char1Id,
        actionType: 'HEAL',
        targetEntityId: char2Id,
        amount: 5,
      });
    console.log('TEST-5 (Player 1 heals Player 2):', healRes.status, healRes.body);

    // Player 1 damages Player 2
    const dmgRes = await request(app)
      .post('/api/actions')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        actorEntityId: char1Id,
        actionType: 'DAMAGE',
        targetEntityId: char2Id,
        amount: 5,
      });
    console.log('TEST-5 (Player 1 damages Player 2):', dmgRes.status, dmgRes.body);
  });

  // Test 6: Player 1 attempts to HEAL an Enemy / Boss
  it('TEST-6: Player 1 actions targeting Enemy / Boss (HEAL / DAMAGE)', async () => {
    // Player 1 damages Enemy
    const dmgEnemyRes = await request(app)
      .post('/api/actions')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        actorEntityId: char1Id,
        actionType: 'DAMAGE',
        targetEntityId: enemyId,
        amount: 4,
      });
    console.log('TEST-6 (Player 1 damages Enemy):', dmgEnemyRes.status, dmgEnemyRes.body);

    // Player 1 heals Boss
    const healBossRes = await request(app)
      .post('/api/actions')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        actorEntityId: char1Id,
        actionType: 'HEAL',
        targetEntityId: bossId,
        amount: 10,
      });
    console.log('TEST-6 (Player 1 heals Boss):', healBossRes.status, healBossRes.body);
  });

  // Test 7: Player 1 tries to act using Player 2's character as actor
  it('TEST-7: Player 1 attempts to perform action as Character 2', async () => {
    const res = await request(app)
      .post('/api/actions')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        actorEntityId: char2Id, // Borik
        actionType: 'ATTACK',
        targetEntityId: enemyId,
        roll: { dieType: 'D20', value: 15 },
      });
    console.log('TEST-7 (Player 1 acts as Character 2):', res.status, res.body);
  });

  // Test 8: Player 1 tries to use Player 2's item
  it('TEST-8: Player 1 attempts to use Player 2 item', async () => {
    const grant = await request(app)
      .post(`/api/characters/${char2Id}/items/grant`)
      .set('Authorization', `Bearer ${gmToken}`)
      .send({ sessionId, templateId: healPotionTemplateId, quantity: 1 });
    const instanceId = grant.body.instance.id;

    const res = await request(app)
      .post('/api/items/use')
      .set('Authorization', `Bearer ${player1Token}`)
      .send({
        clientCommandId: uuidv4(),
        sessionId,
        instanceId,
      });
    console.log('TEST-8 (Player 1 uses Player 2 item):', res.status, res.body);
  });
});
