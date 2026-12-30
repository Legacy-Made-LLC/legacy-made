/**
 * What the account menu says when a senior living community pays for
 * someone's access.
 *
 * The API sends `providedBy` only for the viewer's own access, never for a
 * plan they are helping on. Paying gives a community no way into a plan.
 */

import type { EntitlementInfo, SubscriptionTier } from "@/api/types";

export interface CoverageMenu {
  /** The community's name, or null when nobody else is paying */
  provider: string | null;
  /** ISO date the full access ends; null while nothing is ending */
  endsAt: string | null;
  /** Open the store's subscription screen */
  showManage: boolean;
  /**
   * They still pay for their own plan while a community covers them. Only
   * they can cancel that, so tell them.
   */
  showOwnSubscriptionNote: boolean;
  /** Offer a plan of their own */
  offer: "upgrade" | "keep_access" | null;
}

/**
 * @param input.providedBy - from GET /entitlements; missing on older APIs
 * @param input.hasStoreSubscription - the store says they pay for a plan now
 * @param input.isStoreDisabled - purchases aren't set up in this build
 */
export function coverageMenu(input: {
  tier: SubscriptionTier;
  providedBy: EntitlementInfo["providedBy"];
  hasStoreSubscription: boolean;
  isStoreDisabled: boolean;
}): CoverageMenu {
  const { tier, providedBy, hasStoreSubscription, isStoreDisabled } = input;
  if (!providedBy) {
    return {
      provider: null,
      endsAt: null,
      showManage: tier !== "free" && tier !== "lifetime" && !isStoreDisabled,
      showOwnSubscriptionNote: false,
      offer: tier === "free" ? "upgrade" : null,
    };
  }
  const endsAt = providedBy.endsAt;
  const isPaying = hasStoreSubscription && !isStoreDisabled;
  return {
    provider: providedBy.name,
    endsAt,
    showManage: isPaying,
    // Once the community's access is ending, their own plan is the one to keep.
    showOwnSubscriptionNote: isPaying && endsAt === null,
    offer:
      endsAt !== null && !hasStoreSubscription && !isStoreDisabled
        ? "keep_access"
        : null,
  };
}
