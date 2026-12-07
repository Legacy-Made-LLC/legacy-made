/**
 * Entitlements API Service - Fetches user entitlement information
 */

import type { ApiClient } from "./client";
import type { EntitlementInfo, TierSummary } from "./types";

/**
 * Create entitlements service bound to an API client
 */
export function createEntitlementsService(client: ApiClient) {
  return {
    /**
     * Get the current user's entitlements
     */
    getEntitlements: async (): Promise<EntitlementInfo> => {
      return client.get<EntitlementInfo>("/entitlements");
    },

    /**
     * Get entitlements for a specific plan (plan owner's entitlements).
     * Used when viewing a shared plan so the frontend can gate features
     * based on what the plan owner's subscription supports.
     */
    getPlanEntitlements: async (planId: string): Promise<EntitlementInfo> => {
      return client.get<EntitlementInfo>(`/plans/${planId}/entitlements`);
    },

    /**
     * Force a server-side reconcile against RC's REST API view of the
     * subscriber, then return the freshly recomputed EntitlementInfo.
     * Self-healing path for when our DB has drifted (missed webhook).
     * Idempotent.
     */
    syncEntitlements: async (): Promise<EntitlementInfo> => {
      return client.post<EntitlementInfo>("/entitlements/sync", {});
    },

    /**
     * Limits of the tiers the paywall compares (Free and Individual), so the
     * paywall shows the server's numbers instead of hardcoded copies.
     */
    getTiers: async (): Promise<TierSummary[]> => {
      return client.get<TierSummary[]>("/entitlements/tiers");
    },
  };
}

/**
 * Type for the entitlements service
 */
export type EntitlementsService = ReturnType<typeof createEntitlementsService>;
