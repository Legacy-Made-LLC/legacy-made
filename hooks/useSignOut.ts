/**
 * useSignOut — the one way to sign out, so every path cleans up the same way.
 *
 * Steps, in order:
 * 0. Refuse while offline (see `SIGN_OUT_OFFLINE_MESSAGE`). Clerk clears the
 *    session on the device before its server call, so an offline sign-out
 *    showed the welcome screen but left the session alive: the next launch
 *    signed the same person back in, and the device kept their pushes.
 * 1. End this session's push registration (waits briefly for one in flight),
 *    so a registration that hasn't been sent yet can't relink the device
 *    after step 2. One already sent and still in flight can rarely land after
 *    the unregister.
 * 2. Unregister this device's push token on the server, so it stops getting
 *    the signed-out account's notifications. Best-effort: waits at most 5 s,
 *    and a failure is logged and sign-out continues.
 * 3. Clear cached server data and sign out of Clerk. QueryProvider clears
 *    the cache again once the session has ended; that second clear is the
 *    one that also covers a session that ends without this hook.
 * 4. Onboarding answers that are still waiting (the first plan to create,
 *    the contact to add) can't apply to whoever signs in on this device
 *    next.
 *    - The plan answer is dropped the moment the session ends, by
 *      QueryProvider (the stored answer) and OnboardingProvider (the copy in
 *      memory), which also covers a session that ends without this hook.
 *    - The contact is tagged with the account it was typed for, so no other
 *      account ever sees it (lib/pendingContact).
 *    - As a second check, whatever carries this user's id is removed here.
 *      Nothing else is: Clerk shows the welcome screen before its server
 *      call answers, so by the time this step runs the next person may have
 *      given answers of their own, and those are left alone.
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
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useSyncExternalStore } from "react";

import { useApi } from "@/api/useApi";
import { useKeyValue } from "@/contexts/KeyValueContext";
import {
  endPushRegistration,
  PUSH_TOKEN_STORAGE_KEY,
  resumePushRegistration,
  TimeoutError,
  withTimeout,
} from "@/hooks/usePushNotifications";
import { clearJustDeletedPlan } from "@/hooks/useJustDeletedPlan";
import { logger } from "@/lib/logger";
import { dropStoredPlanIntentClaimedBy } from "@/lib/planIntent";
import {
  clearPendingContact,
  getHeldPendingContact,
} from "@/lib/pendingContact";

// Sign-out shouldn't hang on a slow unregister call
const UNREGISTER_WAIT_MS = 5_000;

/** Shown next to a sign-out button when sign-out is refused while offline. */
export const SIGN_OUT_OFFLINE_MESSAGE =
  "You're offline. Connect to the internet to log out.";

/** Whether sign-out would be refused right now for lack of a connection. */
export function isOfflineForSignOut(): boolean {
  return !onlineManager.isOnline();
}

const subscribeOnline = (onChange: () => void) =>
  onlineManager.subscribe(onChange);

/** Re-renders when the connection changes, so an offline notice can clear. */
export function useIsOfflineForSignOut(): boolean {
  return useSyncExternalStore(subscribeOnline, isOfflineForSignOut);
}

/**
 * - `signed_out`: done.
 * - `offline`: refused before changing anything; show `SIGN_OUT_OFFLINE_MESSAGE`.
 * - `failed`: Clerk's sign-out failed (logged).
 */
export type SignOutResult = "signed_out" | "offline" | "failed";

/** @returns an async function that signs out and resolves how it went. */
export function useSignOut(): () => Promise<SignOutResult> {
  const { signOut, sessionId, userId } = useAuth();
  const { userStorage, globalStorage } = useKeyValue();
  const { pushTokens } = useApi();
  const queryClient = useQueryClient();

  const inFlight = useRef<Promise<SignOutResult> | null>(null);

  const run = useCallback(async (): Promise<SignOutResult> => {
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
      clearJustDeletedPlan();
      await signOut();
    } catch (err) {
      logger.error("Sign-out failed", err);
      // Still signed in: let this session register its token again
      resumePushRegistration(sessionId);
      return "failed";
    }

    // Only the answers of the user who just signed out (see step 4).
    if (userId && getHeldPendingContact()?.userId === userId) {
      clearPendingContact();
    }
    try {
      if (userId) {
        dropStoredPlanIntentClaimedBy(globalStorage, userId, Date.now());
      }
    } catch (storageErr) {
      logger.error("Couldn't remove the stored onboarding answer", storageErr);
    }
    return "signed_out";
  }, [
    sessionId,
    userId,
    userStorage,
    globalStorage,
    pushTokens,
    queryClient,
    signOut,
  ]);

  return useCallback(() => {
    if (!inFlight.current && isOfflineForSignOut()) {
      return Promise.resolve<SignOutResult>("offline");
    }
    if (!inFlight.current) {
      inFlight.current = run().finally(() => {
        inFlight.current = null;
      });
    }
    return inFlight.current;
  }, [run]);
}
