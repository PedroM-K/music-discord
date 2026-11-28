import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer } from 'ws';
import type { ApiConfig } from './config.js';
import { ProviderRegistry } from './providers/registry.js';
import { RealtimeHub } from './realtime/hub.js';
import { createAuthRouter } from './routes/auth.js';
import { createGuildsRouter } from './routes/guilds.js';
import { createInternalRouter } from './routes/internal.js';
import { createMusicRouter } from './routes/music.js';
import { attachSessionMiddleware } from './security/auth.js';
import { createRateLimiter } from './security/rateLimit.js';
import {
  LocalAudioFileStore,
  SupabaseAudioFileStore,
  type AudioFileStore,
} from './storage/fileStorage.js';
import type { DataRepository } from './storage/repository.js';
import { SqliteRepository } from './storage/sqliteRepository.js';
import { SupabaseRepository } from './storage/supabaseRepository.js';

export interface AppContext {
  app: Express;
  server: http.Server;
  repo: DataRepository;
  fileStore: AudioFileStore;
  hub: RealtimeHub;
  providers: ProviderRegistry;
  close: () => Promise<void>;
}

export function createStorage(config: ApiConfig): {
  repo: DataRepository;
  fileStore: AudioFileStore;
} {
  if (config.storageDriver === 'supabase') {
    if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
      throw new Error(
        'STORAGE_DRIVER=supabase exige SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY configurados no .env (ou use STORAGE_DRIVER=sqlite para testes locais).'
      );
    }
    const repo = new SupabaseRepository(
      config.supabaseUrl,
      config.supabaseServiceRoleKey,
      config.inactivityTimeoutMs
    );
    const fileStore = new SupabaseAudioFileStore(
      repo.client,
      config.supabaseStorageBucket,
      config.ffprobePath
    );
    return { repo, fileStore };
  }

  const repo = new SqliteRepository(config.sqlitePath, config.inactivityTimeoutMs);
  const fileStore = new LocalAudioFileStore(config.localUploadDir, config.ffprobePath);
  return { repo, fileStore };
}

export function createAppContext(
  config: ApiConfig,
  overrides?: {
    repo?: DataRepository;
    fileStore?: AudioFileStore;
    providers?: ProviderRegistry;
  }
): AppContext {
  const storage =
    overrides?.repo && overrides?.fileStore
      ? { repo: overrides.repo, fileStore: overrides.fileStore }
      : createStorage(config);

  const providers = overrides?.providers ?? new ProviderRegistry(config);
  const hub = new RealtimeHub(storage.repo, config, providers);

  const app = express();
  app.set('trust proxy', 1);

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(
    cors({
      origin: config.appUrl,
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(attachSessionMiddleware(config));

  // Health check endpoint (always accessible for Railway / Render / VPS monitoring)
  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      botOnline: hub.isBotOnline(),
      uptimeMs: hub.getUptimeMs(),
      storageDriver: config.storageDriver,
      timestamp: new Date().toISOString(),
    });
  });

  const apiLimiter = createRateLimiter(config.rateLimitWindowMs, config.rateLimitMaxRequests);
  app.use('/api/auth', apiLimiter, createAuthRouter(config, hub));
  app.use('/api/music', apiLimiter, createMusicRouter(providers, hub, config));
  app.use(
    '/api/guilds',
    apiLimiter,
    createGuildsRouter(config, storage.repo, storage.fileStore, hub, providers)
  );
  app.use(
    '/api/internal',
    createInternalRouter(config, storage.repo, storage.fileStore, providers, hub)
  );

  // Serve built frontend in single-service deployments if present
  const webDist = path.resolve(process.cwd(), '../web/dist');
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get(/^(?!\/api|\/ws|\/health).*/, (_req, res) => {
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  // Error handler (multer, JSON parse, unexpected errors)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Erro interno do servidor.';
    const status = (err as { status?: number })?.status ?? 400;
    res.status(status).json({ error: message });
  });

  const server = http.createServer(app);
  const botWss = new WebSocketServer({ noServer: true });
  const clientWss = new WebSocketServer({ noServer: true });

  hub.attachWebSockets(botWss, clientWss);

  server.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url ?? '').split('?')[0];
    if (urlPath === '/ws/bot') {
      botWss.handleUpgrade(request, socket, head, (ws) => {
        botWss.emit('connection', ws, request);
      });
    } else if (urlPath === '/ws/client') {
      clientWss.handleUpgrade(request, socket, head, (ws) => {
        clientWss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  return {
    app,
    server,
    repo: storage.repo,
    fileStore: storage.fileStore,
    hub,
    providers,
    close: async () => {
      await new Promise<void>((resolve) => {
        botWss.close(() => {
          clientWss.close(() => {
            server.close(() => resolve());
          });
        });
      });
      if ('close' in storage.repo && typeof storage.repo.close === 'function') {
        storage.repo.close();
      }
    },
  };
}
