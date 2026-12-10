/**
 * Plans Query Hook
 *
 * TanStack Query hook for fetching the plans the user owns.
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
