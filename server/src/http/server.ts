import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import type { Manager } from '../orchestrator.js';
import { ValidationError } from '../account-service.js';
import { IntegrationUnavailableError } from '../adapters/types.js';
import type { ActivityEvent } from '../types.js';

const MAX_BODY_BYTES = 1_000_000;

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

interface RouteContext {
  params: string[];
  body: any;
  query: URLSearchParams;
}

type Handler = (ctx: RouteContext) => Promise<unknown> | unknown;

interface Route {
  method: string;
  pattern: RegExp;
  handler: Handler;
}

function json(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw new ValidationError('request body too large');
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (raw === '') return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new ValidationError('request body must be valid JSON');
  }
}

export interface AppServer {
  server: Server;
  wss: WebSocketServer;
  close(): Promise<void>;
}

export function createAppServer(manager: Manager, webDistDir: string): AppServer {
  const routes: Route[] = [];
  const on = (method: string, path: string, handler: Handler): void => {
    const keys: string[] = [];
    const pattern = new RegExp(
      `^${path
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/:([A-Za-z]+)/g, (_m, key: string) => {
          keys.push(key);
          return '([^/]+)';
        })}$`,
    );
    routes.push({ method, pattern, handler: async (ctx) => handler({ ...ctx, params: keys.map((k, i) => ctx.params[i] ?? '') }) });
    // store keys on the regex for param extraction
    (pattern as RegExp & { keys?: string[] }).keys = keys;
  };

  // ------------------------------------------------------------------ health
  on('GET', '/api/health', () => ({
    ok: true,
    uptimeSeconds: Math.round(process.uptime()),
    integration: manager.config.integrationMode,
    adapter: manager.adapter.id,
    adapterAvailable: manager.adapter.available,
  }));

  on('GET', '/api/state', () => manager.state());
  on('GET', '/api/personalities', () => manager.personalities());
  on('GET', '/api/integration', () => ({
    mode: manager.config.integrationMode,
    adapterId: manager.adapter.id,
    available: manager.adapter.available,
    note: manager.adapter.description,
  }));

  // ---------------------------------------------------------------- accounts
  on('GET', '/api/accounts', () => ({ accounts: manager.state().accounts }));

  on('POST', '/api/accounts', async (ctx) => {
    const account = manager.createAccount(ctx.body ?? {});
    return { account };
  });

  on('PATCH', '/api/accounts/:id', async (ctx) => {
    const account = manager.updateAccount(ctx.params[0]!, ctx.body ?? {});
    return { account };
  });

  on('DELETE', '/api/accounts/:id', async (ctx) => {
    await manager.deleteAccount(ctx.params[0]!);
    return { ok: true };
  });

  // -------------------------------------------------------------------- room
  on('PUT', '/api/room', async (ctx) => {
    const url = ctx.body?.url ?? null;
    return manager.setTargetRoom(typeof url === 'string' ? url : null);
  });

  on('POST', '/api/room/assign', async (ctx) => {
    const accountId = ctx.body?.accountId;
    if (typeof accountId === 'string' && accountId !== '') return manager.assignAccount(accountId);
    return manager.assignAll();
  });

  on('GET', '/api/room/verify', () => manager.room.verify());

  // ---------------------------------------------------------------- sessions
  on('POST', '/api/sessions/start-all', () => manager.startAll());
  on('POST', '/api/sessions/stop-all', () => manager.stopAll());
  on('POST', '/api/sessions/pause-all', () => manager.pauseAll());
  on('POST', '/api/sessions/:id/start', async (ctx) => manager.startOne(ctx.params[0]!));
  on('POST', '/api/sessions/:id/stop', async (ctx) => manager.stopOne(ctx.params[0]!));
  on('POST', '/api/sessions/:id/pause', async (ctx) => manager.pauseOne(ctx.params[0]!));
  on('POST', '/api/sessions/:id/recover', async (ctx) => manager.recoverOne(ctx.params[0]!));
  on('POST', '/api/sessions/:id/simulate-drop', async (ctx) => manager.simulateDrop(ctx.params[0]!));

  // ---------------------------------------------------------------- messages
  on('DELETE', '/api/messages', () => manager.clearMessages());

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method ?? 'GET';

    if (method === 'OPTIONS') {
      res.writeHead(204, corsHeaders());
      res.end();
      return;
    }

    for (const route of routes) {
      if (route.method !== method) continue;
      const match = route.pattern.exec(url.pathname);
      if (!match) continue;
      const keys = (route.pattern as RegExp & { keys?: string[] }).keys ?? [];
      const params = keys.map((_, i) => decodeURIComponent(match[i + 1] ?? ''));
      try {
        const body = method === 'GET' || method === 'DELETE' ? {} : await readBody(req);
        const result = await route.handler({ params, body, query: url.searchParams });
        json(res, 200, result);
      } catch (error) {
        const status = error instanceof ValidationError ? 400 : error instanceof IntegrationUnavailableError ? 503 : 500;
        if (status === 500) manager.log.error('http', error instanceof Error ? error.message : String(error));
        json(res, status, {
          error: error instanceof Error ? error.message : String(error),
          code: (error as { code?: string }).code ?? 'ERROR',
        });
      }
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      json(res, 404, { error: `no route for ${method} ${url.pathname}` });
      return;
    }

    await serveStatic(req, res, url.pathname, webDistDir);
  });

  const wss = new WebSocketServer({ server, path: '/ws' });
  const clients = new Set<WebSocket>();

  wss.on('connection', (socket) => {
    clients.add(socket);
    socket.send(JSON.stringify({ type: 'snapshot', ts: Date.now(), payload: manager.state() }));

    socket.on('message', (raw) => {
      // The dashboard is read-only over WS; commands go through HTTP.
      try {
        const parsed = JSON.parse(raw.toString()) as { type?: string };
        if (parsed.type === 'ping') socket.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      } catch {
        /* ignore malformed frames */
      }
    });

    socket.on('error', () => clients.delete(socket));
    socket.on('close', () => clients.delete(socket));
  });

  const unsubscribe = manager.events.subscribe((event: ActivityEvent) => {
    const frame = JSON.stringify(event);
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) client.send(frame);
    }
  });

  const keepAlive = setInterval(() => {
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) client.ping();
    }
  }, 30_000);
  keepAlive.unref?.();

  return {
    server,
    wss,
    async close() {
      clearInterval(keepAlive);
      unsubscribe();
      for (const client of clients) client.close();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function corsHeaders(): Record<string, string> {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
    'access-control-allow-headers': 'content-type',
  };
}

async function serveStatic(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  rootDir: string,
): Promise<void> {
  const requested = pathname === '/' ? '/index.html' : pathname;
  const safePath = normalize(requested).replace(/^(\.\.[/\\])+/, '');
  let filePath = join(rootDir, safePath);

  try {
    const info = await readFile(filePath);
    res.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(filePath)] ?? 'application/octet-stream',
      'content-length': info.length,
    });
    res.end(info);
    return;
  } catch {
    // fall through to SPA index
  }

  try {
    const index = await readFile(join(rootDir, 'index.html'));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(index);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(
      'Web dashboard not built yet. Run `npm run build` or use `npm run dev` (Vite on http://127.0.0.1:5173).',
    );
  }
  void req;
}