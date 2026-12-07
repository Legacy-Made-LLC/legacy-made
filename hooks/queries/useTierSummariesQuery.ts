/**
 * Free and Individual limits for the paywall's plan comparison.
 *
 * The limits only change with an API deploy, so they're cached for an hour.
 * Callers fall back to FALLBACK_TIERS (lib/paywall) while this loads or if
 * it fails; see planLimitsFrom.
 */

import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/api";
import { queryKeys } from "@/lib/queryKeys";

export function useTierSummariesQuery() {
  const { entitlements, isSignedIn, isLoaded } = useApi();

  return useQuery({
    queryKey: queryKeys.tierSummaries(),
    queryFn: () => entitlements.getTiers(),
    enabled: isLoaded && isSignedIn,
    staleTime: 60 * 60 * 1000,
    retry: 1,
  });
}
