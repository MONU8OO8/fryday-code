/**
 * The team room's floor plan: where each station sits (in percent of the room, so it scales to
 * any width), the lines work travels along, and which agent lane feeds each station. The circuit
 * snakes like the work does: understand → plan → build → check along the top, review and the
 * testers back along the middle to you, then release and deploy.
 */

import type { StationId } from '../../storyTypes';

export type Place = StationId | 'lead';

export interface Station {
  id: Place;
  /** The agent look (agents.ts) the station wears. */
  role: string;
  x: number;
  y: number;
  /** Agent lanes (GET /api/agents/roles) whose live runs mean this station is working. */
  lanes: string[];
}

export const STATIONS: Station[] = [
  { id: 'analyst', role: 'analyst', x: 12, y: 15, lanes: ['analyst'] },
  { id: 'planner', role: 'planner', x: 37, y: 15, lanes: ['planner'] },
  { id: 'coder', role: 'coder', x: 62, y: 15, lanes: ['coder'] },
  { id: 'checks', role: 'checks', x: 88, y: 15, lanes: [] },
  { id: 'reviewer', role: 'reviewer', x: 88, y: 50, lanes: ['tester'] },
  { id: 'api_tester', role: 'api_tester', x: 62, y: 50, lanes: ['api_tester'] },
  { id: 'ui_tester', role: 'ui_tester', x: 37, y: 50, lanes: ['ui_tester'] },
  { id: 'owner', role: 'owner', x: 12, y: 50, lanes: [] },
  { id: 'release', role: 'release', x: 37, y: 85, lanes: [] },
  { id: 'deploy', role: 'deploy', x: 62, y: 85, lanes: [] },
  { id: 'lead', role: 'fryday', x: 88, y: 85, lanes: ['fryday'] },
];

export const at = (id: Place): Station => STATIONS.find((s) => s.id === id)!;

/** The way work goes forward. */
export const PATH: Array<[Place, Place]> = [
  ['analyst', 'planner'], ['planner', 'coder'], ['coder', 'checks'], ['checks', 'reviewer'],
  ['reviewer', 'api_tester'], ['api_tester', 'ui_tester'], ['ui_tester', 'owner'], ['owner', 'release'], ['release', 'deploy'],
];

/** The ways work comes back to the Builder. */
export const SENDBACK: Array<[Place, Place]> = [['checks', 'coder'], ['reviewer', 'coder']];

/** The Lead talks with you; it does not carry work along the line. */
export const TALK: Array<[Place, Place]> = [['lead', 'owner']];

/** A smooth line between two stations, in the room's 0–100 space. */
export function curve(a: Station, b: Station, bend = 0): string {
  const mx = (a.x + b.x) / 2 + bend * (b.y - a.y) * 0.25;
  const my = (a.y + b.y) / 2 - bend * (b.x - a.x) * 0.25;
  return `M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`;
}
