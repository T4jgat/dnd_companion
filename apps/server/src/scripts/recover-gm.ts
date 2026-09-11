import dotenv from 'dotenv';
import { BootstrapService } from '../application/services/BootstrapService.js';
import { PgGameRepository } from '../infrastructure/repositories/PgGameRepository.js';

dotenv.config();

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL обязателен для восстановления GM');
  const requestedSessionId = process.argv.find((arg) => arg.startsWith('--session-id='))?.slice('--session-id='.length);
  const repo = new PgGameRepository(databaseUrl);
  try {
    let sessionId = requestedSessionId;
    if (!sessionId) {
      const campaigns = await repo.listCampaigns();
      const sessions = (await Promise.all(campaigns.map((campaign) => repo.listSessionsByCampaign(campaign.id)))).flat();
      if (sessions.length !== 1) {
        const choices = sessions.map((session) => `${session.id} (${session.name})`).join(', ') || 'нет сессий';
        throw new Error(`Нужен --session-id=<UUID>. Доступные сессии: ${choices}`);
      }
      sessionId = sessions[0].id;
    }
    const code = await new BootstrapService(repo).issueGmRecoveryCode(sessionId);
    console.log('\n======================================================');
    console.log('🛡️  D&D COMPANION: GM RECOVERY ONE-TIME CODE:');
    console.log(`🔑  ${code}`);
    console.log('Введите его на экране «Восстановить доступ мастера».');
    console.log('======================================================\n');
  } finally {
    await repo.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `GM recovery error: ${error.message}` : error);
  process.exit(1);
});
