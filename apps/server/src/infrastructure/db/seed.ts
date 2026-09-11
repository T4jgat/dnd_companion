import { PgGameRepository } from '../repositories/PgGameRepository.js';
import { BootstrapService } from '../../application/services/BootstrapService.js';
import dotenv from 'dotenv';

dotenv.config();

const DATABASE_URL = process.env.DATABASE_URL || 'postgres://dnd:dndpass@localhost:5432/dnd_companion';

export async function runSeed() {
  console.log('🌱 Seeding database...');
  const repo = new PgGameRepository(DATABASE_URL);
  const bootstrapService = new BootstrapService(repo);

  try {
    const code = await bootstrapService.initBootstrapCode();
    await bootstrapService.claimBootstrap(code, 'Мастер Подземелий', 'Подземелья Вестфолла');
    console.log('✅ Demo campaign seeded successfully.');
  } finally {
    await repo.close();
  }
}

if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  runSeed().catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  });
}
