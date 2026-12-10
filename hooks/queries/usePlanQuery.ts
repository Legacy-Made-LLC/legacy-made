/**
 * Plans Query Hook
 *
 * TanStack Query hook for fetching the plans the user owns.
 */

import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/api";
import { queryKeys } from "@/lib/queryKeys";

/**
 * Hook to fetch the plans the current user owns.
 *
 * Uses a 5-minute stale time since plans rarely change.
 * Refetches on app focus to catch changes made on another device.
 */
export function usePlansQuery() {
  const { plans, isSignedIn, isLoaded } = useApi();

  return useQuery({
    queryKey: queryKeys.plan.owned(),
    queryFn: () => plans.list(),
    enabled: isLoaded && isSignedIn,
    staleTime: 5 * 60 * 1000, // 5 minutes
    refetchOnWindowFocus: true,
  });
}
