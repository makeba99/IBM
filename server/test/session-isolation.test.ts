import { describe, expect, it } from 'vitest';
import { accountInput, makeManager, ROOM_A, waitFor } from './helpers.js';

describe('per-account session isolation', () => {
  it('creates a distinct context id and keeps credentials per account', async () => {
    const ctx = makeManager();
    try {
      const { manager } = ctx;
      manager.room.setTarget(ROOM_A);

      const nova = manager.createAccount(accountInput('Nova', 'nova', { secret: { cookie: 'nova-cookie' } }));
      const atlas = manager.createAccount(accountInput('Atlas', 'atlas', { secret: { token: 'atlas-token' } }));
      manager.room.assignAll();
      await manager.startAll();
      await waitFor(() => manager.state().stats.connected === 2);

      const state = manager.state();
      const a = state.accounts.find((x) => x.id === nova.id)!;
      const b = state.accounts.find((x) => x.id === atlas.id)!;

      expect(a.session.contextId).not.toBeNull();
      expect(b.session.contextId).not.toBeNull();
      expect(a.session.contextId).not.toBe(b.session.contextId);
      expect(a.session.sessionId).not.toBe(b.session.sessionId);
      expect(a.session.roomMatchesTarget).toBe(true);
      expect(b.session.roomMatchesTarget).toBe(true);

      // Secrets are never echoed through the API surface.
      const serialized = JSON.stringify(state);
      expect(serialized).not.toContain('nova-cookie');
      expect(serialized).not.toContain('atlas-token');

      // Each account's secret is readable only through its own id.
      const vault = (manager as unknown as { vault: { get(id: string): unknown } }).vault;
      expect(vault.get(nova.id)).toEqual({ cookie: 'nova-cookie' });
      expect(vault.get(atlas.id)).toEqual({ token: 'atlas-token' });
    } finally {
      await ctx.manager.stopAll().catch(() => undefined);
      ctx.cleanup();
    }
  });

  it('keeps conversation state independent between accounts', async () => {
    const ctx = makeManager();
    try {
      const { manager } = ctx;
      manager.room.setTarget(ROOM_A);
      manager.createAccount(accountInput('Nova', 'nova'));
      manager.createAccount(accountInput('Byte', 'byte'));
      manager.room.assignAll();
      await manager.startAll();
      await waitFor(() => manager.state().stats.connected === 2);

      const [a, b] = manager.sessions.list();
      expect(a).toBeDefined();
      expect(b).toBeDefined();
      // No shared queue or context object between sessions.
      expect((a as unknown as { queue: unknown }).queue).not.toBe(
        (b as unknown as { queue: unknown }).queue,
      );
      expect((a as unknown as { context: unknown }).context).not.toBe(
        (b as unknown as { context: unknown }).context,
      );
    } finally {
      await ctx.manager.stopAll().catch(() => undefined);
      ctx.cleanup();
    }
  });

  it('refuses to start an account that is not assigned to the shared room', async () => {
    const ctx = makeManager();
    try {
      const { manager } = ctx;
      manager.room.setTarget(ROOM_A);
      const account = manager.createAccount(accountInput('Unassigned', 'nova'));

      await manager.startOne(account.id);
      const view = manager.state().accounts[0]!;
      expect(view.session.status).toBe('error');
      expect(view.session.lastError).toMatch(/not assigned/);
      expect(manager.state().stats.connected).toBe(0);

      manager.assignAccount(account.id);
      await manager.startOne(account.id);
      await waitFor(() => manager.state().stats.connected === 1);
      expect(manager.state().accounts[0]!.session.roomMatchesTarget).toBe(true);
    } finally {
      await ctx.manager.stopAll().catch(() => undefined);
      ctx.cleanup();
    }
  });

  it('never reports connected without a confirmed join ack', async () => {
    const ctx = makeManager({ integrationMode: 'free4talk' });
    try {
      const { manager } = ctx;
      manager.room.setTarget(ROOM_A);
      manager.createAccount(accountInput('Ghost', 'echo'));
      manager.room.assignAll();

      await manager.startOne(manager.state().accounts[0]!.id);
      const account = manager.state().accounts[0]!;

      expect(account.session.status).toBe('error');
      expect(account.session.lastError).toMatch(/not implemented|no public/i);
      expect(manager.state().stats.connected).toBe(0);
      expect(manager.state().integration.adapterAvailable).toBe(false);
    } finally {
      ctx.cleanup();
    }
  });
});