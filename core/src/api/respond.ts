/**
 * One shape for every error the API returns:
 *
 *   { error: "what went wrong, in plain words", code: "not_found", details?: … }
 *
 * `error` stays a string, as every client already reads it. `code` is stable for a program to
 * branch on; `details` carries what a form needs (which fields were wrong). The envelope
 * middleware fills `code` and `details` for routes that answer with only `{ error }`, so no
 * route can return an error in another shape.
 */

import type { NextFunction, Request, Response } from 'express';
import type { ZodError } from 'zod';

export type ErrorCode =
  | 'invalid' | 'unauthorized' | 'forbidden' | 'not_found' | 'conflict' | 'too_large'
  | 'busy' | 'internal' | 'upstream' | 'unavailable' | 'error';

const CODE_OF_STATUS: Record<number, ErrorCode> = {
  400: 'invalid', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 413: 'too_large',
  429: 'busy', 500: 'internal', 502: 'upstream', 503: 'unavailable',
};

export interface ErrorBody { error: string; code: ErrorCode; details?: unknown }

export const codeOf = (status: number): ErrorCode => CODE_OF_STATUS[status] ?? 'error';

export function fail(res: Response, status: number, message: string, details?: unknown): void {
  const body: ErrorBody = { error: message, code: codeOf(status), ...(details !== undefined ? { details } : {}) };
  res.status(status).json(body);
}

/** A request that did not match its schema: 400 with each field that was wrong. */
export function invalid(res: Response, err: ZodError, message = 'The request is not valid'): void {
  fail(res, 400, message, { issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
}

/** Actions only the owner may take at the UI (the session cookie, not the install's token). */
export function ownerAtUi(res: Response, message: string): boolean {
  if (res.locals['authVia'] === 'cookie') return true;
  fail(res, 403, message);
  return false;
}

/**
 * Completes the envelope on any error a route sends: `code` from the status, and the older
 * extras (`issues`, `reason`, `problem`) gathered into `details`. Extra fields are kept, so a
 * client that reads them still works.
 */
export function errorEnvelope(_req: Request, res: Response, next: NextFunction): void {
  const json = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode >= 400 && body && typeof body === 'object' && !Array.isArray(body)) {
      const b = body as Record<string, unknown>;
      const error = typeof b['error'] === 'string' ? b['error'] : typeof b['problem'] === 'string' ? b['problem'] : 'Something went wrong';
      const extra: Record<string, unknown> = {};
      for (const k of ['issues', 'reason'] as const) if (b[k] !== undefined) extra[k] = b[k];
      const details = b['details'] ?? (Object.keys(extra).length ? extra : undefined);
      return json({ ...b, error, code: typeof b['code'] === 'string' ? b['code'] : codeOf(res.statusCode), ...(details !== undefined ? { details } : {}) });
    }
    return json(body);
  }) as Response['json'];
  next();
}
