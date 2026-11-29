import { describe, expect, it } from 'vitest';
import { accountInput, makeManager, ROOM_A, ROOM_B, waitFor } from './helpers.js';

describe('SharedRoomController', () => {
  it('stores exactly one target room and verifies every account references it', async () => {
    const ctx = makeManager();
    try {
      const { manager } = ctx;
      manager.room.setTarget(ROOM_A);
      manager.createAccount(accountInput('Nova', 'nova'));
      manager.createAccount(accountInput('Atlas', 'atlas'));

      expect(manager.room.target).toBe(ROOM_A);
      expect(manager.room.assignAll()).toBe(2);

      const verification = manager.room.verify();
      expect(verification.ok).toBe(true);
      expect(verification.violations).toEqual([]);
      expect(manager.room.view().assignedAccounts).toBe(2);
    } finally {
      ctx.cleanup();
    }
  });

  it('reports violations when the target room changes and accounts are not reassigned', () => {
    const ctx = makeManager();
    try {
      const { manager } = ctx;
      manager.room.setTarget(ROOM_A);
      manager.createAccount(accountInput('Nova', 'nova'));
      manager.room.assignAll();
      expect(manager.room.verify().ok).toBe(true);

      manager.room.setTarget(ROOM_B);
      const verification = manager.room.verify();
      expect(verification.ok).toBe(false);
      expect(verification.violations.length).toBe(1);
      expect(verification.violations[0]).toContain('not assigned');

      manager.room.assignAll();
      expect(manager.room.verify().ok).toBe(true);
      expect(manager.room.target).toBe(ROOM_B);
    } finally {
      ctx.cleanup();
    }
  });

  it('refuses to mark a live session as verified while it sits in a different room', async () => {
    const ctx = makeManager();
    try {
      const { manager } = ctx;
      manager.room.setTarget(ROOM_A);
      manager.createAccount(accountInput('Nova', 'nova'));
      manager.room.assignAll();
      await manager.startAll();

      await waitFor(() => manager.state().stats.connected === 1);
      expect(manager.room.verify().ok).toBe(true);

      manager.room.setTarget(ROOM_B);
      const verification = manager.room.verify();
      expect(verification.ok).toBe(false);
      expect(verification.violations.join(' ')).toContain('instead of');

      // Reassigning to the new shared room stops the stale session.
      manager.room.assignAll();
      await waitFor(() => manager.state().stats.connected === 0);
      expect(manager.room.verify().ok).toBe(true);
    } finally {
      await ctx.manager.stopAll().catch(() => undefined);
      ctx.cleanup();
    }
  });

  it('rejects malformed room URLs', () => {
    const ctx = makeManager();
    try {
      expect(() => ctx.manager.room.setTarget('not-a-url')).toThrow(/valid absolute URL/);
      expect(() => ctx.manager.room.setTarget('ftp://example.com/room')).toThrow(/http or https/);
      expect(ctx.manager.room.target).toBeNull();
    } finally {
      ctx.cleanup();
    }
  });
});