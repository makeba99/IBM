import type { ActivityEvent } from './types.js';

type Subscriber = (event: ActivityEvent) => void;

/** Minimal typed pub/sub used to push live updates to WebSocket clients. */
export class EventBus {
  private readonly subscribers = new Set<Subscriber>();

  emit(type: ActivityEvent['type'], payload: unknown): void {
    const event: ActivityEvent = { type, ts: Date.now(), payload };
    for (const sub of this.subscribers) {
      try {
        sub(event);
      } catch {
        /* one bad subscriber must not break the bus */
      }
    }
  }

  subscribe(sub: Subscriber): () => void {
    this.subscribers.add(sub);
    return () => this.subscribers.delete(sub);
  }
}