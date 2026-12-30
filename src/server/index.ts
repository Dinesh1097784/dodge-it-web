import fs from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { Hono } from 'hono';
import { mergeServerDeps, type ServerDeps } from './lib/deps.js';
import {
  defaultRealtimeBus,
  defaultStore,
  extractUsernameFromHeaders,
  requestUserStorage,
} from './lib/store.js';
import { createAuthRoutes } from './routes/auth.js';
import { createBoardRoutes } from './routes/board.js';
import { createBrawlRankRoutes } from './routes/brawlRank.js';
import { createDailyRoutes } from './routes/daily.js';
import { createPhase0Routes } from './routes/phase0.js';
import { createProgressionRoutes } from './routes/progression.js';
import { createRoomRoutes } from './routes/room.js';
import { createRunRoutes } from './routes/run.js';
import { createSkillsRoutes } from './routes/skills.js';
import { attachBrawlWebSocketServer } from './ws/server.js';

export type {
  RedditAdapter,
  RedditPostRef,
  RealtimeAdapter,
  RedisStore,
  RedisZEntry,
  RedisZRangeOptions,
  RequestContextAdapter,
  ServerDeps,
} from './lib/deps.js';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

export function createApp(overrides?: Partial<ServerDeps>): Hono {
  const deps = mergeServerDeps(overrides);
  const app = new Hono();

  app.get('/api/health', (c) => c.json({ ok: true, nowMs: deps.now() }));

  app.route('/api/auth', createAuthRoutes(deps));
  app.route('/api/skills', createSkillsRoutes(deps));
  app.route('/api/progression', createProgressionRoutes(deps));
  app.route('/api/brawl/rank', createBrawlRankRoutes(deps));
  app.route('/api', createBoardRoutes(deps));
  app.route('/api/run', createRunRoutes(deps));
  app.route('/api/room', createRoomRoutes(deps));
  app.route('/api/phase0', createPhase0Routes(deps));

  const dailyRoutes = createDailyRoutes(deps);
  app.route('/api', dailyRoutes.api);
  app.route('/internal', dailyRoutes.internal);

  return app;
}

function tryServeStatic(req: IncomingMessage, res: ServerResponse, clientDir: string): boolean {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return false;

  const rawUrl = req.url || '/';
  const pathname = rawUrl.split('?')[0];
  if (pathname.startsWith('/api/') || pathname.startsWith('/internal/') || pathname === '/ws') {
    return false;
  }

  let safeRel = path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.(\/|\\|$))+/, '');
  if (safeRel === '/' || safeRel === '\\' || safeRel === '') {
    safeRel = 'index.html';
  }
  const fullPath = path.join(clientDir, safeRel);
  if (!fullPath.startsWith(clientDir)) return false;

  let target = fullPath;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    // SPA fallback for client routes without extension
    if (!path.extname(safeRel)) {
      target = path.join(clientDir, 'index.html');
      if (!fs.existsSync(target)) return false;
    } else {
      return false;
    }
  }

  const ext = path.extname(target).toLowerCase();
  const stat = fs.statSync(target);
  const totalSize = stat.size;
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  if (ext === '.html') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  }
  const rangeHeader = req.headers.range;
  if (rangeHeader && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (match) {
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(totalSize - 1, Number.parseInt(match[2], 10)) : totalSize - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < totalSize) {
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
        res.setHeader('Content-Length', String(end - start + 1));
        if (method === 'HEAD') {
          res.end();
          return true;
        }
        fs.createReadStream(target, { start, end }).pipe(res);
        return true;
      }
    }
  }
  res.statusCode = 200;
  res.setHeader('Content-Length', String(totalSize));
  if (method === 'HEAD') {
    res.end();
    return true;
  }
  fs.createReadStream(target).pipe(res);
  return true;
}

/**
 * Adapts Node's `(IncomingMessage, ServerResponse)` listener to Hono's Web Fetch `app.fetch`
 * and populates AsyncLocalStorage user identity from cookies / headers.
 */
export function createNodeRequestListener(
  app: Hono,
  staticDir?: string,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      if (staticDir && tryServeStatic(req, res, staticDir)) {
        return;
      }

      const username = extractUsernameFromHeaders(req.headers);

      await requestUserStorage.run({ username: username ?? undefined }, async () => {
        const protoHeader = req.headers['x-forwarded-proto'];
        const proto = Array.isArray(protoHeader)
          ? protoHeader[0] || 'http'
          : protoHeader || 'http';
        const host = req.headers.host || 'localhost';
        const url = new URL(req.url || '/', `${proto}://${host}`);

        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) {
          if (value === undefined) continue;
          if (Array.isArray(value)) {
            for (const item of value) headers.append(key, item);
          } else {
            headers.set(key, value);
          }
        }

        const method = (req.method || 'GET').toUpperCase();
        let body: BodyInit | undefined;
        if (method !== 'GET' && method !== 'HEAD') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
          }
          if (chunks.length > 0) {
            body = new Uint8Array(Buffer.concat(chunks));
          }
        }

        const request = new Request(url.toString(), {
          method,
          headers,
          body,
        });

        const response = await app.fetch(request);

        res.statusCode = response.status;
        response.headers.forEach((value, key) => {
          if (key.toLowerCase() === 'set-cookie') return;
          res.setHeader(key, value);
        });
        const getSetCookie = (
          response.headers as Headers & { getSetCookie?: () => string[] }
        ).getSetCookie;
        if (typeof getSetCookie === 'function') {
          const cookies = getSetCookie.call(response.headers);
          if (cookies.length > 0) {
            res.setHeader('set-cookie', cookies);
          }
        }

        if (method === 'HEAD' || !response.body) {
          res.end();
          return;
        }

        const buffer = Buffer.from(await response.arrayBuffer());
        res.end(buffer);
      });
    } catch (err) {
      console.error('Unhandled server request error:', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('content-type', 'application/json');
      }
      if (!res.writableEnded) {
        res.end(JSON.stringify({ ok: false, error: 'Internal server error' }));
      }
    }
  };
}

const isTestEnv = Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test';

if (!isTestEnv) {
  const port = Number(process.env.PORT) || 3000;
  const clientDir = path.resolve(process.cwd(), 'dist', 'client');
  const app = createApp();
  const server = createServer(createNodeRequestListener(app, clientDir));
  const wsHandle = attachBrawlWebSocketServer(server, {
    realtimeBus: defaultRealtimeBus,
    redis: defaultStore,
  });

  server.on('error', (err) => {
    console.error('Standalone server error:', err);
  });

  const shutdown = () => {
    defaultStore.flushSync();
    wsHandle.close();
    server.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(port, () => {
    console.log(`DODGE IT standalone server listening on localhost:${port}`);
  });
}
