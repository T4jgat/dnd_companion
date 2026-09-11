import { Server as SocketIOServer, Socket } from 'socket.io';
import { Server as HttpServer } from 'http';
import crypto from 'crypto';
import { IGameRepository } from '../domain/repositories/IRepositories.js';
import { ProjectionService } from '../application/services/ProjectionService.js';
import { Role } from '@dnd/contracts';
import { isAllowedOrigin } from '../middleware/security.js';

interface SocketAuthData {
  sessionId: string;
  playerId: string;
  role: Role;
  characterId?: string;
  playerName: string;
}

export class SocketGateway {
  private io: SocketIOServer;

  constructor(
    httpServer: HttpServer,
    private repo: IGameRepository,
    private projectionService: ProjectionService
  ) {
    this.io = new SocketIOServer(httpServer, {
      cors: {
        origin(origin, callback) {
          callback(isAllowedOrigin(origin) ? null : new Error('CORS_ORIGIN_DENIED'), isAllowedOrigin(origin));
        },
        credentials: true,
      },
      allowRequest: (req, callback) => callback(null, isAllowedOrigin(req.headers.origin)),
    });

    this.setupHandlers();
  }

  getIo(): SocketIOServer {
    return this.io;
  }

  private setupHandlers(): void {
    this.io.use(async (socket: Socket, next) => {
      try {
        const cookieToken = socket.handshake.headers.cookie
          ?.split(';')
          .map((part) => part.trim())
          .find((part) => part.startsWith('session_token='))
          ?.slice('session_token='.length);
        const token =
          (socket.handshake.auth?.token as string) ||
          (socket.handshake.query?.token as string) ||
          (cookieToken ? decodeURIComponent(cookieToken) : undefined);

        if (!token) {
          return next(new Error('AUTHENTICATION_REQUIRED'));
        }

        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

        const participant = await this.repo.getParticipantByTokenHash(tokenHash);
        if (participant && participant.approvalStatus === 'APPROVED') {
          const pPlayer = await this.repo.getPlayer(participant.playerId);
          const requestedSessionId = socket.handshake.auth?.sessionId as string | undefined;
          if (requestedSessionId && requestedSessionId !== participant.sessionId) {
            return next(new Error('SESSION_SCOPE_FORBIDDEN'));
          }
          (socket.data as SocketAuthData) = {
            sessionId: participant.sessionId,
            playerId: participant.playerId,
            role: participant.role,
            characterId: participant.characterId ?? undefined,
            playerName: pPlayer?.displayName ?? 'Игрок',
          };
          return next();
        }

        return next(new Error('INVALID_SESSION_TOKEN'));
      } catch {
        return next(new Error('AUTH_ERROR'));
      }
    });

    this.io.on('connection', async (socket: Socket) => {
      const data = socket.data as SocketAuthData;
      this.joinRooms(socket, data);
    });
  }

  private async joinRooms(socket: Socket, data: SocketAuthData): Promise<void> {
    const sessionRoom = `session:${data.sessionId}`;
    socket.join(sessionRoom);

    if (data.role === 'GM') {
      socket.join(`${sessionRoom}:gm`);
    } else {
      socket.join(`${sessionRoom}:players`);
      if (data.characterId) {
        socket.join(`${sessionRoom}:char:${data.characterId}`);
      }
    }

    // Send initial snapshot on connect (NFR-RT-05)
    try {
      const session = await this.repo.getSession(data.sessionId);
      if (session) {
        const snapshot = await this.projectionService.buildProjection(session, {
          role: data.role,
          playerId: data.playerId,
          playerName: data.playerName,
          characterId: data.characterId,
        });
        socket.emit('game:snapshot', snapshot);
      }
    } catch (e) {
      console.error('Error sending initial snapshot:', e);
    }
  }

  /**
   * Broadcasts updated projection to GM and Players after a state mutation.
   * This guarantees real-time delivery across all devices (AC-01, AC-02).
   */
  async broadcastStateUpdate(sessionId: string): Promise<void> {
    const session = await this.repo.getSession(sessionId);
    if (!session) return;

    // 1. Send GM projection
    const gmSockets = await this.io.in(`session:${sessionId}:gm`).fetchSockets();
    for (const s of gmSockets) {
      const data = s.data as SocketAuthData;
      const gmProjection = await this.projectionService.buildProjection(session, {
        role: 'GM',
        playerId: data.playerId,
        playerName: data.playerName,
      });
      const latestEvent = (await this.repo.listEvents(sessionId, 1))[0];
      s.emit('game:update', {
        eventId: latestEvent?.id ?? 0,
        stateVersion: session.stateVersion,
        type: latestEvent?.type ?? 'state.refresh',
        occurredAt: (latestEvent?.createdAt ?? new Date()).toISOString(),
        payload: gmProjection,
      });
    }

    // 2. Send Player projection to each player
    const playerSockets = await this.io.in(`session:${sessionId}:players`).fetchSockets();
    for (const s of playerSockets) {
      const data = s.data as SocketAuthData;
      const playerProjection = await this.projectionService.buildProjection(session, {
        role: 'PLAYER',
        playerId: data.playerId,
        playerName: data.playerName,
        characterId: data.characterId,
      });
      const latestEvent = (await this.repo.listEvents(sessionId, 1))[0];
      s.emit('game:update', {
        eventId: latestEvent?.id ?? 0,
        stateVersion: session.stateVersion,
        type: latestEvent?.type ?? 'state.refresh',
        occurredAt: (latestEvent?.createdAt ?? new Date()).toISOString(),
        payload: playerProjection,
      });
    }
  }
}
