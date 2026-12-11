/**
 * TanStack Query Provider
 *
 * Wraps the app with QueryClientProvider and configures React Native-specific
 * behaviors for focus management and online status detection.
 *
 * @see https://tanstack.com/query/latest/docs/framework/react/react-native
 */

import { useAuth } from "@clerk/expo";
import {
  QueryClientProvider,
  focusManager,
  onlineManager,
  useQueryClient,
} from "@tanstack/react-query";
import NetInfo from "@react-native-community/netinfo";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AppStateStatus } from "react-native";
import { AppState, Platform } from "react-native";

import { globalStorage } from "@/lib/kv";
import { logger } from "@/lib/logger";
import { syncStoredPlanIntentWithUser } from "@/lib/planIntent";
import { createQueryClient } from "@/lib/queryClient";
import { signedInUserChange } from "@/lib/signedInUser";

// Configure online manager with NetInfo.
// NetInfo fires immediately on subscribe (handles initial state) and returns
// its own unsubscribe function — no race-condition workaround needed.
onlineManager.setEventListener((setOnline) => {
  return NetInfo.addEventListener((state) => {
    setOnline(state.isConnected ?? true); // Default to online if unknown
  });
});

/**
 * Clears what the app holds for one account when the signed-in user is
 * replaced, so none of it can be shown to, sent as, or turned into a plan
 * for the next account on the device:
 * - cached server data, and writes still waiting to be sent
 * - the onboarding answer kept in device storage (who the first plan is
 *   for), which stays there when the plan couldn't be created
 *
 * This is the one place that covers every way a session ends. It sits above
 * KeyValueProvider, which unmounts everything below it when the user
 * changes; a watcher down there is removed before its effect can run.
 * useSignOut also clears before it calls Clerk; the second clear here is
 * harmless and removes anything fetched in between.
 *
 * Signing in (nobody, then a user) clears nothing: sign-up needs the
 * onboarding answer given just before it. Instead, the stored answer is
 * tied to that user here, the moment their session starts: their id is
 * written on it, and an answer carrying another user's id is removed. A
 * session can also end while the app is closed, where no change is seen;
 * the id is what keeps the answer from the next account then.
 *
 * Renders nothing. It is a component of its own so that Clerk's re-renders
 * (one for every token refresh) stay out of the provider's children, and it
 * is rendered ahead of them so its effect runs before theirs.
 */
function SignedInUserCacheReset() {
  const { isLoaded, userId } = useAuth();
  const queryClient = useQueryClient();
  // The user id seen last; undefined until Clerk has loaded.
  const lastUserId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!isLoaded) return;
    const previousUserId = lastUserId.current;
    const currentUserId = userId ?? null;
    lastUserId.current = currentUserId;

    const change = signedInUserChange(previousUserId, currentUserId);

    // The stored onboarding answer first, on every reading: dropped when
    // the user was replaced, otherwise tied to whoever is signed in. The
    // provider below reads it when it mounts again, which is after this
    // effect.
    try {
      const outcome = syncStoredPlanIntentWithUser(
        globalStorage,
        change,
        currentUserId,
        Date.now(),
      );
      if (outcome === "removed") {
        logger.info("Stored onboarding answer was another user's: removed");
      }
    } catch (error) {
      logger.error("Couldn't update the stored onboarding answer", error);
    }

    if (change === "none") return;
    logger.info("Signed-in user replaced: clearing cached server data", {
      change,
    });

    if (change === "signed_out") {
      // The signed-in screens are gone, so nothing is left reading the
      // cache: remove everything.
      queryClient.clear();
      return;
    }
    // Another user without a sign-out in between: screens are still
    // mounted. Removing a query doesn't tell the screens reading it, so
    // reset instead: every query loses its data, and the ones on screen are
    // fetched again for the new user.
    queryClient.getMutationCache().clear();
    queryClient.resetQueries();
  }, [isLoaded, userId, queryClient]);

  return null;
}

interface QueryProviderProps {
  children: ReactNode;
}

export function QueryProvider({ children }: QueryProviderProps) {
  // Create a stable QueryClient instance
  const [queryClient] = useState(() => createQueryClient());

  // Set up focus manager for React Native — refetches stale queries when
  // the app returns to the foreground.
  useEffect(() => {
    function onAppStateChange(status: AppStateStatus) {
      if (Platform.OS !== "web") {
        focusManager.setFocused(status === "active");
      }
    }

    const subscription = AppState.addEventListener("change", onAppStateChange);

    return () => subscription.remove();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <SignedInUserCacheReset />
      {children}
    </QueryClientProvider>
  );
}
