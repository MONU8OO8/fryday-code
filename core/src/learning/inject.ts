/**
 * Which lessons an agent is given. Only active lessons (approved by the owner) for its role,
 * in this project or global; ranked by how close they are in meaning to the task (the local
 * embedding model, when it is on and loaded) and by how many of their tags the task shares
 * (its words, the parts of the code the brief named, the files the plan expects to change);
 * the top few, capped in characters. Each one given is recorded, so its effect can be scored.
 * Without the model, ranking is by tags alone, as before.
 */

import { activeLessonsFor, recordUses, tagsOf, type Lesson, type LessonRole } from './lessons.js';
import { embedPassages, embedQuery } from '../knowledge/index/embed.js';

export const LESSON_HEADING = 'Lessons from earlier tasks, approved by the owner';
export const MAX_LESSONS = 5;
export const LESSONS_CHARS = 1200;

export interface LessonContext {
  /** The task's title and description, or anything else that says what it is about. */
  text: string;
  /** Parts of the code the brief named. */
  areas?: string[];
  /** Files the plan expects to change. */
  files?: string[];
}

/** How much closeness in meaning (0–1, cosine) weighs against one shared tag. */
const MEANING_WEIGHT = 4;

/**
 * Rank by closeness in meaning (when given) and shared tags; a lesson about this very project
 * comes before a global one on a tie, then the one that helped more.
 */
export function rankLessons(lessons: Lesson[], context: LessonContext, projectId: string | null, meaning?: Map<number, number>): Lesson[] {
  const want = new Set(tagsOf(context.text, ...(context.areas ?? []), ...(context.files ?? [])));
  const score = (l: Lesson) => (meaning?.get(l.id) ?? 0) * MEANING_WEIGHT + l.tags.filter((t) => want.has(t)).length + (l.projectId !== null && l.projectId === projectId ? 0.5 : 0);
  return [...lessons].sort((a, b) => score(b) - score(a) || (b.helped - b.hurt) - (a.helped - a.hurt) || b.id - a.id);
}

/** The lessons that fit the cap: whole lessons only, best first. */
export function pickLessons(ranked: Lesson[]): Lesson[] {
  const out: Lesson[] = [];
  let used = 0;
  for (const l of ranked) {
    if (out.length >= MAX_LESSONS) break;
    if (used + l.text.length + 3 > LESSONS_CHARS) continue;
    out.push(l);
    used += l.text.length + 3;
  }
  return out;
}

export function lessonsText(picked: Lesson[]): string {
  if (picked.length === 0) return '';
  return `## ${LESSON_HEADING}\n\nThey come from what went wrong in earlier work like this. Use them where they fit this task; the task, the plan and the owner's words come first.\n\n${picked.map((l) => `- ${l.text}`).join('\n')}`;
}

const within = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

/** Each lesson's vector, kept for this run of core: lessons are few and change rarely. */
const vectors = new Map<string, Float32Array>();
const keyOf = (l: Lesson) => `${l.id}:${l.text}`;

/** Closeness in meaning of each lesson to the task; null when the model is off or not ready. Never throws, never waits long. */
export async function meaningOf(lessons: Lesson[], context: LessonContext): Promise<Map<number, number> | null> {
  if (lessons.length === 0) return null;
  try {
    const query = await within(embedQuery([context.text, ...(context.areas ?? []), ...(context.files ?? [])].join('\n')), 4000, null);
    if (!query) return null;
    const missing = lessons.filter((l) => !vectors.has(keyOf(l)));
    if (missing.length) {
      const got = await within(embedPassages(missing.map((l) => l.text)), 6000, null);
      if (!got) return null;
      missing.forEach((l, i) => vectors.set(keyOf(l), got[i]!));
    }
    return new Map(lessons.map((l) => {
      const v = vectors.get(keyOf(l))!;
      let dot = 0;
      for (let i = 0; i < v.length; i++) dot += v[i]! * query[i]!;
      return [l.id, Math.max(0, dot)];
    }));
  } catch {
    return null;
  }
}

/** The lessons block for one agent of a task, recording which lessons it was given. Empty when there are none. */
export async function lessonsFor(taskId: string, role: LessonRole, projectId: string | null, context: LessonContext): Promise<string> {
  const active = activeLessonsFor(role, projectId);
  const meaning = await meaningOf(active, context);
  const picked = pickLessons(rankLessons(active, context, projectId, meaning ?? undefined));
  if (picked.length > 0) recordUses(taskId, role, picked.map((l) => l.id));
  return lessonsText(picked);
}
