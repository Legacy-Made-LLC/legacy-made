/**
 * Entitlements Query Hooks
 *
 * TanStack Query hooks for fetching entitlement data.
 * - useEntitlementsQuery: current user's own entitlements (account menu display)
 * - usePlanEntitlementsQuery: entitlements for the active plan (all access checks)
 */

import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/api";
import type { EntitlementsService } from "@/api/entitlements";
import { queryKeys } from "@/lib/queryKeys";

/** How long a plan's entitlements count as fresh (5 minutes). */
const PLAN_ENTITLEMENTS_STALE_MS = 5 * 60 * 1000;

/**
 * Hook to fetch the current user's entitlements
 *
 * Uses a 5-minute stale time since entitlements don't change often.
 * Refetches on app focus to catch subscription changes.
 */
export function useEntitlementsQuery() {
  const { entitlements, isSignedIn, isLoaded } = useApi();

  return useQuery({
    queryKey: queryKeys.entitlements.current(),
    queryFn: () => entitlements.getEntitlements(),
    enabled: isLoaded && isSignedIn,
    staleTime: 5 * 60 * 1000, // 5 minutes
    refetchOnWindowFocus: true,
  });
}

/**
 * Hook to fetch entitlements for the active plan.
 *
 * The backend resolves the correct entitlements for any plan — whether
 * it's the user's own or a shared plan. Used for all access checks
 * (pillar locks, quotas, storage). Only enabled when a planId is provided.
 */
export function usePlanEntitlementsQuery(planId: string | null) {
  const { entitlements, isSignedIn, isLoaded } = useApi();

  return useQuery({
    ...planEntitlementsQueryOptions(planId ?? "", entitlements),
    enabled: isLoaded && isSignedIn && planId !== null,
    refetchOnWindowFocus: true,
  });
}

/**
 * The query for one plan's entitlements, for the hook above and for loading
 * a plan's entitlements ahead of opening it.
 *
 * @param planId the plan
 * @param entitlements the entitlements API
 */
export function planEntitlementsQueryOptions(
  planId: string,
  entitlements: Pick<EntitlementsService, "getPlanEntitlements">,
) {
  return {
    queryKey: queryKeys.entitlements.forPlan(planId),
    queryFn: () => entitlements.getPlanEntitlements(planId),
    staleTime: PLAN_ENTITLEMENTS_STALE_MS,
  };
}
