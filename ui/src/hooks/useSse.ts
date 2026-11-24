import { useEffect, useRef, useSyncExternalStore } from 'react';
import { transport } from '@transport';
import type { StreamStatus } from './transportTypes';

export type SseHandler = (event: Record<string, unknown>) => void;

/**
 * One EventSource per URL, shared by every component that listens to it. A browser keeps
 * only a few connections open per host; a page with a stream per panel would starve its
 * own API calls.
 */
interface Shared {
  close: () => void;
  handlers: Set<{ current: SseHandler }>;
}
const shared = new Map<string, Shared>();

/** The main stream's state, for the live pill and the offline banner. */
const MAIN = '/api/events';
let mainStatus: StreamStatus = 'connecting';
const statusListeners = new Set<() => void>();
const reconnectListeners = new Set<() => void>();

function setMainStatus(next: StreamStatus): void {
  const wasDown = mainStatus === 'reconnecting';
  if (next === mainStatus) return;
  mainStatus = next;
  for (const l of statusListeners) l();
  // Back after a drop: what changed meanwhile is replayed by core, but anything older is not.
  if (wasDown && next === 'live') for (const l of reconnectListeners) l();
}

export function subscribe(url: string, handler: { current: SseHandler }): () => void {
  let entry = shared.get(url);
  if (!entry) {
    const handlers = new Set<{ current: SseHandler }>();
    const close = transport.openStream(url, (raw) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(raw);
      } catch {
        return; // a keepalive comment
      }
      for (const h of handlers) {
        try {
          h.current(data);
        } catch (err) {
          console.error('event handler failed', err);
        }
      }
    }, url === MAIN ? setMainStatus : undefined);
    entry = { close, handlers };
    shared.set(url, entry);
  }
  entry.handlers.add(handler);
  return () => {
    const current = shared.get(url);
    if (!current) return;
    current.handlers.delete(handler);
    if (current.handlers.size === 0) {
      current.close();
      shared.delete(url);
    }
  };
}

export function useSse(url: string, onEvent: SseHandler, deps: unknown[] = []) {
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => subscribe(url, handlerRef),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [url, ...deps]);
}

/** Whether the live stream is connected: 'live', 'connecting' or 'reconnecting'. */
export function useStreamStatus(): StreamStatus {
  return useSyncExternalStore((cb) => { statusListeners.add(cb); return () => statusListeners.delete(cb); }, () => mainStatus);
}

/** Calls `fn` each time the live stream comes back after a drop. */
export function onReconnect(fn: () => void): () => void {
  reconnectListeners.add(fn);
  return () => reconnectListeners.delete(fn);
}

/**
 * Calls the core API (or, in the public demo build, its in-browser replay: see transportTypes.ts).
 * The returned object is the same on every render, so it can sit in an effect's dependencies.
 */
const api = {
  get: (path: string) => transport.request('GET', path),
  post: (path: string, body: unknown) => transport.request('POST', path, body),
  patch: (path: string, body: unknown) => transport.request('PATCH', path, body),
  put: (path: string, body: unknown) => transport.request('PUT', path, body),
  del: (path: string) => transport.request('DELETE', path),
};
export type CoreApi = typeof api;

export function useCoreApi(): CoreApi {
  return api;
}

export { api as coreApi };
