/**
 * The tools a model is offered, described the way Claude Code describes them (same names, same
 * arguments), so the role prompts read the same on every engine. Only the tools the run's guard
 * policy lists are offered; MCP tools come from their own servers' descriptions.
 */

import type { JsonSchema } from './schema.js';

const obj = (properties: Record<string, JsonSchema>, required: string[]): JsonSchema => ({ type: 'object', properties, required, additionalProperties: false });
const s = (description: string): JsonSchema => ({ type: 'string', description });
const n = (description: string): JsonSchema => ({ type: 'number', description });

export const BUILTIN_TOOLS: Record<string, { description: string; parameters: JsonSchema }> = {
  Read: {
    description: 'Read a file of the workspace. Returns numbered lines (at most 2000 at a time); use offset and limit for long files. An image file is shown to you.',
    parameters: obj({ file_path: s('Path of the file, relative to the workspace or absolute inside it'), offset: n('First line to read (1-based)'), limit: n('How many lines') }, ['file_path']),
  },
  Write: {
    description: 'Create or overwrite a file in the workspace with the given content.',
    parameters: obj({ file_path: s('Path of the file'), content: s('The whole new content') }, ['file_path', 'content']),
  },
  Edit: {
    description: 'Replace exact text in a file. old_string must appear exactly once unless replace_all is true. Read the file first and copy the text exactly.',
    parameters: obj({ file_path: s('Path of the file'), old_string: s('The exact text to replace'), new_string: s('The text to put instead'), replace_all: { type: 'boolean', description: 'Replace every occurrence' } }, ['file_path', 'old_string', 'new_string']),
  },
  Bash: {
    description: 'Run a shell command in the workspace, in a sandbox: no network, no git, writes only inside the workspace. Use it to run tests and builds.',
    parameters: obj({ command: s('The command line'), timeout: n('Milliseconds before it is stopped (default 120000, at most 600000)') }, ['command']),
  },
  Grep: {
    description: 'Search file contents with a regular expression. output_mode: files_with_matches (default), content (path:line:text) or count.',
    parameters: obj({
      pattern: s('Regular expression'), path: s('Folder or file to search (default: the workspace)'), glob: s('Only files matching this glob, e.g. *.ts'),
      output_mode: { type: 'string', enum: ['files_with_matches', 'content', 'count'] }, '-i': { type: 'boolean', description: 'Ignore case' }, head_limit: n('At most this many results'),
    }, ['pattern']),
  },
  Glob: {
    description: 'List files matching a glob pattern such as **/*.ts, newest first.',
    parameters: obj({ pattern: s('Glob pattern'), path: s('Folder to search from (default: the workspace)') }, ['pattern']),
  },
};

export const STRUCTURED_DESCRIPTION = 'Give your final answer in the required shape. Call this once, when you are done; it ends your work.';
