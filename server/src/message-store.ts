import { randomUUID } from 'node:crypto';
import type { Store } from './db.js';
import type { AdapterMessage } from './adapters/types.js';
import type { ChatMessage } from './types.js';

type Subscriber = (message: ChatMessage) => void;

/** Room transcript, de-duplicated by message id (sender and receivers both record). */
export class MessageStore {
  private readonly subscribers = new Set<Subscriber>();

  constructor(
    private readonly store: Store,
    private readonly maxMessages: number,
  ) {}

  record(input: {
    id?: string;
    roomUrl: string;
    accountId: string | null;
    authorLabel: string;
    isAI: boolean;
    content: string;
    kind?: 'chat' | 'system';
  }): ChatMessage {
    const message: ChatMessage = {
      id: input.id ?? `msg_${randomUUID()}`,
      roomUrl: input.roomUrl,
      accountId: input.accountId,
      authorLabel: input.authorLabel,
      isAI: input.isAI,
      content: input.content,
      createdAt: Date.now(),
      kind: input.kind ?? 'chat',
    };

    this.store.db
      .prepare(
        `INSERT OR IGNORE INTO messages (id, room_url, account_id, author_label, is_ai, content, kind, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        message.id,
        message.roomUrl,
        message.accountId,
        message.authorLabel,
        message.isAI ? 1 : 0,
        message.content,
        message.kind,
        message.createdAt,
      );

    this.trim();
    for (const sub of this.subscribers) {
      try {
        sub(message);
      } catch {
        /* ignore */
      }
    }
    return message;
  }

  recordAdapterMessage(message: AdapterMessage, accountId: string | null): ChatMessage {
    return this.record({
      id: message.id,
      roomUrl: message.roomUrl,
      accountId,
      authorLabel: message.authorLabel,
      isAI: message.isAI,
      content: message.content,
    });
  }

  recent(limit = 80): ChatMessage[] {
    const rows = this.store.db
      .prepare(
        `SELECT id, room_url, account_id, author_label, is_ai, content, kind, created_at
         FROM messages ORDER BY created_at DESC LIMIT ?`,
      )
      .all(limit) as Array<{
      id: string;
      room_url: string;
      account_id: string | null;
      author_label: string;
      is_ai: number;
      content: string;
      kind: string;
      created_at: number;
    }>;

    return rows
      .map((r) => ({
        id: r.id,
        roomUrl: r.room_url,
        accountId: r.account_id,
        authorLabel: r.author_label,
        isAI: r.is_ai === 1,
        content: r.content,
        kind: r.kind === 'system' ? ('system' as const) : ('chat' as const),
        createdAt: r.created_at,
      }))
      .reverse();
  }

  clear(): void {
    this.store.db.prepare('DELETE FROM messages').run();
  }

  subscribe(sub: Subscriber): () => void {
    this.subscribers.add(sub);
    return () => this.subscribers.delete(sub);
  }

  private trim(): void {
    this.store.db
      .prepare(
        `DELETE FROM messages WHERE id NOT IN (
           SELECT id FROM messages ORDER BY created_at DESC LIMIT ?
         )`,
      )
      .run(this.maxMessages);
  }
}