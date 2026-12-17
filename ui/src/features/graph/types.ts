/** The service graph, the code map and code search, as core sends them (core/src/api/graph.ts). */

import type { KeyboardEvent } from 'react';

export type Source = 'scan' | 'owner';
export interface GraphNode { id: string; kind: 'project' | 'external_service' | 'endpoint' | 'env_key'; projectId: string | null; label: string; source: Source; confidence: number; confirmed: boolean }
export interface Step { from: string; to: string; kind: 'calls' | 'exposes' | 'served_by'; label: string; source: Source; confidence: number; confirmed: boolean; files?: string[] }
export interface ServiceLink { from: string; to: string; confidence: number; confirmed: boolean; via: Step[] }
export interface ScanStatus { sha: string | null; scannedAt: number; error: string | null; truncated: boolean }
/** What search can see of a project (core/src/knowledge/codeMap.ts). */
export interface IndexHealth { files: number; pieces: number; withMeaning: number; commits: number; error: string | null }
export interface GraphProject { id: string; name: string; scan: ScanStatus | null; frameworks?: string[]; routes?: number; index?: IndexHealth | null }
export interface Graph { projects: GraphProject[]; services: GraphNode[]; links: ServiceLink[] }
export interface Contract { route: string; file: string | null; callers: Array<{ projectId: string; files: string[]; sure: boolean }> }
export interface Panel {
  projectId: string;
  scan: ScanStatus | null;
  frameworks: string[];
  exposes: string[];
  calls: ServiceLink[];
  calledBy: ServiceLink[];
  contracts: Contract[];
  keys: Array<{ id: string; key: string; servedBy: { id: string; label: string; confidence: number; confirmed: boolean } | null }>;
}

export type Certainty = 'confirmed' | 'seen' | 'guess';
export const certaintyOf = (l: { confirmed: boolean; confidence: number }): Certainty => (l.confirmed ? 'confirmed' : l.confidence >= 1 ? 'seen' : 'guess');
export const CERTAINTY: Record<Certainty, { label: string; tone: 'ok' | 'accent' | 'warn'; stroke: string; marker: string }> = {
  confirmed: { label: 'Confirmed', tone: 'ok', stroke: 'stroke-ok', marker: 'arrow-confirmed' },
  seen: { label: 'Seen in code', tone: 'accent', stroke: 'stroke-accent', marker: 'arrow-seen' },
  guess: { label: 'Guess from names', tone: 'warn', stroke: 'stroke-warn', marker: 'arrow-guess' },
};

export interface CodeArea { id: string; files: number; heat: number; contracts: number; top: Array<{ path: string; usedBy: number; changes: number }> }
export interface CodeMap { projectId: string; files: number; areas: CodeArea[]; links: Array<{ from: string; to: string; imports: number }> }
export type Way = 'keyword' | 'meaning' | 'history' | 'graph';
export interface FoundFile { projectId: string; path: string; score: number; found: Way[]; pieces: Array<{ startLine: number; endLine: number; symbol: string | null; text: string }> }
export interface Found { files: FoundFile[]; byMeaning: boolean }

export type Selection = { kind: 'node'; id: string } | { kind: 'link'; from: string; to: string } | { kind: 'area'; id: string } | null;
export type Act = (fn: () => Promise<unknown>) => Promise<void>;

/** Enter and Space press an SVG shape that acts as a button. */
export const onActivate = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};
export const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
export const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
