/**
 * Apply over-the-air updates quietly, without a "restart to update" prompt.
 *
 * expo-updates downloads an update at launch and runs it on the next cold
 * start. Phones keep apps alive for days, so that next cold start can be a
 * long way off. This closes the gap without interrupting anyone:
 *
 * - After the app has been in the background for a while, coming back to it
 *   reloads into a downloaded update. Someone returning after half an hour
 *   isn't mid-task, and iOS often cold-starts the app after that long anyway.
 * - Any shorter return just checks for an update and downloads it, so it's
 *   ready for the next long return or cold start.
 * - Never runs in development or when expo-updates is off.
 */

import { AppState, type AppStateStatus } from "react-native";
import * as Updates from "expo-updates";

import { logger } from "@/lib/logger";
import { resumeAction } from "@/lib/resumeAction";

/**
 * Start watching app state for resumes. Call once, at the root.
 * @returns a function that stops watching
 */
export function watchForUpdatesOnResume(): () => void {
  if (__DEV__ || !Updates.isEnabled) return () => {};

  let backgroundedAt: number | null = null;
  let lastCheckAt = 0;
  let updatePending = false;
  let busy = false;

  const onChange = async (state: AppStateStatus) => {
    if (state === "background") {
      backgroundedAt = Date.now();
      return;
    }
    if (state !== "active" || backgroundedAt === null || busy) return;

    const now = Date.now();
    const action = resumeAction(
      now - backgroundedAt,
      lastCheckAt ? now - lastCheckAt : Infinity,
      updatePending,
    );
    backgroundedAt = null;
    if (action === "none") return;

    busy = true;
    try {
      if (action === "reload") {
        await Updates.reloadAsync();
        return;
      }
      lastCheckAt = now;
      const check = await Updates.checkForUpdateAsync();
      if (check.isAvailable) {
        const fetched = await Updates.fetchUpdateAsync();
        updatePending = fetched.isNew;
      }
    } catch (err) {
      // Offline, rate limited, or the server is down: try again next resume.
      logger.warn("Updates: resume check failed", { err });
    } finally {
      busy = false;
    }
  };

  const subscription = AppState.addEventListener("change", onChange);
  return () => subscription.remove();
}
