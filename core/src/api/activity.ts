/**
 * Activity API — what happened across every task, newest first: the team room's live timeline.
 * GET /api/activity?limit=50
 *
 * Built from each task's thread (pipeline/thread.ts): stages beginning, hand-offs, checks,
 * questions and answers, the Lead's replies. The same words the task's chat shows; a
 * proposal (JSON for the Lead's card) is left out.
 */

import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/db.js';
import { invalid } from './respond.js';

export const activityRouter = Router();

const Query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });
const MAX_TEXT = 300;

export interface ActivityItem {
  id: number;
  taskId: string;
  taskTitle: string;
  /** owner, fryday (core), or the agent role that spoke. */
  author: string;
  kind: 'note' | 'question' | 'answer' | 'event' | 'reply';
  text: string;
  at: number;
}

export function recentActivity(limit: number): ActivityItem[] {
  const rows = getDb().prepare(`
    SELECT m.id, m.task_id, t.title, m.author, m.kind, m.body, m.created_at
    FROM task_messages m JOIN tasks t ON t.id = m.task_id
    WHERE m.kind IN ('note', 'question', 'answer', 'event', 'reply')
    ORDER BY m.id DESC LIMIT ?
  `).all(limit) as Array<{ id: number; task_id: string; title: string; author: string; kind: ActivityItem['kind']; body: string; created_at: number }>;
  return rows.map((r) => {
    const flat = r.body.replace(/\s+/g, ' ').trim();
    return { id: r.id, taskId: r.task_id, taskTitle: r.title, author: r.author, kind: r.kind, text: flat.length > MAX_TEXT ? `${flat.slice(0, MAX_TEXT - 1)}…` : flat, at: r.created_at };
  });
}

activityRouter.get('/', (req, res) => {
  const query = Query.safeParse(req.query);
  if (!query.success) { invalid(res, query.error); return; }
  res.json({ items: recentActivity(query.data.limit) });
});
