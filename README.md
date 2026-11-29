# Free4Talk Multi-Account Same-Room Manager

Manage multiple authorized Free4Talk accounts that all participate in **one shared room**, from a
single dashboard. Each account gets an isolated session (its own credentials, cookie jar, storage
partition and conversation context); the only shared state is the target room URL.

> **Integration status — read this first**
>
> Direct Free4Talk integration is **not implemented**. Free4Talk publishes no public/documented API
> for joining a room programmatically, and automating an authenticated browser session would require
> defeating CAPTCHA and anti-automation controls. This project does not do that.
>
> The application therefore ships with a **private multi-account simulation** (in-process room hub)
> that exercises the complete management layer: accounts, shared-room assignment, isolated sessions,
> AI personalities, live dashboard, persistence, monitoring, reconnection and tests.
>
> The real adapter (`Free4TalkHttpAdapter`) reports itself unavailable and **refuses to connect**, so
> the dashboard can never claim an account joined Free4Talk unless a connection was actually
> confirmed. A session is only marked `connected` after the adapter returns an explicit
> `ack.confirmed === true` following a verified join.

---

## Quick start

```bash
npm install          # installs server + web workspaces
npm run dev          # API on http://127.0.0.1:8787 + Vite dashboard on http://127.0.0.1:5173
```

Production-style (single process, dashboard served by the API):

```bash
npm run build        # builds web/ into web/dist
npm start            # http://127.0.0.1:8787
```

Tests and type checks:

```bash
npm test             # 29 tests (unit + HTTP/WebSocket integration)
npm run typecheck
```

Requires **Node.js >= 22.5** (uses the built-in `node:sqlite`; no native build step).

---

## Features

| Requirement | Where it lives |
| --- | --- |
| Add multiple authorized accounts, configure each independently | `AccountService`, account dialog |
| One target room for all accounts | `SharedRoomController` |
| Assign multiple accounts to that exact room | `POST /api/room/assign` |
| Isolated session manager per account | `AccountSession` (one instance per account) |
| Session status, personality, language, health, last activity | `SessionSnapshot` |
| Start / stop / pause individual sessions | `POST /api/sessions/:id/{start,stop,pause}` |
| Start all / stop all / pause all | `POST /api/sessions/{start-all,stop-all,pause-all}` |
| Independent AI personalities and contexts | `PersonalityEngine`, per-account queue |
| Live dashboard over WebSocket | `ws` hub + `useDashboard` hook |
| Persistent configuration | SQLite (`accounts`, `account_secrets`, `room_config`, `sessions`, `messages`, `activity_logs`) |
| Connection monitoring, safe reconnection, error handling | `ConnectionMonitor`, heartbeat + backoff in `AccountSession` |
| Activity logs | `ActivityLog` (SQLite + ring buffer + WS stream) |

---

## Architecture

```
web/  React 19 + TypeScript + Vite
  App.tsx                 dashboard shell
  hooks/useDashboard.ts   HTTP snapshot + WebSocket live updates (debounced refetch)
  components/             RoomPanel, AccountRow, AccountDialog, Transcript, ActivityLog, StatCard

server/  Node.js + TypeScript (no framework; node:http + ws)
  orchestrator.ts         Manager: wires every subsystem, exposes use cases
  account-service.ts      account CRUD + validation + room assignment
  vault.ts                AES-256-GCM per-account secret storage (random IV + auth tag per row)
  session-manager.ts      AccountSession (isolated) + SessionManager (bulk operations)
  shared-room-controller.ts  the ONE target room, assignment, verification, recovery
  monitor.ts              heartbeat sweep + simulated room ambience
  personality-engine.ts   deterministic template-based replies per personality/language
  personalities.ts        6 independent personalities (voice, topics, proficiency, behaviour)
  message-store.ts        de-duplicated room transcript
  logger.ts               activity log (SQLite + subscribers)
  db.ts                   SQLite schema/migrations via node:sqlite
  adapters/
    types.ts              adapter contract + SessionContext + IntegrationUnavailableError
    simulated.ts          SimulatedRoomHub + SimulatedFree4TalkAdapter (confirmed membership)
    free4talk-http.ts     real-integration placeholder (always refuses, documented)
  http/server.ts          REST routes, WebSocket endpoint, static hosting
```

### Isolation model

* Every account owns a `SessionContext` (`contextId`, private `cookieJar`, private `storage`).
  The adapter receives that object and nothing else; contexts are never shared or copied between
  accounts.
* Credentials are encrypted per account (`account_secrets`, AES-256-GCM, unique IV/tag) and are
  never returned by the API.
* Conversation state (pending messages, RNG stream, token bucket) lives on the `AccountSession`
  instance. Personalities are stateless definitions.
* The only cross-account state is the target room URL owned by `SharedRoomController`.

### Same-room invariant

`SharedRoomController.verify()` fails when:

* no target room is configured;
* an account is not assigned to the target room;
* a live/paused session is connected to a different room.

Changing the target room does **not** silently move live sessions: `assignAll()` stops sessions that
are in a different room and reassigns accounts, so the dashboard never shows a session as
"connected to the shared room" when it is not.

### Connection confirmation

`AccountSession.start()`:

1. requires credentials, an assigned room and a configured target room;
2. creates a fresh isolated context;
3. calls `adapter.connect(...)`;
4. **rejects the connection unless `ack.confirmed === true`**;
5. only then sets status `connected`, starts heartbeats and the reply loop.

An account that is not assigned to the shared room fails with
`account is not assigned to the shared room` and is never shown as connected.

Heartbeats run on an interval; after N consecutive failures the session is marked `disconnected`
and reconnects with linear backoff (bounded by `reconnectMaxAttempts`). `Recover` performs an
explicit stop/start.

---

## Configuration

| Env var | Default | Purpose |
| --- | --- | --- |
| `F4T_PORT` | `8787` | API/UI port |
| `F4T_HOST` | `127.0.0.1` | Bind address |
| `F4T_DATA_DIR` | `server/data` | SQLite + master key location |
| `F4T_DB_PATH` | `$F4T_DATA_DIR/free4talk-manager.db` | SQLite file |
| `F4T_INTEGRATION_MODE` | `simulation` | `simulation` or `free4talk` (unavailable) |
| `F4T_MASTER_KEY` | generated | Base64 32-byte key; otherwise `master.key` (mode 0600) is created |
| `F4T_AMBIENT` | `2` | Simulated bystanders per room |
| `F4T_HEARTBEAT_MS` | `4000` | Heartbeat interval |
| `F4T_HEARTBEAT_FAILURES` | `3` | Failures before a disconnect is declared |
| `F4T_RECONNECT_MAX` | `5` | Max automatic reconnect attempts |
| `F4T_RECONNECT_BACKOFF_MS` | `2000` | Base backoff (multiplied by attempt) |
| `F4T_WEB_DIST` | `web/dist` | Static dashboard directory |

---

## HTTP API

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health + adapter availability |
| `GET` | `/api/state` | Full dashboard snapshot |
| `GET` | `/api/personalities` | Available personalities |
| `GET` | `/api/accounts` | Accounts with session snapshots |
| `POST` | `/api/accounts` | Create account (encrypted secret) |
| `PATCH` | `/api/accounts/:id` | Update account/personality/language/credentials |
| `DELETE` | `/api/accounts/:id` | Delete account and its session |
| `PUT` | `/api/room` | Set the one target room (`{"url": "..."}`) |
| `POST` | `/api/room/assign` | Assign all (or `{"accountId": "..."}`) to the target room |
| `GET` | `/api/room/verify` | Same-room verification report |
| `POST` | `/api/sessions/start-all` | Start every session |
| `POST` | `/api/sessions/stop-all` | Stop every session |
| `POST` | `/api/sessions/pause-all` | Pause every live session |
| `POST` | `/api/sessions/:id/start` | Start one session |
| `POST` | `/api/sessions/:id/stop` | Stop one session |
| `POST` | `/api/sessions/:id/pause` | Pause/resume one session |
| `POST` | `/api/sessions/:id/recover` | Stop + start one session |
| `POST` | `/api/sessions/:id/simulate-drop` | Simulation only: force a transport drop |
| `DELETE` | `/api/messages` | Clear the transcript |
| `WS` | `/ws` | Live events (`snapshot`, `session.status`, `account.*`, `room.updated`) |

Errors: `400` validation, `503` integration unavailable, `500` unexpected.

---

## Testing

```bash
npm test
```

Coverage includes:

* secret vault isolation, overwrite/delete, tamper detection;
* simulated room membership confirmation, same-room delivery, cross-room isolation;
* per-account context/cookie/storage isolation and no secret leakage through the API;
* shared-room verification, target changes, stale-session detection;
* personality differentiation, determinism, language/proficiency behaviour;
* disconnect detection, automatic reconnect, pause/resume, recover, stop-all;
* HTTP CRUD + room + session flows and a live WebSocket snapshot/event test;
* proof that the unavailable real adapter yields `error`, never `connected`.

---

## Extending with a real integration

Implement `Free4TalkAdapter` in `server/src/adapters/` and select it in `Manager`:

```ts
connect(params: ConnectParams): Promise<AdapterConnection>
```

Rules for any real adapter:

1. return `ack.confirmed = true` **only** after the platform confirms the join;
2. use `params.context` exclusively for cookies/storage — never a shared jar;
3. throw `IntegrationUnavailableError` when the platform cannot be used;
4. keep CAPTCHA and anti-automation controls intact.

No other layer needs to change.