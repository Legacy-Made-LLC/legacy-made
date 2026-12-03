/**
 * When to apply or check for an over-the-air update on resume.
 * Pure, so it's testable without React Native; see lib/updatesOnResume.ts.
 */

/** How long the app must sit in the background before a resume may reload. */
export const RELOAD_AFTER_BACKGROUND_MS = 30 * 60 * 1000;

/** Don't ask the update server more than once per this interval. */
export const MIN_CHECK_INTERVAL_MS = 10 * 60 * 1000;

export type ResumeAction = "reload" | "check" | "none";

/**
 * Decide what to do when the app comes back to the foreground.
 * @param backgroundedForMs how long the app was in the background
 * @param msSinceLastCheck time since the last update check, Infinity if none
 * @param updatePending whether a downloaded update is waiting to run
 */
export function resumeAction(
  backgroundedForMs: number,
  msSinceLastCheck: number,
  updatePending: boolean,
): ResumeAction {
  if (updatePending && backgroundedForMs >= RELOAD_AFTER_BACKGROUND_MS) {
    return "reload";
  }
  if (msSinceLastCheck >= MIN_CHECK_INTERVAL_MS) return "check";
  return "none";
}
