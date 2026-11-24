/**
 * How the UI reaches core. The normal build talks to core over HTTP (coreTransport.ts); the
 * public demo build (VITE_DEMO=1) swaps in an in-browser replay (demo/backend.ts). Which one is
 * used is decided when the bundle is built (the `@transport` alias in vite.config.ts), so a
 * normal bundle never holds the demo.
 */

/** live: events arrive. connecting: the first connection. reconnecting: it dropped and the browser is retrying. */
export type StreamStatus = 'connecting' | 'live' | 'reconnecting';

export interface Transport {
  /** Calls `/api${path}` and returns the JSON body; throws an ApiError (data/apiError.ts) when it fails. */
  request(method: string, path: string, body?: unknown): Promise<any>;
  /** Listens to a server-sent event stream; each message's data goes to `onData`. Returns a close function. */
  openStream(url: string, onData: (data: string) => void, onStatus?: (status: StreamStatus) => void): () => void;
  /** A plain fetch, for the few calls that need the raw response (uploads, system info). */
  rawFetch(url: string, init?: RequestInit): Promise<Response>;
}
