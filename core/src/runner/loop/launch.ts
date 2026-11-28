/**
 * How the agent loop process is started: node with core's own TypeScript loader and core's own
 * tsconfig, by absolute path. It runs from a per-run folder, never from the workspace, so a
 * tsconfig.json or package.json an agent wrote there is never read.
 */

import path from 'path';
import { pathToFileURL } from 'url';
import { LOOP_MARKER } from './main.js';

const CORE_DIR = path.join(__dirname, '..', '..', '..');

export function loopCommand(configPath: string): { bin: string; args: string[]; env: Record<string, string> } {
  const tsxDir = path.dirname(require.resolve('tsx/package.json', { paths: [CORE_DIR] }));
  return {
    bin: process.execPath,
    args: ['--import', pathToFileURL(path.join(tsxDir, 'dist', 'loader.mjs')).href, path.join(__dirname, 'main.ts'), LOOP_MARKER, configPath],
    env: { TSX_TSCONFIG_PATH: path.join(CORE_DIR, 'tsconfig.json') },
  };
}
