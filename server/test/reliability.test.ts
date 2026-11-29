import { describe, expect, it } from 'vitest';
import { accountInput, makeManager, ROOM_A, waitFor } from './helpers.js';

describe('reliability', () => {
  it('detects a dropped connection and reconnects safely', async () => {
    const ctx = makeManager();
    try {
      const { manager } = ctx;
      manager.room.setTarget(ROOM_A);
      const account = manager.createAccount(accountInput('Nova', 'nova'));
      manager.room.assignAll();

      await manager.startOne(account.id);
      await waitFor(() => manager.state().stats.connected === 1);
      const firstContext = manager.state().accounts[0]!.session.contextId;

      await manager.simulateDrop(account.id);
      await waitFor(() => manager.state().accounts[0]!.session.status === 'disconnected');

      await waitFor(() => manager.state().stats.connected === 1, 5000);
      const recovered = manager.state().accounts[0]!;
      expect(recovered.session.status).toBe('connected');
      expect(recovered.session.reconnectAttempts).toBeGreaterThan(0);
      // The account keeps its own isolation context across reconnects.
      expect(recovered.session.contextId).toBe(firstContext);
      expect(recovered.session.roomMatchesTarget).toBe(true);
    } finally {
      await ctx.manager.stopAll().catch(() => undefined);
      ctx.cleanup();
    }
  });

  it('supports pause/resume and individual recovery', async () => {
    const ctx = makeManager();
    try {
      const { manager } = ctx;
      manager.room.setTarget(ROOM_A);
      const account = manager.createAccount(accountInput('Atlas', 'atlas'));
      manager.room.assignAll();
      await manager.startOne(account.id);
      await waitFor(() => manager.state().stats.connected === 1);

      manager.pauseOne(account.id);
      expect(manager.state().accounts[0]!.session.status).toBe('paused');

      manager.pauseOne(account.id);
      expect(manager.state().accounts[0]!.session.status).toBe('connected');

      await manager.recoverOne(account.id);
      await waitFor(() => manager.state().stats.connected === 1);
      expect(manager.state().accounts[0]!.session.status).toBe('connected');
    } finally {
      await ctx.manager.stopAll().catch(() => undefined);
      ctx.cleanup();
    }
  });

  it('stops every session at once', async () => {
    const ctx = makeManager();
    try {
      const { manager } = ctx;
      manager.room.setTarget(ROOM_A);
      manager.createAccount(accountInput('Nova', 'nova'));
      manager.createAccount(accountInput('Luna', 'luna'));
      manager.createAccount(accountInput('Byte', 'byte'));
      manager.room.assignAll();
      await manager.startAll();
      await waitFor(() => manager.state().stats.connected === 3);

      await manager.stopAll();
      const state = manager.state();
      expect(state.stats.connected).toBe(0);
      expect(state.accounts.every((a) => a.session.status === 'stopped')).toBe(true);
    } finally {
      ctx.cleanup();
    }
  });

  it('records activity logs and a confirmed room transcript', async () => {
    const ctx = makeManager();
    try {
      const { manager } = ctx;
      manager.room.setTarget(ROOM_A);
      manager.createAccount(accountInput('Echo', 'echo'));
      manager.createAccount(accountInput('Sage', 'sage'));
      manager.room.assignAll();
      await manager.startAll();
      await waitFor(() => manager.state().stats.connected === 2);
      await waitFor(() => manager.state().messages.length > 0, 5000);

      const state = manager.state();
      expect(state.logs.some((l) => l.message.includes('connected to'))).toBe(true);
      expect(state.messages.every((m) => m.roomUrl === ROOM_A)).toBe(true);
      expect(state.messages.some((m) => m.isAI)).toBe(true);
    } finally {
      await ctx.manager.stopAll().catch(() => undefined);
      ctx.cleanup();
    }
  });
});