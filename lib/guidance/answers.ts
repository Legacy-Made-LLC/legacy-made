/**
 * How a swipe answer is stored: one encrypted progress row per task.
 *
 * - The row's key is `lgps.sort.<taskKey>`. The task's own progress row is
 *   never touched, because saving a row replaces it whole.
 * - The answer is encrypted with the plan's key. "Doesn't have a will yet" is
 *   nobody else's business, and the server never needs to know it.
 * - A row that can't be read is skipped, so the worst case is being asked the
 *   same card again.
 */

import type { EncryptedPayload } from "@/lib/crypto/types";

import { isTask } from "./catalog";
import {
  sortRowKey,
  type Answer,
  type GuideRecord,
  type WhoseWords,
} from "./engine";

const PREFIX = sortRowKey("");

/** What the server holds in an answer row's `data`. */
export interface AnswerRow {
  sort: EncryptedPayload;
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);

/** The task an answer row belongs to, or null for any other progress row. */
export function taskOfRow(rowKey: string): string | null {
  if (!rowKey.startsWith(PREFIX)) return null;
  const task = rowKey.slice(PREFIX.length);
  return isTask(task) ? task : null;
}

/** The encrypted part of an answer row, or null when it isn't one. */
export function sealedAnswer(data: unknown): EncryptedPayload | null {
  if (!isObject(data) || !isObject(data.sort)) return null;
  const { ct, iv, v } = data.sort;
  return typeof ct === "string" && typeof iv === "string" && v === 1
    ? { ct, iv, v }
    : null;
}

const ANSWERS: readonly Answer[] = ["in_place", "not_yet", "not_sure"];
const WORDS: readonly WhoseWords[] = ["theirs", "understood"];
const text = (x: unknown) => (typeof x === "string" ? x : undefined);
/** A date that can't be read would break the order of the next steps. */
const date = (x: unknown) =>
  typeof x === "string" && !Number.isNaN(Date.parse(x)) ? x : undefined;

/** Reads a decrypted answer, keeping only the fields it knows. */
export function parseAnswer(json: string): GuideRecord | null {
  let x: unknown;
  try {
    x = JSON.parse(json);
  } catch {
    return null; // not ours: the caller logs rows it can't read
  }
  if (!isObject(x)) return null;
  const record: GuideRecord = {
    answer: ANSWERS.find((a) => a === x.answer),
    answeredAt: date(x.answeredAt),
    answeredBy: text(x.answeredBy),
    skips: typeof x.skips === "number" ? x.skips : undefined,
    skippedAt: date(x.skippedAt),
    askingSince: date(x.askingSince),
    checkedAt: date(x.checkedAt),
    words: WORDS.find((a) => a === x.words),
    wordsFor: text(x.wordsFor),
  };
  return Object.values(record).some((value) => value !== undefined)
    ? record
    : null;
}
