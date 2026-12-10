/**
 * Deleting and restoring a plan the user owns.
 *
 * A deleted plan isn't removed right away: the API keeps it for 30 days,
 * during which its owner can restore it as it was. This module holds what
 * the screens say about that, and the changes to the cached plan lists.
 */

import { ApiClientError } from "@/api/errors";
import type { DeletedPlan, Plan } from "@/api/types";
import { isQuotaExceededFor } from "@/lib/entitlementHelpers";
import {
  getOwnedPlanName,
  getOwnedPlanNameInSentence,
} from "@/lib/planDisplay";

/**
 * Days a deleted plan can be restored. The API decides the real date
 * (`purgeAt`); this is only for text shown before a plan is deleted.
 */
export const PLAN_RESTORE_WINDOW_DAYS = 30;

/** The API's code for "too many deleted plans waiting". Never changes. */
const DELETED_PLANS_LIMIT_CODE = "deleted_plans_limit_reached";

const TOO_MANY_REQUESTS_STATUS = 429;

const TOO_MANY_REQUESTS_MESSAGE =
  "You’ve deleted or restored plans several times in a short while. Please wait a little and try again.";

/**
 * The account's original plan: the only plan a key kept by an app version
 * before 1.5.0 can belong to.
 *
 * - An API with plan deletion marks it (`isOriginalPlan`). When it marks
 *   none, the original plan is deleted or gone for good, and no plan here
 *   may take its place.
 * - An older API sends no mark. There a plan can't be deleted, so the
 *   original is the one created first.
 *
 * @param plans the plans the user owns
 * @returns the plan's id, or null when none of the plans is the original
 */
export function findOriginalPlanId(plans: readonly Plan[]): string | null {
  const marked = plans.find((plan) => plan.isOriginalPlan === true);
  if (marked) return marked.id;

  const apiMarksPlans = plans.some((plan) => plan.isOriginalPlan !== undefined);
  if (apiMarksPlans) return null;

  let oldest: Plan | null = null;
  for (const plan of plans) {
    if (!oldest || plan.createdAt < oldest.createdAt) oldest = plan;
  }
  return oldest?.id ?? null;
}

/** The question asked before a plan is deleted. */
export interface DeletePlanConfirmation {
  title: string;
  message: string;
  /** Label of the button that deletes */
  confirmLabel: string;
}

/**
 * What to ask before deleting a plan.
 * @param plan the plan about to be deleted
 */
export function describeDeleteConfirmation(plan: Plan): DeletePlanConfirmation {
  return {
    title: `Delete ${getOwnedPlanNameInSentence(plan)}?`,
    message:
      "It will be taken off your plans. Anyone it’s shared with will lose access and be told by email.\n\n" +
      `You can restore it from the Plans tab for ${PLAN_RESTORE_WINDOW_DAYS} days. After that, everything in it is deleted for good.`,
    confirmLabel: "Delete Plan",
  };
}

/**
 * What to tell the person when a plan couldn't be deleted.
 * @param error what the delete request rejected with
 */
export function describeDeleteError(error: unknown): string {
  if (error instanceof ApiClientError) {
    // The API's sentence for this one is written to be shown as it is.
    if (error.originalError?.code === DELETED_PLANS_LIMIT_CODE) {
      return error.message;
    }
    if (error.statusCode === 404) {
      return "This plan has already been deleted.";
    }
    if (error.statusCode === TOO_MANY_REQUESTS_STATUS) {
      return TOO_MANY_REQUESTS_MESSAGE;
    }
  }
  return "We couldn’t delete this plan just now. Please try again in a moment.";
}

/** Why a plan couldn't be restored, and what to do about it. */
export type RestoreFailure =
  /** The account's plans are all in use: show the plan limit. */
  | { kind: "plan-limit" }
  /** Show this sentence under the plan. */
  | { kind: "message"; message: string };

/**
 * What to do when a plan couldn't be restored.
 *
 * @param error what the restore request rejected with
 * @returns "plan-limit" when the account has no room for the plan, else a
 *   sentence to show
 */
export function describeRestoreError(error: unknown): RestoreFailure {
  if (isQuotaExceededFor(error, "family_profiles")) {
    return { kind: "plan-limit" };
  }
  if (error instanceof ApiClientError) {
    if (error.statusCode === 409) {
      return {
        kind: "message",
        message:
          "You’ve started a new plan of your own since this one was deleted, so it can’t be restored.",
      };
    }
    if (error.statusCode === 404) {
      return {
        kind: "message",
        message: "This plan can no longer be restored.",
      };
    }
    if (error.statusCode === TOO_MANY_REQUESTS_STATUS) {
      return {
        kind: "message",
        message: TOO_MANY_REQUESTS_MESSAGE,
      };
    }
  }
  return {
    kind: "message",
    message:
      "We couldn’t restore this plan just now. Please try again in a moment.",
  };
}

/**
 * The line under a deleted plan's name: how long it can still be restored.
 *
 * @param plan the deleted plan
 * @param timeZone IANA zone to write the date in; the device's when omitted
 * @returns e.g. "Can be restored until January 9"
 */
export function describeRestoreDeadline(
  plan: DeletedPlan,
  timeZone?: string,
): string {
  const lastDay = new Date(plan.purgeAt).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone,
  });
  return `Can be restored until ${lastDay}`;
}

/** What a screen reader says for a deleted plan's restore button. */
export function describeRestoreAction(plan: DeletedPlan): string {
  return `Restore ${getOwnedPlanName(plan)}`;
}

/**
 * The owned-plans list after one of the plans was deleted.
 * @param owned the cached list; undefined when it never loaded
 */
export function withoutPlan<PlanLike extends Plan>(
  owned: readonly PlanLike[] | undefined,
  planId: string,
): PlanLike[] | undefined {
  return owned?.filter((plan) => plan.id !== planId);
}

/**
 * The deleted-plans list after a plan was deleted: most recent first, the
 * order the API lists them in.
 * @param deleted the cached list; undefined when it never loaded (it is
 *   left that way, so the list is read from the API when next shown)
 */
export function withDeletedPlan(
  deleted: readonly DeletedPlan[] | undefined,
  plan: DeletedPlan,
): DeletedPlan[] | undefined {
  if (!deleted) return undefined;
  return [plan, ...deleted.filter((other) => other.id !== plan.id)];
}

/**
 * The owned-plans list after a plan was restored. The API's next answer
 * puts it in its usual place; until then it goes last.
 * @param owned the cached list; undefined when it never loaded
 */
export function withRestoredPlan(
  owned: readonly Plan[] | undefined,
  plan: Plan,
): Plan[] | undefined {
  if (!owned) return undefined;
  return [...owned.filter((other) => other.id !== plan.id), plan];
}
