import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createAppServer, type AppServer } from '../src/http/server.js';
import { accountInput, makeManager, ROOM_A, type TestContext } from './helpers.js';

let ctx: TestContext;
let app: AppServer;
let base = '';

beforeAll(async () => {
  ctx = makeManager();
  const { manager } = ctx;
  await manager.start();
  app = createAppServer(manager, '/nonexistent-web-dist');
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await app.close();
  await ctx.manager.stop();
  ctx.cleanup();
});

async function call(path: string, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, init);
  const body = await res.json();
  return { status: res.status, body: body as any };
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

async function pollState(predicate: (state: any) => boolean, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  let last: any = null;
  while (Date.now() < deadline) {
    last = (await call('/api/state')).body;
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`pollState timed out; last stats: ${JSON.stringify(last?.stats)}`);
}

describe('HTTP API', () => {
  it('serves health and an empty dashboard', async () => {
    const health = await call('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);
    expect(health.body.adapterAvailable).toBe(true);

    const state = await call('/api/state');
    expect(state.body.stats.totalAccounts).toBe(0);
    expect(state.body.integration.mode).toBe('simulation');
  });

  it('creates accounts, assigns one shared room, starts sessions and reports confirmed connections', async () => {
    const created = await call(
      '/api/accounts',
      post(accountInput('Nova', 'nova', { secret: { cookie: 'api-cookie' } })),
    );
    expect(created.status).toBe(200);
    const novaId = created.body.account.id as string;
    expect(created.body.account.hasSecret).toBe(true);
    expect(JSON.stringify(created.body)).not.toContain('api-cookie');

    await call('/api/accounts', post(accountInput('Atlas', 'atlas')));

    const room = await call('/api/room', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: ROOM_A }),
    });
    expect(room.status).toBe(200);
    expect(room.body.room.targetRoomUrl).toBe(ROOM_A);

    const assigned = await call('/api/room/assign', post({}));
    expect(assigned.body.room.assignedAccounts).toBe(2);
    expect(assigned.body.room.verified).toBe(true);

    const started = await call('/api/sessions/start-all', post({}));
    expect(started.status).toBe(200);

    await pollState((s) => s.stats.connected === 2);

    const state = await call('/api/state');
    expect(state.body.stats.connected).toBe(2);
    expect(state.body.stats.activeAI).toBe(2);
    expect(state.body.room.connectedAccounts).toBe(2);
    expect(state.body.accounts.every((a: any) => a.session.roomMatchesTarget)).toBe(true);
    expect(state.body.accounts.every((a: any) => a.session.contextId)).toBe(true);

    const stopped = await call('/api/sessions/stop-all', post({}));
    expect(stopped.body.stats.connected).toBe(0);

    const removed = await call(`/api/accounts/${novaId}`, { method: 'DELETE' });
    expect(removed.status).toBe(200);
    const after = await call('/api/state');
    expect(after.body.stats.totalAccounts).toBe(1);
  });

  it('rejects invalid input with 400 and unknown accounts with 400', async () => {
    const badRoom = await call('/api/room', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'nope' }),
    });
    expect(badRoom.status).toBe(400);

    const badAccount = await call('/api/accounts', post({ label: '' }));
    expect(badAccount.status).toBe(400);

    const unknown = await call('/api/sessions/does-not-exist/start', post({}));
    expect(unknown.status).toBe(400);
  });

  it('pushes a live snapshot over WebSocket', async () => {
    const { port } = app.server.address() as AddressInfo;
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);

    const first = await new Promise<{ type: string; payload: any }>((resolve, reject) => {
      socket.on('message', (raw) => resolve(JSON.parse(raw.toString())));
      socket.on('error', reject);
    });

    expect(first.type).toBe('snapshot');
    expect(first.payload.stats).toBeDefined();

    const update = new Promise<{ type: string }>((resolve) => {
      socket.on('message', (raw) => {
        const parsed = JSON.parse(raw.toString());
        if (parsed.type !== 'snapshot') resolve(parsed);
      });
    });

    await call('/api/accounts', post(accountInput('Live', 'byte')));
    const event = await update;
    expect(event.type).toBe('account.created');

    socket.close();
  });
});