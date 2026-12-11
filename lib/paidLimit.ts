/**
 * Copy for a paid subscriber who reaches one of their subscription's limits.
 *
 * The paywall only sells Individual, so sending someone who already pays
 * there would offer them the subscription they have. They get an info sheet
 * instead.
 *
 * Also here: what an account sees when it can't add another plan, which for
 * some Free accounts is a note too (see planLimitResponse).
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

/** What the app knows about an account that can't add another plan. */
export interface PlanLimitAccount {
  /** Whether the account's own subscription has loaded */
  isKnown: boolean;
  /** Whether that subscription is the Free tier */
  isFree: boolean;
  /** Plans the account owns now */
  ownedPlanCount: number;
  /**
   * Plans the account's subscription includes, counting the first; null
   * when unknown or unlimited
   */
  plansIncluded: number | null;
  /**
   * Plans the subscription on sale (Individual) includes, counting the
   * first; null when unknown or unlimited
   */
  plansOnSale: number | null;
}

/**
 * The server's numbers from a refused "create plan" request. They are newer
 * than what the app had loaded when it sent the request.
 */
export interface PlanLimitRefusal {
  /** Plans the account includes, counting the first; null when not sent */
  plansIncluded: number | null;
  /** Plans the account owns; null when not sent */
  ownedPlanCount: number | null;
}

/** A whole number of zero or more, as the server sends a count or a limit. */
const isCount = (value: number | undefined): value is number =>
  value !== undefined && Number.isInteger(value) && value >= 0;

/**
 * Read the plan numbers out of the server's refusal of a new plan.
 * @param details the refusal's `details` for the `family_profiles` quota,
 *   which counts plans beyond the first; undefined when the server sent none
 * @returns the numbers counting the first plan; null for each one missing
 */
export function planLimitRefusalFrom(
  details: { limit?: number; current?: number } | undefined,
): PlanLimitRefusal {
  return {
    plansIncluded: isCount(details?.limit) ? details.limit + 1 : null,
    ownedPlanCount: isCount(details?.current) ? details.current + 1 : null,
  };
}

/**
 * How many plans the account owns: the larger of what the app has loaded
 * and what a refusal reported.
 */
function ownedPlanCountOf(
  account: PlanLimitAccount,
  refusal: PlanLimitRefusal | null,
): number {
  return Math.max(account.ownedPlanCount, refusal?.ownedPlanCount ?? 0);
}

/**
 * True when the account already owns as many plans as the subscription on
 * sale includes, so buying it would make no room.
 */
function ownsAllPlansOnSale(
  account: PlanLimitAccount,
  refusal: PlanLimitRefusal | null,
): boolean {
  return (
    account.plansOnSale !== null &&
    ownedPlanCountOf(account, refusal) >= account.plansOnSale
  );
}

/**
 * Whether the plan limit opens the paywall or shows a plain note.
 * - Free: the paywall, since upgrading makes room.
 * - Free, but already owning as many plans as the subscription on sale
 *   includes (plans kept after a subscription ended): a note. The paywall
 *   would promise room it can't give.
 * - A subscriber: a note; there is nothing more to buy.
 * - Subscription not loaded: a note too. The Free defaults stand in until
 *   it loads, and selling an upgrade to someone who may already subscribe
 *   would be wrong.
 * @param account the account's subscription and plan counts
 * @param refusal the server's numbers, when it refused a create
 */
export function planLimitResponse(
  account: PlanLimitAccount,
  refusal: PlanLimitRefusal | null = null,
): PlanLimitResponse {
  if (!account.isKnown || !account.isFree) return "note";
  return ownsAllPlansOnSale(account, refusal) ? "note" : "paywall";
}

/** "1 plan", "3 plans". */
const countPlans = (count: number) =>
  `${count} ${count === 1 ? "plan" : "plans"}`;

/**
 * The note for a Free account that owns as many plans as the subscription
 * on sale includes, or more. It says that there is no room for another
 * plan, and why subscribing wouldn't change that.
 * - "The subscription available today" keeps it from reading as if the
 *   account already subscribes.
 * - It also stays true for someone whose plans date from a larger
 *   subscription they once had, which "a subscription" would not.
 * @param ownedPlanCount plans the account owns
 * @param plansOnSale plans the subscription on sale includes
 */
export function plansOnSaleReachedNote(
  ownedPlanCount: number,
  plansOnSale: number,
): string {
  return `There isn\u2019t room to add another plan. You have ${countPlans(ownedPlanCount)}, and the subscription available today includes up to ${plansOnSale}.`;
}

/**
 * The note after the server refuses a new plan, built from its numbers.
 * It doesn't say "subscription": what the app had loaded was out of date,
 * so the account may be on Free.
 * @param plansIncluded plans the server says the account includes, counting
 *   the first; null when it sent no number
 * @param ownedPlanCount plans the account owns, when known. An account that
 *   owns more than it includes (plans kept after a subscription ended) is
 *   told both numbers, since "reached that number" wouldn't match the list
 *   on screen.
 */
export function planLimitRefusalNote(
  plansIncluded: number | null,
  ownedPlanCount: number | null = null,
): string {
  if (plansIncluded === null || plansIncluded < 1) {
    return PLAN_LIMIT_NOTE_TIER_UNKNOWN;
  }
  if (ownedPlanCount !== null && ownedPlanCount > plansIncluded) {
    return `Your account includes ${countPlans(plansIncluded)}, and you already have ${ownedPlanCount}.`;
  }
  return `Your account includes ${countPlans(plansIncluded)}, and you\u2019ve reached that number.`;
}

/**
 * The plain note for an account that can't add a plan and isn't shown the
 * paywall (see planLimitResponse).
 * 1. Owns as many plans as the subscription on sale includes: say so.
 * 2. The server refused a create: its numbers (with the plan count when
 *    the account owns more than it includes), or wording without a number.
 * 3. Subscription not loaded, or Free: wording that names no subscription.
 * 4. A subscriber: how many plans the subscription includes (with the plan
 *    count when the account owns more than that).
 * @param account the account's subscription and plan counts
 * @param refusal the server's numbers, when it refused a create
 */
export function planLimitNoteFor(
  account: PlanLimitAccount,
  refusal: PlanLimitRefusal | null = null,
): string {
  if (
    account.isKnown &&
    account.isFree &&
    account.plansOnSale !== null &&
    ownsAllPlansOnSale(account, refusal)
  ) {
    return plansOnSaleReachedNote(
      ownedPlanCountOf(account, refusal),
      account.plansOnSale,
    );
  }
  if (refusal) {
    return planLimitRefusalNote(
      refusal.plansIncluded,
      ownedPlanCountOf(account, refusal),
    );
  }
  if (!account.isKnown || account.isFree) return PLAN_LIMIT_NOTE_TIER_UNKNOWN;
  return planLimitNote(account.plansIncluded, account.ownedPlanCount);
}

/** Why a note is showing under an action that adds a plan. */
export type AddPlanNoticeKind =
  /** The action failed */
  | "error"
  /** The plan limit, worded from the numbers the app had loaded */
  | "limit"
  /** The plan limit, after the server refused the action */
  | "refusal";

/**
 * Whether a note under "add a plan" is dropped when the account's plan
 * limit numbers change.
 * - "limit": yes. Its sentence was built from the old numbers and may no
 *   longer be true.
 * - "refusal": no. Showing it is what refreshes the numbers, so they change
 *   a moment later; dropping it then would leave the person with no answer.
 *   It stays until their next action.
 * - "error": no. It stays until the next try.
 * @param kind why the note is showing
 */
export function isDroppedWhenLimitChanges(kind: AddPlanNoticeKind): boolean {
  return kind === "limit";
}

/**
 * Whether a note under "add a plan" already says what the plan-limit note in
 * its usual place would, so that one steps aside and the limit is never on
 * screen twice.
 * @param notice the note under the action, or null when there is none
 * @param limitNote the plan-limit note for the account as it stands now
 */
export function coversLimitNote(
  notice: { kind: AddPlanNoticeKind; message: string } | null,
  limitNote: string,
): boolean {
  if (!notice) return false;
  return notice.kind === "refusal" || notice.message === limitNote;
}

/**
 * The plain note for a subscriber who has every plan their subscription
 * includes. Shown inline next to "Add a plan"; never sells anything.
 * @param plansIncluded - plans the subscription includes, counting the first
 * @param ownedPlanCount - plans the account owns, when known. An account
 *   that owns more than its subscription includes (it moved to a smaller
 *   subscription and kept its plans) is told both numbers, since "reached
 *   that number" wouldn't match the list on screen.
 */
export function planLimitNote(
  plansIncluded?: number | null,
  ownedPlanCount: number | null = null,
): string {
  if (
    plansIncluded === undefined ||
    plansIncluded === null ||
    plansIncluded < 1
  ) {
    return "You\u2019ve reached the number of plans your subscription includes.";
  }
  if (ownedPlanCount !== null && ownedPlanCount > plansIncluded) {
    return `Your subscription includes ${countPlans(plansIncluded)}, and you already have ${ownedPlanCount}.`;
  }
  return `Your subscription includes ${countPlans(plansIncluded)}, and you\u2019ve reached that number.`;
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
