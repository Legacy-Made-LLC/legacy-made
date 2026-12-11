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
import { getOwnedPlanNameInSentence } from "@/lib/planDisplay";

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
 *
 * - Says what a deleted plan is like (nobody opens it, its owner included),
 *   who is told, and how long it can be restored.
 * - For the user's own plan it adds the one thing that gets in the way of a
 *   restore: a new plan of their own.
 *
 * @param plan the plan about to be deleted
 */
export function describeDeleteConfirmation(plan: Plan): DeletePlanConfirmation {
  const paragraphs = [
    "While it’s deleted, no one can open it, including you. Anyone it’s shared with will lose access, and we’ll let them know by email.",
    `You can restore it from Plans for the next ${PLAN_RESTORE_WINDOW_DAYS} days. After that, it and everything in it will be permanently deleted.`,
  ];
  if (plan.planType === "self") {
    paragraphs.push(
      "If you start a new plan of your own before then, this one can’t be restored while you have the new one.",
    );
  }
  return {
    title: `Delete ${getOwnedPlanNameInSentence(plan)}?`,
    message: paragraphs.join("\n\n"),
    confirmLabel: "Delete plan",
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
 * @param plan the plan that wasn't restored. A sentence about a plan that
 *   has left the list names it, since it can't be shown next to it.
 * @returns "plan-limit" when the account has no room for the plan, else a
 *   sentence to show
 */
export function describeRestoreError(
  error: unknown,
  plan: DeletedPlan,
): RestoreFailure {
  if (isQuotaExceededFor(error, "family_profiles")) {
    return { kind: "plan-limit" };
  }
  if (error instanceof ApiClientError) {
    if (error.statusCode === 409) {
      return { kind: "message", message: OWN_PLAN_IN_THE_WAY_NOTE };
    }
    if (error.statusCode === 404) {
      return {
        kind: "message",
        message: `${getOwnedPlanNameInSentence(plan, "start")} can no longer be restored.`,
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

/** What the Plans list says once a plan has been restored. */
export function describeRestored(plan: Plan): string {
  return `${getOwnedPlanNameInSentence(plan, "start")} has been restored.`;
}

/**
 * Why the person's own deleted plan can't be restored while they have a new
 * plan of their own. The API answers 409; the app also says it without
 * asking, when it can see the new plan.
 */
export const OWN_PLAN_IN_THE_WAY_NOTE =
  "You’ve started a new plan of your own since this one was deleted. An account keeps one plan of its own, so this one can’t be restored while you have the new one.";

/**
 * Whether a deleted plan is the person's own and a newer plan of their own
 * stands in the way of restoring it.
 *
 * @param plan the deleted plan
 * @param selfPlan the person's own live plan, if they have one
 */
export function isOwnPlanInTheWay(
  plan: DeletedPlan,
  selfPlan: Plan | null,
): boolean {
  return (
    plan.planType === "self" && selfPlan !== null && selfPlan.id !== plan.id
  );
}

/**
 * What to add to the plan-limit note when a restore is what it stopped.
 * The note itself says the account's plans are all in use.
 */
export const RESTORE_NEEDS_ROOM_NOTE =
  "To restore this plan, you’d need to delete another one first.";

const HOUR_MS = 60 * 60 * 1000;

/** "January 9", for the calendar day `instant` falls on in `timeZone`. */
function formatDay(instant: Date, timeZone: string | undefined): string {
  return instant.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone,
  });
}

/**
 * The calendar day before the one `instant` falls on.
 *
 * Steps back an hour at a time until the day changes, so a day of 23 or 25
 * hours (a clock change) can't make it skip or repeat a day.
 */
function formatDayBefore(instant: Date, timeZone: string | undefined): string {
  const day = formatDay(instant, timeZone);
  for (let hoursBack = 1; hoursBack <= 25; hoursBack++) {
    const earlier = new Date(instant.getTime() - hoursBack * HOUR_MS);
    const earlierDay = formatDay(earlier, timeZone);
    if (earlierDay !== day) return earlierDay;
  }
  return day;
}

/**
 * How long a deleted plan can still be restored, worded to follow "can be
 * restored" or "you can restore it".
 *
 * `purgeAt` is a moment, usually in the middle of a day, so naming that day
 * would promise hours the plan doesn't have:
 * - Before the last day: the last whole day, "through January 8".
 * - On the last day: the time, "until 3:00 PM today".
 *
 * @param plan the deleted plan
 * @param now the current time
 * @param timeZone IANA zone to write the date in; the device's when omitted
 * @returns the phrase, or null once the plan can't be restored anymore
 */
export function describeRestoreWindow(
  plan: DeletedPlan,
  now: Date,
  timeZone?: string,
): string | null {
  const purgeAt = new Date(plan.purgeAt);
  if (purgeAt.getTime() <= now.getTime()) return null;

  // Same month and day means the same day: the window is 30 days long.
  // Not "less than 24 hours left", which is wrong on a 25-hour day.
  const isLastDay = formatDay(purgeAt, timeZone) === formatDay(now, timeZone);
  if (isLastDay) {
    const time = purgeAt.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    });
    return `until ${time} today`;
  }
  return `through ${formatDayBefore(purgeAt, timeZone)}`;
}

/**
 * Whether a deleted plan can still be restored. A plan stays in the list
 * for a while after its 30 days end, until the server removes it.
 *
 * @param plan the deleted plan
 * @param now the current time
 */
export function canStillBeRestored(plan: DeletedPlan, now: Date): boolean {
  return new Date(plan.purgeAt).getTime() > now.getTime();
}

/**
 * The line under a deleted plan's name: how long it can still be restored.
 *
 * @param plan the deleted plan
 * @param now the current time
 * @param timeZone IANA zone to write the date in; the device's when omitted
 * @returns e.g. "Can be restored through January 8"
 */
export function describeRestoreDeadline(
  plan: DeletedPlan,
  now: Date,
  timeZone?: string,
): string {
  const restoreWindow = describeRestoreWindow(plan, now, timeZone);
  return restoreWindow
    ? `Can be restored ${restoreWindow}`
    : "Can no longer be restored";
}

/**
 * What the Plans list says right after a plan was deleted. The plan sits in
 * "Recently deleted" at the end of the list, usually off screen.
 *
 * @param plan the plan just deleted
 * @param now the current time
 * @param timeZone IANA zone to write the date in; the device's when omitted
 */
export function describeDeleted(
  plan: DeletedPlan,
  now: Date,
  timeZone?: string,
): string {
  const name = getOwnedPlanNameInSentence(plan, "start");
  const restoreWindow = describeRestoreWindow(plan, now, timeZone);
  return restoreWindow
    ? `${name} was deleted. You can restore it below ${restoreWindow}.`
    : `${name} was deleted.`;
}

/** What a screen reader says for a deleted plan's restore button. */
export function describeRestoreAction(plan: DeletedPlan): string {
  return `Restore ${getOwnedPlanNameInSentence(plan)}`;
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
