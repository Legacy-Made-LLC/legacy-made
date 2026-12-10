import { useAuth } from "@clerk/expo";
import { useEffect, useRef } from "react";
import { TurboModuleRegistry, type TurboModule } from "react-native";

import { logger } from "@/lib/logger";
import {
  clearEndedNativeSession,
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
  const { isLoaded, sessionId } = useAuth();
  /** The session the app was last signed in with, in this run of the app. */
  const lastSessionIdRef = useRef<string | null>(null);

  // Syncs an external system (the native SDK) with the app's sign-in state.
  useEffect(() => {
    if (!isLoaded) return;
    if (sessionId) {
      lastSessionIdRef.current = sessionId;
      return;
    }

    // Signed out. Only a session this run of the app held can be stale.
    const endedSessionId = lastSessionIdRef.current;
    if (!endedSessionId) return;

    // Cancelled by the cleanup below if a session comes back in time.
    const timer = setTimeout(() => {
      lastSessionIdRef.current = null;
      const nativeClerk = TurboModuleRegistry.get<
        NativeClerkSessionApi & TurboModule
      >("ClerkExpo");
      clearEndedNativeSession(nativeClerk, endedSessionId)
        .then((result) => {
          if (result === "cleared") {
            logger.info("Cleared an ended session from Clerk's native SDK");
          }
        })
        .catch((error: unknown) => {
          // The next sign-in may not hold until the app is restarted.
          logger.error("Couldn't clear Clerk's native session", error);
        });
    }, SIGNED_OUT_SETTLE_MS);

    return () => clearTimeout(timer);
  }, [isLoaded, sessionId]);

  return null;
}
