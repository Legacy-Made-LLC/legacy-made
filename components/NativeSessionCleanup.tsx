import { useAuth, useClerk } from "@clerk/expo";
import { useEffect } from "react";
import { TurboModuleRegistry, type TurboModule } from "react-native";

import { logger } from "@/lib/logger";
import {
  clearEndedNativeSession,
  rememberSignedInSession,
  takeLastSignedInSession,
  type NativeClerkSessionApi,
} from "@/lib/nativeClerkSession";

/**
 * How long the app has to stay signed out before the native SDK is signed
 * out too, in milliseconds. A session that only blinks out (while Clerk
 * swaps or refreshes it) is still live, and signing the native SDK out of
 * it would end it.
 */
const SIGNED_OUT_SETTLE_MS = 1_000;

/**
 * Signs Clerk's native SDK out of a session the app has just lost, so the
 * next sign-in on this device holds (see `lib/nativeClerkSession.ts`).
 * Renders nothing; mount once inside ClerkProvider.
 */
export function NativeSessionCleanup() {
  // A session waiting on a Clerk task is still live. By default useAuth
  // reports it as signed out, and signing the native SDK out would end it.
  const { isLoaded, sessionId } = useAuth({ treatPendingAsSignedOut: false });
  const clerk = useClerk();

  // Syncs an external system (the native SDK) with the app's sign-in state.
  useEffect(() => {
    if (!isLoaded) return;
    if (sessionId) {
      rememberSignedInSession(sessionId);
      return;
    }

    // Signed out. Cancelled by the cleanup below if a session comes back
    // in time.
    const timer = setTimeout(() => {
      // Checked again at the last moment: only null means signed out
      // (undefined is Clerk between two sessions).
      if (clerk.session !== null) return;

      // Only a session this run of the app held can be stale.
      const endedSessionId = takeLastSignedInSession();
      if (!endedSessionId) return;

      const nativeClerk = TurboModuleRegistry.get<
        NativeClerkSessionApi & TurboModule
      >("ClerkExpo");
      clearEndedNativeSession(nativeClerk, endedSessionId)
        .then((result) => {
          if (result === "cleared") {
            logger.info("Cleared an ended session from Clerk's native SDK");
          } else if (result === "refused") {
            logger.info(
              "Clerk's native SDK reported an error signing out of an ended session",
            );
          }
        })
        .catch((error: unknown) => {
          // The next sign-in may not hold until the app is restarted.
          logger.error("Couldn't clear Clerk's native session", error);
        });
    }, SIGNED_OUT_SETTLE_MS);

    return () => clearTimeout(timer);
  }, [isLoaded, sessionId, clerk]);

  return null;
}
