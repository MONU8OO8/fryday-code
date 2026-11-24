/**
 * SSE (Server-Sent Events) bus — broadcasts live events to connected UI clients.
 *
 * Clients connect to GET /api/events (or /api/events?taskId=T-1 for one task's stream).
 *
 *   ids      every event carries a growing `id:`; the last 500 are kept. A browser that
 *            reconnects sends Last-Event-ID and is sent what it missed, in order. When what it
 *            missed is no longer kept, it is sent `{ type: "resync" }` and must load afresh.
 *   filter   a task's stream gets that task's events, plus the few that concern every page
 *            (health, scheduler, owner alerts). Other events without a task are not sent to it.
 *   pace     a heartbeat every 20 s keeps proxies and sleeping laptops from closing the stream;
 *            a client that stops reading is dropped once 1 MB waits for it, rather than
 *            holding memory without limit. Its browser reconnects and catches up by id.
 *
 * Security: the server already binds to 127.0.0.1 and Express middleware checks
 * the boot token + Origin/Host header. This module assumes that check is upstream.
 */

import type { Request, Response } from 'express';

interface SseClient {
  id: string;
  taskId: string | null;
  res: Response;
}

interface Kept { id: number; taskId: string | null; type: string; frame: string }

const KEEP = 500;
const HEARTBEAT_MS = 20_000;
const MAX_WAITING_BYTES = 1024 * 1024;
/** Events without a task that a one-task stream still gets: they concern every page. */
const FOR_EVERY_PAGE = new Set(['health', 'scheduler', 'owner_alert', 'resync']);

const clients = new Map<string, SseClient>();
const kept: Kept[] = [];
let lastId = 0;

const taskOf = (payload: Record<string, unknown>): string | null => {
  if (typeof payload['taskId'] === 'string') return payload['taskId'];
  const task = payload['task'] as { id?: unknown } | undefined;
  return task && typeof task.id === 'string' ? task.id : null;
};

const wants = (client: SseClient, e: Pick<Kept, 'taskId' | 'type'>): boolean =>
  !client.taskId || (e.taskId ? e.taskId === client.taskId : FOR_EVERY_PAGE.has(e.type));

function write(client: SseClient, frame: string): void {
  try {
    client.res.write(frame);
    if (client.res.writableLength > MAX_WAITING_BYTES) {
      clients.delete(client.id);
      client.res.end();
    }
  } catch {
    // Client disconnected; cleanup happens in the 'close' handler
  }
}

/** Emit an event to all connected clients (a task's stream only gets its own). */
export function sseEmit(payload: Record<string, unknown>): void {
  const id = ++lastId;
  const event: Kept = { id, taskId: taskOf(payload), type: String(payload['type'] ?? ''), frame: `id: ${id}\ndata: ${JSON.stringify(payload)}\n\n` };
  kept.push(event);
  if (kept.length > KEEP) kept.shift();
  for (const client of clients.values()) if (wants(client, event)) write(client, event.frame);
}

/** What a client that last saw `after` missed; null when some of it is no longer kept. */
export function missedSince(after: number): Kept[] | null {
  if (after >= lastId) return [];
  const oldest = kept[0]?.id ?? lastId + 1;
  if (after < oldest - 1) return null;
  return kept.filter((e) => e.id > after);
}

/** Express handler: GET /api/events */
export function sseHandler(req: Request, res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // disable nginx buffering
  res.flushHeaders();

  const clientId = `sse-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const taskId = typeof req.query['taskId'] === 'string' ? req.query['taskId'] : null;
  const client: SseClient = { id: clientId, taskId, res };

  // How long a browser waits before reconnecting, then a hello with where the stream is now.
  res.write(`retry: 3000\n\n`);
  res.write(`data: ${JSON.stringify({ type: 'connected', clientId, lastEventId: lastId })}\n\n`);

  const header = req.headers?.['last-event-id'];
  const after = Number(Array.isArray(header) ? header[0] : header ?? req.query['lastEventId']);
  if (Number.isInteger(after) && after >= 0) {
    const missed = missedSince(after);
    if (missed === null) res.write(`id: ${lastId}\ndata: ${JSON.stringify({ type: 'resync' })}\n\n`);
    else for (const e of missed) if (wants(client, e)) res.write(e.frame);
  }

  clients.set(clientId, client);

  const heartbeat = setInterval(() => write(client, ': keepalive\n\n'), HEARTBEAT_MS);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(clientId);
  });
}

/**
 * Router middleware: after a change that succeeded, tell every page that `type` changed.
 * Reads (GET) and suggestions listed in `except` say nothing.
 */
export function emitOnChange(type: string, except: RegExp[] = []) {
  return (req: Request, res: Response, next: () => void): void => {
    if (req.method !== 'GET' && !except.some((r) => r.test(req.path))) {
      res.on('finish', () => { if (res.statusCode < 400) sseEmit({ type }); });
    }
    next();
  };
}

export function connectedClientCount(): number {
  return clients.size;
}
