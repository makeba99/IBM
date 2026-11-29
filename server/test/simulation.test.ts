import { beforeEach, describe, expect, it } from 'vitest';
import { SimulatedFree4TalkAdapter, SimulatedRoomHub } from '../src/adapters/simulated.js';
import { createSessionContext } from '../src/adapters/types.js';
import { ROOM_A, ROOM_B } from './helpers.js';

function connectParams(accountId: string, roomUrl: string, contextId: string) {
  const context = createSessionContext(contextId);
  return {
    adapter: new SimulatedFree4TalkAdapter({ hub }),
    params: {
      accountId,
      label: accountId,
      roomUrl,
      secret: null,
      context,
      isAI: true,
    },
    context,
  };
}

let hub = new SimulatedRoomHub();

beforeEach(() => {
  hub = new SimulatedRoomHub();
});

describe('SimulatedFree4TalkAdapter', () => {
  it('only confirms a join after the room hub records membership', async () => {
    const { adapter, params } = connectParams('acc_1', ROOM_A, 'ctx_1');
    const connection = await adapter.connect(params);

    expect(connection.ack.confirmed).toBe(true);
    expect(hub.member(ROOM_A, connection.ack.memberId)).toBeDefined();
    expect(hub.memberCount(ROOM_A)).toBe(1);

    await connection.close();
    expect(hub.memberCount(ROOM_A)).toBe(0);
  });

  it('never delivers messages across different rooms', async () => {
    const a = connectParams('acc_a', ROOM_A, 'ctx_a');
    const b = connectParams('acc_b', ROOM_B, 'ctx_b');
    const connA = await a.adapter.connect(a.params);
    const connB = await b.adapter.connect(b.params);

    const received: string[] = [];
    connB.onMessage((m) => received.push(m.content));
    connA.onMessage((m) => received.push(`self:${m.content}`));

    await connA.send('hello from alpha');

    expect(received).toEqual([]);
    expect(hub.memberCount(ROOM_A)).toBe(1);
    expect(hub.memberCount(ROOM_B)).toBe(1);

    await connA.close();
    await connB.close();
  });

  it('delivers to every account in the same room except the sender', async () => {
    const a = connectParams('acc_a', ROOM_A, 'ctx_a');
    const b = connectParams('acc_b', ROOM_A, 'ctx_b');
    const c = connectParams('acc_c', ROOM_A, 'ctx_c');
    const connA = await a.adapter.connect(a.params);
    const connB = await b.adapter.connect(b.params);
    const connC = await c.adapter.connect(c.params);

    const seenB: string[] = [];
    const seenC: string[] = [];
    connB.onMessage((m) => seenB.push(m.content));
    connC.onMessage((m) => seenC.push(m.content));

    await connA.send('shared room message');

    expect(seenB).toEqual(['shared room message']);
    expect(seenC).toEqual(['shared room message']);

    await connA.close();
    await connB.close();
    await connC.close();
  });

  it('gives every account its own cookie jar and storage', async () => {
    const a = connectParams('acc_a', ROOM_A, 'ctx_a');
    const b = connectParams('acc_b', ROOM_A, 'ctx_b');
    const connA = await a.adapter.connect(a.params);
    const connB = await b.adapter.connect(b.params);

    a.context.cookieJar.set('session', 'a-cookie');
    a.context.storage.set('theme', 'dark');

    expect(connA.contextId).toBe('ctx_a');
    expect(connB.contextId).toBe('ctx_b');
    expect(b.context.cookieJar.size).toBe(0);
    expect(b.context.storage.size).toBe(0);
    expect(connA.context.cookieJar.get('session')).toBe('a-cookie');
    expect(connB.context.cookieJar.get('session')).toBeUndefined();

    await connA.close();
    await connB.close();
  });

  it('reports unhealthy once the member is removed from the room', async () => {
    const a = connectParams('acc_a', ROOM_A, 'ctx_a');
    const conn = await a.adapter.connect(a.params);
    expect((await conn.health()).ok).toBe(true);

    hub.disconnect(ROOM_A, conn.ack.memberId);
    const health = await conn.health();
    expect(health.ok).toBe(false);

    await conn.close();
  });
});