/**
 * When to apply or check for an over-the-air update on resume.
 * Pure, so it's testable without React Native; see lib/updatesOnResume.ts.
 */

/** How long the app must sit in the background before a resume may reload. */
export const RELOAD_AFTER_BACKGROUND_MS = 30 * 60 * 1000;

/** Don't ask the update server more than once per this interval. */
export const MIN_CHECK_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Screens where a reload loses nothing: the top-level tabs, which hold no
 * forms. Anywhere else the person may have a half-finished edit open.
 */
export const RELOAD_SAFE_PATHS: ReadonlySet<string> = new Set([
  "/",
  "/home",
  "/information",
  "/wishes",
  "/legacy",
  "/family",
]);

export type ResumeAction = "reload" | "check" | "none";

export interface ResumeState {
  /** How long the app was in the background. */
  backgroundedForMs: number;
  /** Time since the last update check, Infinity if none. */
  msSinceLastCheck: number;
  /** Whether a downloaded update (or a rollback) is waiting to run. */
  updatePending: boolean;
  /**
   * Whether reloading now would lose nothing: no queued or running
   * mutations and the person is on a top-level tab.
   */
  safeToReload: boolean;
}

/**
 * Decide what to do when the app comes back to the foreground.
 *
 * - Reload only into a pending update, after a long background, when it's safe.
 * - A pending update that can't apply yet waits for the next resume or cold start.
 * - Otherwise check for updates, at most once per MIN_CHECK_INTERVAL_MS.
 */
export function resumeAction(state: ResumeState): ResumeAction {
  if (state.updatePending) {
    return state.safeToReload &&
      state.backgroundedForMs >= RELOAD_AFTER_BACKGROUND_MS
      ? "reload"
      : "none";
  }
  if (state.msSinceLastCheck >= MIN_CHECK_INTERVAL_MS) return "check";
  return "none";
}
