/**
 * Copy for a paid subscriber who reaches one of their subscription's limits.
 *
 * The paywall only sells Individual, so sending someone who already pays
 * there would offer them the subscription they have. They get an info sheet
 * instead.
 *
 * Wording: "subscription" is what the user pays for; "plan" is one person's
 * plan in the app. An account can hold several plans, so the two are never
 * mixed.
 */

import { formatStorageMB } from "./quota";

export interface PaidLimitCopy {
  title: string;
  message: string;
}

export interface PaidLimitContext {
  /** Trusted contacts each plan may have; -1 or undefined when unknown or unlimited */
  trustedContactsLimit?: number;
  /** The account's storage limit in MB; -1 or undefined when unknown or unlimited */
  storageLimitMB?: number;
  /**
   * How many plans the subscription includes, counting the first; null or
   * undefined when unknown or unlimited
   */
  plansIncluded?: number | null;
}

/**
 * The note for an account at its plan limit whose subscription hasn't
 * loaded. It can't say "subscription": the account may be on Free.
 */
export const PLAN_LIMIT_NOTE_TIER_UNKNOWN =
  "You\u2019ve reached the number of plans your account includes.";

/** What a screen does when the account can't add another plan. */
export type PlanLimitResponse = "paywall" | "note";

/**
 * Whether the plan limit opens the paywall or shows a plain note.
 * - Free: the paywall, since upgrading makes room.
 * - A subscriber: a note; there is nothing more to buy.
 * - Subscription not loaded: a note too. The Free defaults stand in until
 *   it loads, and selling an upgrade to someone who may already subscribe
 *   would be wrong.
 * @param tier.isKnown whether the account's own subscription has loaded
 * @param tier.isFree whether that subscription is the Free tier
 */
export function planLimitResponse(tier: {
  isKnown: boolean;
  isFree: boolean;
}): PlanLimitResponse {
  return tier.isKnown && tier.isFree ? "paywall" : "note";
}

/**
 * The plain note for a subscriber who has every plan their subscription
 * includes. Shown inline next to "Add a plan"; never sells anything.
 * @param plansIncluded - plans the subscription includes, counting the first
 */
export function planLimitNote(plansIncluded?: number | null): string {
  if (
    plansIncluded === undefined ||
    plansIncluded === null ||
    plansIncluded < 1
  ) {
    return "You\u2019ve reached the number of plans your subscription includes.";
  }
  return plansIncluded === 1
    ? "Your subscription includes 1 plan, and you\u2019ve reached that number."
    : `Your subscription includes ${plansIncluded} plans, and you\u2019ve reached that number.`;
}

/**
 * Picks the info-sheet wording for the limit behind an upgrade placement.
 * @param placement - RC Targeting placement the caller would have opened, e.g. "trusted_limit_reached"
 * @param context - the subscription's limits, used to name the number in the message
 * @returns a title and message that point to freeing space, not buying more
 */
export function paidLimitCopy(
  placement: string | undefined,
  context: PaidLimitContext = {},
): PaidLimitCopy {
  if (placement === "trusted_limit_reached") {
    const limit = context.trustedContactsLimit;
    // The limit is per plan, and the open plan may be someone else's.
    const includes =
      limit !== undefined && limit > 0
        ? `Each plan includes ${limit} trusted ${limit === 1 ? "contact" : "contacts"}.`
        : "This plan\u2019s trusted contact spots are all in use.";
    return {
      title: "All Trusted Contact Spots Are in Use",
      message: `${includes} Remove one you no longer need on this plan to invite someone new.`,
    };
  }

  if (placement === "plan_limit_reached") {
    return {
      title: "All Your Plans Are in Use",
      message: planLimitNote(context.plansIncluded),
    };
  }

  if (placement === "storage_limit") {
    const limit = context.storageLimitMB;
    const includes =
      limit !== undefined && limit > 0
        ? `Your subscription includes ${formatStorageMB(limit)} of secure storage.`
        : "Your subscription\u2019s secure storage is full.";
    return {
      title: "Your Storage Is Full",
      message: `${includes} Delete files you no longer need to make room.`,
    };
  }

  return {
    title: "You\u2019ve Reached Your Subscription\u2019s Limit",
    message:
      "Your subscription doesn\u2019t have room for more here. Remove something you no longer need to make space.",
  };
}
