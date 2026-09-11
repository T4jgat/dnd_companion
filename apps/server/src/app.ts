import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { IGameRepository } from './domain/repositories/IRepositories.js';
import { ProjectionService } from './application/services/ProjectionService.js';
import { BootstrapService } from './application/services/BootstrapService.js';
import { SessionService } from './application/services/SessionService.js';
import { PermissionService } from './application/services/PermissionService.js';
import { InventoryService } from './application/services/InventoryService.js';
import { UndoService } from './application/services/UndoService.js';
import { CombatDomainService } from './domain/CombatDomainService.js';
import { SocketGateway } from './gateways/SocketGateway.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createCsrfMiddleware, isAllowedOrigin } from './middleware/security.js';
import { createAuthRouter } from './controllers/AuthController.js';
import { createSessionRouter } from './controllers/SessionController.js';
import { createActionRouter } from './controllers/ActionController.js';
import { createItemRouter } from './controllers/ItemController.js';
import { createEncounterRouter } from './controllers/EncounterController.js';
import { createEventLogRouter } from './controllers/EventLogController.js';
import { createUploadRouter } from './controllers/UploadController.js';
import { createCharacterRouter } from './controllers/CharacterController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(
  repo: IGameRepository,
  socketGateway: SocketGateway,
  bootstrapService: BootstrapService,
  projectionService: ProjectionService
): Express {
  const app = express();

  // Middleware
  app.use(cors({
    origin(origin, callback) {
      callback(isAllowedOrigin(origin) ? null : new Error('CORS_ORIGIN_DENIED'), isAllowedOrigin(origin));
    },
    credentials: true,
  }));
  app.use(cookieParser());
  app.use(express.json());

  // Static uploads directory (persistent volume)
  const uploadDir = process.env.UPLOAD_DIR || path.resolve(process.cwd(), 'uploads');
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
  app.use('/uploads', express.static(uploadDir));

  // Healthcheck endpoints
  app.get('/health/live', (req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });
  app.get('/health/ready', async (req: Request, res: Response) => {
    const ready = await repo.isReady();
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready', timestamp: new Date().toISOString() });
  });

  // Services
  const permissionService = new PermissionService(repo);
  const combatService = new CombatDomainService(repo);
  const inventoryService = new InventoryService(repo);
  const undoService = new UndoService(repo);
  const sessionService = new SessionService(repo, projectionService);

  // Authentication middleware
  app.use(createAuthMiddleware(repo));
  app.use('/api', createCsrfMiddleware());

  // Mount API routers
  const apiRouter = express.Router();
  apiRouter.use(createAuthRouter(bootstrapService, repo));
  apiRouter.use(createSessionRouter(sessionService, socketGateway));
  apiRouter.use(createActionRouter(combatService, repo, socketGateway, permissionService));
  apiRouter.use(createItemRouter(inventoryService, repo, socketGateway));
  apiRouter.use(createCharacterRouter(repo, socketGateway));
  apiRouter.use(createEncounterRouter(repo, socketGateway));
  apiRouter.use(createEventLogRouter(undoService, repo, socketGateway));
  apiRouter.use(createUploadRouter(uploadDir));

  app.use('/api', apiRouter);

  // Static assets and SPA fallback in production
  const publicDir = path.resolve(__dirname, '../public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
    app.get('*', (req: Request, res: Response) => {
      if (!req.path.startsWith('/api') && !req.path.startsWith('/uploads')) {
        res.sendFile(path.join(publicDir, 'index.html'));
      }
    });
  }

  // Global Error Handler
  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    if (err.message === 'CORS_ORIGIN_DENIED') {
      res.status(403).json({ code: 'CORS_ORIGIN_DENIED', message: 'Origin не разрешён' });
      return;
    }
    console.error('Server error:', err);
    res.status(500).json({
      code: 'INTERNAL_SERVER_ERROR',
      message: err.message || 'Внутренняя ошибка сервера',
    });
  });

  return app;
}
