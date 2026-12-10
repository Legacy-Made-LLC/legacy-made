/**
 * Shared Plans Query Hook
 *
 * TanStack Query hook for fetching plans shared with the current user.
 */

import { useAuth } from "@clerk/expo";
import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/api";
import { queryKeys } from "@/lib/queryKeys";

/**
 * Hook to fetch all plans shared with the current user
 *
 * Uses a short stale time and always refetches on app focus because
 * shared plan statuses (pending → accepted, revoked, etc.) can change
 * at any time via the plan owner's actions.
 *
 * The list is cached under the signed-in user's id, so one account's list
 * is never read as another account's on the same device.
 */
export function useSharedPlansQuery() {
  const { sharedPlans, isSignedIn, isLoaded } = useApi();
  const { userId } = useAuth();

  return useQuery({
    queryKey: queryKeys.sharedPlans.forUser(userId),
    queryFn: () => sharedPlans.list(),
    enabled: isLoaded && isSignedIn,
    staleTime: 30 * 1000, // 30 seconds — statuses change frequently
    refetchOnWindowFocus: "always",
  });
}
