/**
 * Plans Query Hook
 *
 * TanStack Query hooks for fetching the plans the user owns, and the ones
 * they deleted that can still be restored.
 */

import { useAuth } from "@clerk/expo";
import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/api";
import { queryKeys } from "@/lib/queryKeys";

/**
 * Hook to fetch the plans the current user owns.
 *
 * - Uses a 5-minute stale time since plans rarely change.
 * - Refetches on app focus to catch changes made on another device.
 * - The list is cached per user: when the signed-in user changes, the hook
 *   reports no data until the new user's list has been fetched.
 */
export function usePlansQuery() {
  const { plans, isSignedIn, isLoaded } = useApi();
  const { userId } = useAuth();

  return useQuery({
    queryKey: queryKeys.plan.ownedBy(userId),
    queryFn: () => plans.list(),
    enabled: isLoaded && isSignedIn && !!userId,
    staleTime: 5 * 60 * 1000, // 5 minutes
    refetchOnWindowFocus: true,
  });
}

/**
 * Hook to fetch the plans the current user deleted that can still be
 * restored, most recently deleted first.
 *
 * - Cached per user, like the owned plans.
 * - Deleting or restoring a plan on this device updates the list directly
 *   (see usePlanMutations); a change made on another device shows after the
 *   stale time or the next app focus.
 */
export function useDeletedPlansQuery() {
  const { plans, isSignedIn, isLoaded } = useApi();
  const { userId } = useAuth();

  return useQuery({
    queryKey: queryKeys.plan.deletedBy(userId),
    queryFn: () => plans.listDeleted(),
    enabled: isLoaded && isSignedIn && !!userId,
    staleTime: 5 * 60 * 1000, // 5 minutes
    refetchOnWindowFocus: true,
  });
}
