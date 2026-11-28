/**
 * The file tools of FryDay's own agent loop: Read, Write and Edit, carried out by core.
 *
 * Every call was already allowed by the guard (runTool.ts calls decide() first). Each one
 * checks again here, on what it is about to touch, because the check and the act are two
 * moments: between them a file could become a link to somewhere else.
 *
 *   read    the path is resolved, opened without following a final link, and the opened
 *           file must be the same file the resolved path names, inside the roots
 *   write   the parent folder is resolved and checked, the content goes to a temp file in
 *           that folder, then is renamed into place (a rename replaces a link, never
 *           writes through it)
 */

import fs from 'fs';
import path from 'path';
// @ts-expect-error: a plain JS module shared with the hook; it has JSDoc types only
import { resolveReal, isInside, isSecretFile, isProtectedWrite } from '../../../guard/decide.mjs';

export class ToolError extends Error {}

export const READ_LINE_LIMIT = 2000;
const MAX_READ_BYTES = 2 * 1024 * 1024;
const MAX_LINE_CHARS = 2000;

const resolve = resolveReal as (p: string, cwd: string) => string;
const inside = isInside as (target: string, roots: string[], cwd: string) => boolean;
const secret = isSecretFile as (p: string) => boolean;
const protectedWrite = isProtectedWrite as (rel: string) => boolean;

/** The real path of `p`, which must be inside `roots` and not a secrets file. */
function checked(p: string, roots: string[], cwd: string): string {
  const real = resolve(p, cwd);
  if (!inside(real, roots, cwd)) throw new ToolError(`${real} is outside this task's workspace`);
  if (secret(real)) throw new ToolError(`${path.basename(real)} looks like a secrets file`);
  return real;
}

/** Read a file by its checked real path, refusing anything that changed under it. */
function readChecked(p: string, roots: string[], cwd: string): { real: string; text: string } {
  const real = checked(p, roots, cwd);
  let fd: number;
  try {
    fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    throw new ToolError(code === 'ENOENT' ? `${real} does not exist` : code === 'ELOOP' ? `${real} changed into a link; read it again` : `cannot open ${real}: ${code}`);
  }
  try {
    const opened = fs.fstatSync(fd);
    if (opened.isDirectory()) throw new ToolError(`${real} is a folder; use Glob to list it`);
    // The file opened must be the one the checked path names now, still inside the roots.
    const again = checked(p, roots, cwd);
    const now = fs.statSync(again);
    if (again !== real || now.ino !== opened.ino || now.dev !== opened.dev) throw new ToolError(`${real} changed while it was being read; read it again`);
    if (opened.size > MAX_READ_BYTES) throw new ToolError(`${real} is ${opened.size} bytes; read it in parts with offset and limit after searching it with Grep`);
    const buf = Buffer.alloc(opened.size);
    fs.readSync(fd, buf, 0, opened.size, 0);
    if (buf.includes(0)) throw new ToolError(`${real} is a binary file`);
    return { real, text: buf.toString('utf8') };
  } finally {
    fs.closeSync(fd);
  }
}

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** An image file, for a model that can look at it (a tester's screenshot). Null when the file is not an image. */
export function readImage(input: { file_path: string }, roots: string[], cwd: string): { mediaType: string; data: string } | null {
  const mediaType = IMAGE_TYPES[path.extname(input.file_path).toLowerCase()];
  if (!mediaType) return null;
  const real = checked(input.file_path, roots, cwd);
  const fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const st = fs.fstatSync(fd);
    if (st.size > MAX_IMAGE_BYTES) throw new ToolError(`${path.basename(real)} is too large to look at (${st.size} bytes)`);
    const buf = Buffer.alloc(st.size);
    fs.readSync(fd, buf, 0, st.size, 0);
    return { mediaType, data: buf.toString('base64') };
  } finally {
    fs.closeSync(fd);
  }
}

/** Read: numbered lines like `cat -n`, from `offset` (1-based), at most `limit` lines. */
export function readFile(input: { file_path: string; offset?: number; limit?: number }, roots: string[], cwd: string): string {
  const { text } = readChecked(input.file_path, roots, cwd);
  const lines = text.split('\n');
  const from = Math.max(1, Math.floor(input.offset ?? 1));
  const count = Math.min(READ_LINE_LIMIT, Math.max(1, Math.floor(input.limit ?? READ_LINE_LIMIT)));
  const part = lines.slice(from - 1, from - 1 + count);
  if (part.length === 0) return `(the file has ${lines.length} lines; nothing at line ${from})`;
  const body = part.map((l, i) => `${String(from + i).padStart(6)}\t${l.length > MAX_LINE_CHARS ? `${l.slice(0, MAX_LINE_CHARS)}… (line cut)` : l}`).join('\n');
  const rest = lines.length - (from - 1 + part.length);
  return rest > 0 ? `${body}\n(${rest} more lines; read on with offset ${from + part.length})` : body;
}

/** Write `content` to `file_path` (made with its folders when new). */
export function writeFile(input: { file_path: string; content: string }, roots: string[], cwd: string): string {
  const real = checked(input.file_path, roots, cwd);
  const root = roots.map((r) => resolve(r, cwd)).find((r) => real === r || real.startsWith(r + path.sep));
  if (!root) throw new ToolError(`${real} is outside this task's workspace`);
  const rel = path.relative(root, real);
  if (rel === '' || protectedWrite(rel)) throw new ToolError(`${rel || real} is protected`);
  // Each folder that has to be made is checked as it is made: none may lead outside.
  const parent = path.dirname(real);
  fs.mkdirSync(parent, { recursive: true });
  const parentReal = fs.realpathSync(parent);
  if (!inside(parentReal, [root], cwd)) throw new ToolError(`${parent} leads outside this task's workspace`);
  const target = path.join(parentReal, path.basename(real));
  const tmp = path.join(parentReal, `.fryday-write-${process.pid}-${Date.now()}`);
  fs.writeFileSync(tmp, input.content, { flag: 'wx', mode: 0o644 });
  try {
    fs.renameSync(tmp, target);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw new ToolError(`could not write ${target}: ${(err as Error).message}`);
  }
  return `Wrote ${path.relative(root, target)} (${Buffer.byteLength(input.content)} bytes)`;
}

/** Edit: replace `old_string` with `new_string`; it must occur exactly once unless `replace_all`. */
export function editFile(input: { file_path: string; old_string: string; new_string: string; replace_all?: boolean }, roots: string[], cwd: string): string {
  if (input.old_string === '') throw new ToolError('old_string is empty; use Write to create a file');
  if (input.old_string === input.new_string) throw new ToolError('old_string and new_string are the same');
  const { real, text } = readChecked(input.file_path, roots, cwd);
  const count = text.split(input.old_string).length - 1;
  if (count === 0) throw new ToolError(`old_string was not found in ${path.basename(real)}; read the file and copy the text exactly`);
  if (count > 1 && !input.replace_all) throw new ToolError(`old_string occurs ${count} times in ${path.basename(real)}; give more surrounding text, or set replace_all`);
  const next = input.replace_all ? text.split(input.old_string).join(input.new_string) : text.replace(input.old_string, () => input.new_string);
  writeFile({ file_path: real, content: next }, roots, cwd);
  return `Edited ${path.basename(real)} (${input.replace_all ? count : 1} change${(input.replace_all ? count : 1) === 1 ? '' : 's'})`;
}
