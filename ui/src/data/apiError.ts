/**
 * An error the API answered with: core's one error shape ({ error, code, details }, see
 * core/src/api/respond.ts) as a real Error, so a screen can show `message` and branch on `code`.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** From a failed response's body text (JSON from core, or plain text from anything in between). */
  static fromBody(status: number, text: string): ApiError {
    try {
      const body = JSON.parse(text) as { error?: unknown; code?: unknown; details?: unknown };
      if (typeof body.error === 'string') return new ApiError(status, typeof body.code === 'string' ? body.code : 'error', body.error, body.details);
    } catch { /* not JSON */ }
    return new ApiError(status, status === 0 ? 'offline' : 'error', text.trim().slice(0, 300) || `The request failed (${status})`);
  }
}

/** Any thrown thing as one readable sentence. */
export function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof TypeError && /fetch/i.test(err.message)) return 'FryDay Code is not answering. Is it still running?';
  const text = String(err instanceof Error ? err.message : err);
  try { return (JSON.parse(text) as { error?: string }).error ?? text; } catch { return text; }
}
