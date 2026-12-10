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
import type {
  EscrowBackupStatus,
  EscrowPlanStatus,
  KeyBackupStatus,
} from "@/lib/crypto/types";
import { formatNameList, getOwnedPlanNameInSentence } from "@/lib/planDisplay";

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

/** Whether a plan that is off can be turned on from this device. */
export type TurnOnAvailability =
  /** It can: the key is here, or nothing says it isn't */
  | "available"
  /** Not known yet: the key is being looked for */
  | "checking"
  /** It can't: this device doesn't hold the plan's key */
  | "needs_key";

/**
 * Whether a plan's switch can be turned on from this device.
 *
 * Turning recovery on needs the plan's key, so it can't be done from a
 * device the key hasn't reached. Turning it off needs no key.
 *
 * @param isOn the plan's current setting
 * @param keyCheck the check for the plan's key on this device:
 *   - `isKeyOnDevice`: its last answer; undefined when it has none
 *   - `isChecking`: true while it is running
 * @returns "checking" while an answer is on its way and the last one wasn't
 *   "the key is here", so the row waits instead of showing a stale "isn't on
 *   this device". With no answer and no check running (it failed, or the
 *   device is offline) the switch stays usable: a try that finds no key
 *   says so.
 */
export function getTurnOnAvailability(
  isOn: boolean,
  keyCheck: { isKeyOnDevice: boolean | undefined; isChecking: boolean },
): TurnOnAvailability {
  if (isOn || keyCheck.isKeyOnDevice === true) return "available";
  if (keyCheck.isChecking) return "checking";
  return keyCheck.isKeyOnDevice === false ? "needs_key" : "available";
}

/**
 * One change to a plan's switch, as the mutation cache records it. Every
 * mounted row for the plan reads the same list, so they all agree.
 */
export interface PlanEscrowChange {
  /** "pending" from the tap until the server has answered or the try failed */
  status: "idle" | "pending" | "success" | "error";
  /** The setting that was asked for; undefined before the change started */
  turnOn: boolean | undefined;
  /** When the change started (ms since epoch); 0 before it started */
  submittedAt: number;
}

/** What a plan's row shows about the changes made to its switch. */
export interface PlanEscrowChangeSummary {
  /** True while a change for the plan is on its way to the server */
  isPending: boolean;
  /** The change to report as failed ("on" or "off"), or null */
  failedChange: "on" | "off" | null;
}

/**
 * Sum up the changes made to one plan's switch for its row.
 *
 * - A change on its way (also one paused while offline) makes the row wait,
 *   whichever screen started it.
 * - Only the newest change that has ended can be reported as failed, and
 *   not while another is on its way.
 * - A failure isn't reported when the plan already has the setting that was
 *   asked for: the request reached the server after all, or the change was
 *   made again somewhere else.
 *
 * @param changes every change the cache holds for the plan, in any order
 * @param isOn the plan's current setting
 */
export function summarizePlanEscrowChanges(
  changes: readonly PlanEscrowChange[],
  isOn: boolean,
): PlanEscrowChangeSummary {
  // 1. A change is on its way: wait for it.
  if (changes.some((change) => change.status === "pending")) {
    return { isPending: true, failedChange: null };
  }

  // 2. The newest change that has ended.
  let newest: PlanEscrowChange | null = null;
  for (const change of changes) {
    const hasEnded = change.status === "success" || change.status === "error";
    if (hasEnded && (!newest || change.submittedAt >= newest.submittedAt)) {
      newest = change;
    }
  }

  // 3. Report it when it failed and the plan still isn't as asked.
  const failed =
    newest?.status === "error" &&
    newest.turnOn !== undefined &&
    newest.turnOn !== isOn;
  return {
    isPending: false,
    failedChange: failed ? (newest?.turnOn ? "on" : "off") : null,
  };
}

/**
 * Whether every plan the account owns has a way back: Legacy Made recovery
 * is on for it, or the recovery document opens it.
 *
 * Used to decide whether to suggest setting up a backup. One plan with
 * recovery on doesn't cover the others.
 *
 * @param status the backup status; `escrow.plans` lists every owned plan
 * @returns true when no owned plan is left without a backup (also when the
 *   account owns no plan)
 */
export function isEveryPlanBackedUp(status: KeyBackupStatus): boolean {
  const { escrow, recoveryPhrase } = status;
  return escrow.plans.every(
    (plan) =>
      plan.isOn ||
      (recoveryPhrase.configured &&
        !recoveryPhrase.uncoveredPlanIds.includes(plan.planId)),
  );
}

/** What the restore screen says after Legacy Made recovery has run. */
export interface EscrowRestoreSummary {
  /** The heading */
  title: string;
  /** Which plans were restored */
  restored: string;
  /** Which plans weren't, and what to do about them; null when none */
  notRestored: string | null;
}

/**
 * Say what a restore with Legacy Made recovery did, plan by plan.
 *
 * A restore brings back the plans it can. A plan is left out when recovery
 * is off for it or when its restore failed, so the screen names the plans
 * that came back and the ones that didn't instead of saying everything did.
 *
 * @param ownedPlans every plan the user owns; sets the order of the names
 * @param restoredPlanIds ids of the plans the restore brought back
 */
export function describeEscrowRestore(
  ownedPlans: readonly Plan[],
  restoredPlanIds: readonly string[],
): EscrowRestoreSummary {
  // An account with one plan reads as it always has.
  if (ownedPlans.length <= 1) {
    return {
      title: "You’re all set",
      restored:
        "Your key has been restored. All of your information is unlocked and ready on this device.",
      notRestored: null,
    };
  }

  // 1. Sort the plans by whether they came back.
  const restoredPlans = ownedPlans.filter((plan) =>
    restoredPlanIds.includes(plan.id),
  );
  const otherPlans = ownedPlans.filter(
    (plan) => !restoredPlanIds.includes(plan.id),
  );

  // 2. Name the plans that came back.
  const restored =
    restoredPlans.length === 0
      ? "The plans with Legacy Made recovery turned on have been restored. They’re unlocked and ready on this device."
      : restoredPlans.length === 1
        ? `${nameInSentenceList(restoredPlans)} has been restored. It’s unlocked and ready on this device.`
        : `${nameInSentenceList(restoredPlans)} have been restored. They’re unlocked and ready on this device.`;

  // 3. Name the ones that didn't, and the way forward. The same words hold
  //    whether recovery was off for the plan or its restore failed.
  const notRestored =
    otherPlans.length === 0
      ? null
      : otherPlans.length === 1
        ? `${nameInSentenceList(otherPlans)} wasn’t restored this time. If it’s locked when you open it, you can try again or restore it another way.`
        : `${nameInSentenceList(otherPlans)} weren’t restored this time. If one is locked when you open it, you can try again or restore it another way.`;

  return {
    title: notRestored ? "Here’s what was restored" : "You’re all set",
    restored,
    notRestored,
  };
}

/** "Your plan, Mom’s plan, and Dad" for the start of a sentence. */
function nameInSentenceList(plans: readonly Plan[]): string {
  return formatNameList(
    plans.map((plan, index) =>
      getOwnedPlanNameInSentence(plan, index === 0 ? "start" : "middle"),
    ),
  );
}
