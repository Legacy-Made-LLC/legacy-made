/**
 * The few steps someone's swipes led to, and how far along they are.
 *
 * After a step, people stay with these instead of being sent back to Home.
 * Only task keys are remembered. How far along each one is comes from what is
 * really saved, so it can't drift from the plan.
 */

import { isTask, MAX_CARDS } from "./catalog";
import {
  isWaitingToAsk,
  rankSteps,
  viewTask,
  type NextStep,
  type PlanSnapshot,
} from "./engine";

export type StepState =
  | "done"
  | "set_aside"
  | "invited"
  | "asking" // putting it off for a week to ask someone, or to go and look
  | "started"
  | "open";

export function stepState(key: string, s: PlanSnapshot): StepState {
  const { standing } = viewTask(key, s);
  if (standing === "complete" || standing === "ready") return "done";
  if (standing === "set_aside") return "set_aside";
  if (key === "family.access" && standing === "started") return "invited";
  if (isWaitingToAsk(key, s)) return "asking";
  return standing === "started" ? "started" : "open";
}

const isSettled = (state: StepState) => state !== "started" && state !== "open";

/** The best steps right now, three at most. */
export const newPath = (s: PlanSnapshot): string[] =>
  rankSteps(s)
    .slice(0, MAX_CARDS)
    .map((x) => x.key);

/** Keeps the path when the step is on it. Otherwise starts one with it first. */
export const pathWith = (
  path: readonly string[],
  key: string,
  s: PlanSnapshot,
): string[] =>
  path.includes(key)
    ? [...path]
    : [
        key,
        ...rankSteps(s)
          .map((x) => x.key)
          .filter((k) => k !== key),
      ].slice(0, MAX_CARDS);

export interface PathRow {
  key: string;
  state: StepState;
  isNext: boolean;
}

export interface PathView {
  rows: PathRow[];
  done: number;
  /** What to offer next, or null when this round is finished */
  next: NextStep | null;
}

/**
 * @param justDid the step they came back from, so it isn't offered again
 *   straight away
 * @param tried steps already opened in this sitting. One that's still missing
 *   something isn't offered again, or "Keep going" would bounce between two
 *   unfinished steps and never reach the third.
 */
export function viewPath(
  path: readonly string[],
  s: PlanSnapshot,
  justDid?: string,
  tried: readonly string[] = [],
): PathView {
  const steps = rankSteps(s);
  const rows = path
    .filter(isTask)
    .map((key) => ({ key, state: stepState(key, s) }));
  const next =
    rows
      .filter(
        (r) =>
          !isSettled(r.state) && r.key !== justDid && !tried.includes(r.key),
      )
      .map((r) => steps.find((x) => x.key === r.key))
      .find((x) => x !== undefined) ?? null;
  return {
    rows: rows.map((r) => ({ ...r, isNext: r.key === next?.key })),
    done: rows.filter((r) => isSettled(r.state)).length,
    next,
  };
}

/** Reads a stored path back, ignoring anything that isn't a known task. */
export function parsePath(json: string | undefined): string[] {
  if (!json) return [];
  try {
    const x: unknown = JSON.parse(json);
    return Array.isArray(x)
      ? x
          .filter((k): k is string => typeof k === "string" && isTask(k))
          .slice(0, MAX_CARDS)
      : [];
  } catch {
    return []; // unreadable: they simply start a new round
  }
}
