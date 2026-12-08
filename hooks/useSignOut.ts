/**
 * useSignOut — the one way to sign out, so every path cleans up the same way.
 *
 * Steps, in order:
 * 1. End this session's push registration (waits briefly for one in flight),
 *    so a late registration can't relink the device after step 2.
 * 2. Unregister this device's push token on the server, so it stops getting
 *    the signed-out account's notifications. Best-effort: waits at most 5 s,
 *    and a failure is logged and sign-out continues.
 * 3. Clear cached server data and sign out of Clerk.
 *
 * If Clerk's sign-out fails the session is still active, so its push
 * registration is resumed.
 *
 * A call while a sign-out is already running returns that same sign-out, so
 * repeat taps can't start a second one.
 *
 * If the unregister times out, the server keeps the token until someone signs
 * in on the device (the token moves to them) or Expo reports it unregistered.
 */

import { useAuth } from "@clerk/expo";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";

import { useApi } from "@/api/useApi";
import { useKeyValue } from "@/contexts/KeyValueContext";
import {
  endPushRegistration,
  PUSH_TOKEN_STORAGE_KEY,
  resumePushRegistration,
  TimeoutError,
  withTimeout,
} from "@/hooks/usePushNotifications";
import { logger } from "@/lib/logger";

// Sign-out shouldn't hang on a slow or offline unregister call
const UNREGISTER_WAIT_MS = 5_000;

/** @returns an async function that signs out; resolves false if it failed. */
export function useSignOut(): () => Promise<boolean> {
  const { signOut, sessionId } = useAuth();
  const { userStorage } = useKeyValue();
  const { pushTokens } = useApi();
  const queryClient = useQueryClient();

  const inFlight = useRef<Promise<boolean> | null>(null);

  const run = useCallback(async () => {
    try {
      await endPushRegistration(sessionId);
      const token = userStorage.getString(PUSH_TOKEN_STORAGE_KEY);
      if (token) {
        await withTimeout(pushTokens.unregister(token), UNREGISTER_WAIT_MS);
        userStorage.remove(PUSH_TOKEN_STORAGE_KEY);
      }
    } catch (tokenErr) {
      if (tokenErr instanceof TimeoutError) {
        // Expected on a slow or offline network; not worth a Sentry issue
        logger.info("Push token cleanup timed out during sign-out");
      } else {
        logger.error("Push token cleanup failed", tokenErr);
      }
    }

    try {
      queryClient.clear();
      await signOut();
      return true;
    } catch (err) {
      logger.error("Sign-out failed", err);
      // Still signed in: let this session register its token again
      resumePushRegistration(sessionId);
      return false;
    }
  }, [sessionId, userStorage, pushTokens, queryClient, signOut]);

  return useCallback(() => {
    if (!inFlight.current) {
      inFlight.current = run().finally(() => {
        inFlight.current = null;
      });
    }
    return inFlight.current;
  }, [run]);
}
