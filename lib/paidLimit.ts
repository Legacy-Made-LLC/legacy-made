/**
 * Copy for a paid subscriber who reaches one of their plan's limits.
 *
 * The paywall only sells Individual, so sending someone who already pays
 * there would offer them the plan they have. They get an info sheet instead.
 */

import { formatStorageMB } from "./quota";

export interface PaidLimitCopy {
  title: string;
  message: string;
}

export interface PaidLimitContext {
  /** The plan's trusted-contact limit; -1 or undefined when unknown or unlimited */
  trustedContactsLimit?: number;
  /** The plan's storage limit in MB; -1 or undefined when unknown or unlimited */
  storageLimitMB?: number;
  /**
   * How many plans the subscription includes, counting the first; null or
   * undefined when unknown or unlimited
   */
  plansIncluded?: number | null;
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
 * @param context - the plan's limits, used to name the number in the message
 * @returns a title and message that point to freeing space, not buying more
 */
export function paidLimitCopy(
  placement: string | undefined,
  context: PaidLimitContext = {},
): PaidLimitCopy {
  if (placement === "trusted_limit_reached") {
    const limit = context.trustedContactsLimit;
    const includes =
      limit !== undefined && limit > 0
        ? `Your plan includes ${limit} trusted ${limit === 1 ? "contact" : "contacts"}.`
        : "Your plan's trusted contact spots are all in use.";
    return {
      title: "All Trusted Contact Spots Are in Use",
      message: `${includes} Remove a contact you no longer need to invite someone new.`,
    };
  }

  if (placement === "plan_limit_reached") {
    return {
      title: "You\u2019ve Reached Your Plan Limit",
      message: planLimitNote(context.plansIncluded),
    };
  }

  if (placement === "storage_limit") {
    const limit = context.storageLimitMB;
    const includes =
      limit !== undefined && limit > 0
        ? `Your plan includes ${formatStorageMB(limit)} of secure storage.`
        : "Your plan's secure storage is full.";
    return {
      title: "Your Storage Is Full",
      message: `${includes} Delete files you no longer need to make room.`,
    };
  }

  return {
    title: "You've Reached Your Plan's Limit",
    message:
      "Your plan doesn't have room for more here. Remove something you no longer need to make space.",
  };
}
