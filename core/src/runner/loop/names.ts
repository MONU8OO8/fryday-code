/**
 * Tool names as a provider may see them. OpenAI and xAI accept only [a-zA-Z0-9_-], at most 64
 * characters; an MCP tool's full name (mcp__server__tool) can hold dots and be longer. Each run
 * gets its own table: the provider sees the alias, everything in FryDay (the guard, the log, the
 * count of tool calls) sees the full name. An alias that is not in the table is no tool.
 */

import { createHash } from 'crypto';

const SAFE = /^[a-zA-Z0-9_-]{1,64}$/;

export class ToolNames {
  private toAlias = new Map<string, string>();
  private toFull = new Map<string, string>();

  constructor(fullNames: string[]) {
    for (const full of fullNames) {
      let alias = SAFE.test(full) ? full : full.replace(/[^a-zA-Z0-9_-]/g, '_');
      if (alias.length > 64 || this.toFull.has(alias)) {
        const tag = createHash('sha256').update(full).digest('hex').slice(0, 8);
        alias = `${alias.slice(0, 55)}_${tag}`;
      }
      this.toAlias.set(full, alias);
      this.toFull.set(alias, full);
    }
  }

  alias(full: string): string { return this.toAlias.get(full) ?? full; }
  /** The full name for an alias the provider used; null when it is not a tool of this run. */
  full(alias: string): string | null { return this.toFull.get(alias) ?? null; }
}
