import http from 'http';
import dotenv from 'dotenv';
import { createApp } from './app.js';
import { IGameRepository } from './domain/repositories/IRepositories.js';
import { PgGameRepository } from './infrastructure/repositories/PgGameRepository.js';
import { MemoryGameRepository } from './infrastructure/repositories/MemoryGameRepository.js';
import { ProjectionService } from './application/services/ProjectionService.js';
import { BootstrapService } from './application/services/BootstrapService.js';
import { SocketGateway } from './gateways/SocketGateway.js';

dotenv.config();

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';
const DATABASE_URL = process.env.DATABASE_URL;

async function bootstrap() {
  let repo: IGameRepository;

  if (DATABASE_URL) {
    repo = new PgGameRepository(DATABASE_URL);
    if (!await repo.isReady()) throw new Error('PostgreSQL is unavailable or the schema is not ready');
    console.log('🐘 Connected to PostgreSQL database at:', DATABASE_URL.replace(/:[^:@]+@/, ':****@'));
  } else {
    repo = new MemoryGameRepository();
  }

  const projectionService = new ProjectionService(repo);
  const bootstrapService = new BootstrapService(repo);

  // Initialize HTTP server
  const server = http.createServer();
  const socketGateway = new SocketGateway(server, repo, projectionService);

  const app = createApp(repo, socketGateway, bootstrapService, projectionService);
  server.on('request', app);

  // Initialize or output one-time GM bootstrap code
  await bootstrapService.initBootstrapCode();

  server.listen(PORT, HOST, () => {
    console.log(`\n🎲 D&D Companion Server running at http://${HOST}:${PORT}`);
    console.log(`🌐 Local network URL: http://localhost:${PORT}`);
    console.log(`📡 WebSocket ready on same port.`);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal bootstrap error:', err);
  process.exit(1);
});
