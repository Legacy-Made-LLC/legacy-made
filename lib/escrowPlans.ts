/**
 * Legacy Made recovery ("escrow" in code), plan by plan
 *
 * Each plan the user owns has its own switch:
 * - On: Legacy Made holds an escrow copy of that plan's key.
 * - Off: it holds none. That is the owner's choice, so nothing here treats
 *   a plan with the switch off as a gap.
 *
 * Only pure functions live here, so the rules can be tested without the app.
 */

import type { DekRecord } from "@/api/keys";
import type { Plan } from "@/api/types";
import type { EscrowBackupStatus, EscrowPlanStatus } from "@/lib/crypto/types";

/** The parts of a stored key copy these rules read. */
type KeyCopy = Pick<DekRecord, "planId" | "dekType" | "createdAt">;

/** The parts of a plan the new-plan rule reads. */
type PlanAge = Pick<Plan, "id" | "planType" | "createdAt">;

/**
 * Work out, for each owned plan, whether Legacy Made recovery is on.
 *
 * @param planIds ids of the plans the user owns; sets the order of the result
 * @param keyCopies every key copy the server lists for the account
 * @returns one status per plan id, in the same order
 */
export function getEscrowPlanStatuses(
  planIds: readonly string[],
  keyCopies: readonly KeyCopy[],
): EscrowPlanStatus[] {
  return planIds.map((planId) => {
    const escrowCopy = keyCopies.find(
      (copy) => copy.dekType === "escrow" && copy.planId === planId,
    );
    return {
      planId,
      isOn: escrowCopy !== undefined,
      since: escrowCopy?.createdAt ?? null,
    };
  });
}

/**
 * Sum the per-plan statuses up into the account-level status.
 *
 * @param plans one status per owned plan
 * @param lastTurnedOffAt when recovery was last turned off for any plan
 *   (ISO timestamp), or null. Only reported while every plan is off.
 * @returns `configured` is true when at least one plan has recovery on;
 *   `createdAt` is the date of the first such plan in the list
 */
export function buildEscrowStatus(
  plans: EscrowPlanStatus[],
  lastTurnedOffAt: string | null,
): EscrowBackupStatus {
  const firstPlanOn = plans.find((plan) => plan.isOn);
  return {
    configured: firstPlanOn !== undefined,
    createdAt: firstPlanOn?.since ?? null,
    removedAt: firstPlanOn ? null : lastTurnedOffAt,
    plans,
  };
}

/**
 * The status after one plan's switch changed, without asking the server
 * again. Used to show a change the server has just confirmed.
 *
 * @param escrow the status before the change
 * @param change the plan, its new setting, and when it changed (ISO timestamp)
 * @returns the new status; `escrow` itself when it doesn't list the plan
 */
export function applyEscrowChange(
  escrow: EscrowBackupStatus,
  change: { planId: string; isOn: boolean; at: string },
): EscrowBackupStatus {
  if (!escrow.plans.some((plan) => plan.planId === change.planId)) {
    return escrow;
  }

  // 1. Replace the changed plan's status. A plan that was already on keeps
  //    its date.
  const plans = escrow.plans.map((plan): EscrowPlanStatus => {
    if (plan.planId !== change.planId) return plan;
    if (!change.isOn) return { planId: plan.planId, isOn: false, since: null };
    return {
      planId: plan.planId,
      isOn: true,
      since: plan.isOn && plan.since ? plan.since : change.at,
    };
  });

  // 2. Sum up again. Turning a plan off is the newest "turned off" moment.
  return buildEscrowStatus(plans, change.isOn ? escrow.removedAt : change.at);
}

/**
 * Whether a newly created plan starts with Legacy Made recovery on.
 *
 * - The account has an own plan: the new plan copies its setting.
 * - No own plan: it copies the oldest plan the account owns.
 * - No other plan at all (the account's first plan): off.
 *
 * @param otherOwnedPlans the plans the account owned before the new one
 * @param escrowPlanIds ids of the plans that have recovery on
 */
export function newPlanStartsWithEscrow(
  otherOwnedPlans: readonly PlanAge[],
  escrowPlanIds: readonly string[],
): boolean {
  const ownPlan = otherOwnedPlans.find((plan) => plan.planType === "self");
  const planToCopy = ownPlan ?? findOldestPlan(otherOwnedPlans);
  return planToCopy ? escrowPlanIds.includes(planToCopy.id) : false;
}

/** The plan created first, or null when the list is empty. */
function findOldestPlan(plans: readonly PlanAge[]): PlanAge | null {
  let oldest: PlanAge | null = null;
  for (const plan of plans) {
    if (!oldest || plan.createdAt < oldest.createdAt) oldest = plan;
  }
  return oldest;
}

/**
 * The key backup overview's line for an account with several plans.
 *
 * @param plans one status per owned plan
 * @returns "On" when every plan has it on, "Off" when none has, else
 *   "On for 2 of 3 plans"
 */
export function describeEscrowCoverage(
  plans: readonly EscrowPlanStatus[],
): string {
  const plansOnCount = plans.filter((plan) => plan.isOn).length;
  if (plansOnCount === 0) return "Off";
  if (plansOnCount === plans.length) return "On";
  return `On for ${plansOnCount} of ${plans.length} plans`;
}

/**
 * Whether a plan's switch has to stay off on this device for now.
 *
 * Turning recovery on needs the plan's key, so it can't be done from a
 * device the key hasn't reached. Turning it off needs no key.
 *
 * @param isOn the plan's current setting
 * @param isKeyOnDevice whether this device holds the plan's key; undefined
 *   while that isn't known yet (the switch is then left usable, and a try
 *   that finds no key reports it)
 */
export function cannotTurnOnHere(
  isOn: boolean,
  isKeyOnDevice: boolean | undefined,
): boolean {
  return !isOn && isKeyOnDevice === false;
}
