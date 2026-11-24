/**
 * The normal transport: HTTP to the core that served this page. Authentication is the HttpOnly
 * session cookie core sets, so no secret is ever built into or readable by the UI bundle.
 */
import type { Transport } from './transportTypes';
import { ApiError } from '../data/apiError';

export const transport: Transport = {
  async request(method: string, path: string, body?: unknown): Promise<any> {
    let res: Response;
    try {
      res = await fetch(`/api${path}`, {
        method,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError(0, 'offline', 'FryDay Code is not answering. Is it still running?');
    }
    if (!res.ok) throw ApiError.fromBody(res.status, await res.text());
    return res.json();
  },
  openStream(url, onData, onStatus) {
    // EventSource reconnects by itself and sends Last-Event-ID, so core replays what was missed.
    const source = new EventSource(url);
    onStatus?.('connecting');
    source.onopen = () => onStatus?.('live');
    source.onerror = () => onStatus?.(source.readyState === EventSource.CLOSED ? 'reconnecting' : 'reconnecting');
    source.onmessage = (e) => onData(String(e.data));
    return () => source.close();
  },
  rawFetch: (url, init) => fetch(url, init),
};
