/**
 * Apply over-the-air updates quietly, without a "restart to update" prompt.
 *
 * expo-updates downloads an update at launch and runs it on the next cold
 * start. Phones keep apps alive for days, so that next cold start can be a
 * long way off. This closes the gap without interrupting anyone:
 *
 * - After the app has been in the background for a while, coming back to it
 *   reloads into a downloaded update, but only when nothing would be lost
 *   (the caller's `canReload`: no queued edits, no open form).
 * - Any other return just checks for an update and downloads it, so it's
 *   ready for the next long return or cold start.
 * - "Pending" comes from the native state, so an update downloaded at launch
 *   or a server-directed rollback counts too.
 * - Never runs in development or when expo-updates is off.
 */

import { AppState, type AppStateStatus } from "react-native";
import * as Updates from "expo-updates";

import { logger } from "@/lib/logger";
import { resumeAction } from "@/lib/resumeAction";

/** Whether a downloaded update or a rollback is waiting for a reload. */
function isUpdatePending(): boolean {
  const context = Updates.latestContext;
  return context.isUpdatePending || Boolean(context.rollback);
}

/**
 * Start watching app state for resumes. Call once, near the root.
 * @param canReload whether reloading right now would lose nothing
 * @returns a function that stops watching
 */
export function watchForUpdatesOnResume(canReload: () => boolean): () => void {
  if (__DEV__ || !Updates.isEnabled) return () => {};

  let backgroundedAt: number | null = null;
  let lastCheckAt = 0;
  let busy = false;

  const onChange = async (state: AppStateStatus) => {
    if (state === "background") {
      backgroundedAt = Date.now();
      return;
    }
    if (state !== "active" || backgroundedAt === null || busy) return;

    const now = Date.now();
    const action = resumeAction({
      backgroundedForMs: now - backgroundedAt,
      msSinceLastCheck: lastCheckAt ? now - lastCheckAt : Infinity,
      updatePending: isUpdatePending(),
      safeToReload: canReload(),
    });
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
      if (check.isAvailable) await Updates.fetchUpdateAsync();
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
