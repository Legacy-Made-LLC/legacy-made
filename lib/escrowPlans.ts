/**
 * Legacy Made recovery ("escrow" in code), plan by plan
 *
 * Each plan the user owns has its own switch:
 * - On: Legacy Made holds an escrow copy of that plan's key.
 * - Off: it holds none. That is the owner's choice, so nothing here treats
 *   a plan with the switch off as a gap.
 *
 * Only plain functions live here (no React, no server calls), so the rules
 * can be tested without the app.
 */

import type { MutationCache } from "@tanstack/react-query";

import type { DekRecord } from "@/api/keys";
import type { Plan } from "@/api/types";
import type {
  EscrowBackupStatus,
  EscrowPlanStatus,
  KeyBackupStatus,
} from "@/lib/crypto/types";
import { formatNameList, getOwnedPlanNameInSentence } from "@/lib/planDisplay";
import { mutationKeys } from "@/lib/queryKeys";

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

/**
 * The parts of a cached change the row reads (see PlanEscrowChange).
 *
 * @param mutation a mutation the cache holds for a plan's switch. The cache
 *   doesn't type what a mutation was called with, so it is checked here.
 */
export function selectPlanEscrowChange(mutation: {
  state: {
    status: PlanEscrowChange["status"];
    variables?: unknown;
    submittedAt: number;
  };
}): PlanEscrowChange {
  const { status, variables, submittedAt } = mutation.state;
  const turnOn =
    typeof variables === "object" &&
    variables !== null &&
    "turnOn" in variables &&
    typeof variables.turnOn === "boolean"
      ? variables.turnOn
      : undefined;
  return { status, turnOn, submittedAt };
}

/** What a plan's row shows about the changes made to its switch. */
export interface PlanEscrowChangeSummary {
  /** True while a change for the plan is on its way to the server */
  isPending: boolean;
  /** The change to report as failed ("on" or "off"), or null */
  failedChange: "on" | "off" | null;
  /**
   * True when the newest failure no longer applies, because the plan has
   * the setting it asked for. The row then clears the plan's failures (see
   * clearPlanEscrowFailures) so the note can't come back later.
   */
  hasOutdatedFailure: boolean;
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
 *   made again somewhere else. It is flagged as outdated instead, to be
 *   cleared.
 *
 * @param changes every change the cache holds for the plan, in any order
 * @param isOn the plan's current setting, as the server last reported it
 */
export function summarizePlanEscrowChanges(
  changes: readonly PlanEscrowChange[],
  isOn: boolean,
): PlanEscrowChangeSummary {
  // 1. A change is on its way: wait for it.
  if (changes.some((change) => change.status === "pending")) {
    return { isPending: true, failedChange: null, hasOutdatedFailure: false };
  }

  // 2. The newest change that has ended.
  let newest: PlanEscrowChange | null = null;
  for (const change of changes) {
    const hasEnded = change.status === "success" || change.status === "error";
    if (hasEnded && (!newest || change.submittedAt >= newest.submittedAt)) {
      newest = change;
    }
  }

  // 3. Report it when it failed and the plan still isn't as asked. When the
  //    plan is as asked, the failure is outdated.
  if (newest?.status !== "error" || newest.turnOn === undefined) {
    return { isPending: false, failedChange: null, hasOutdatedFailure: false };
  }
  const isAsAsked = newest.turnOn === isOn;
  return {
    isPending: false,
    failedChange: isAsAsked ? null : newest.turnOn ? "on" : "off",
    hasOutdatedFailure: isAsAsked,
  };
}

/**
 * Forget the failed changes the cache holds for a plan's switch.
 *
 * A failure is cleared, not only hidden, once it no longer applies:
 * - a newer change for the plan has ended without failing, or
 * - the plan has the setting the failed change asked for.
 *
 * Hiding isn't enough. The cache keeps a failed change for as long as the
 * row that started it stays mounted, and drops newer ones sooner (five
 * minutes after their row has gone). The old failure would then be the
 * newest change again, and its note would come back by itself.
 *
 * Changes still on their way and changes that succeeded are left alone.
 *
 * @param mutationCache the app's mutation cache
 * @param planId the plan whose failures to forget
 */
export function clearPlanEscrowFailures(
  mutationCache: Pick<MutationCache, "findAll" | "remove">,
  planId: string,
): void {
  const failedChanges = mutationCache.findAll({
    mutationKey: mutationKeys.crypto.planEscrow(planId),
    exact: true,
    status: "error",
  });
  for (const failedChange of failedChanges) {
    // A row that started the change may still hold it. That is safe: the
    // row reads the cache, not the change it holds, and its next change
    // replaces this one.
    mutationCache.remove(failedChange);
  }
}

/**
 * Whether one owned plan has a way back: Legacy Made recovery is on for it,
 * or the recovery document opens it.
 *
 * Used to decide whether to suggest setting up a backup while that plan is
 * open. The suggestion is about the open plan alone, so a plan left off on
 * purpose is brought up on that plan and not on the person's other plans.
 *
 * @param status the backup status; `escrow.plans` lists every owned plan
 * @param planId an owned plan
 * @returns undefined when the status doesn't list the plan yet (it was read
 *   before the plan existed), so nothing is suggested until it does
 */
export function isPlanBackedUp(
  status: KeyBackupStatus,
  planId: string,
): boolean | undefined {
  const { escrow, recoveryPhrase } = status;
  const planStatus = escrow.plans.find((plan) => plan.planId === planId);
  if (!planStatus) return undefined;
  return (
    planStatus.isOn ||
    (recoveryPhrase.configured &&
      !recoveryPhrase.uncoveredPlanIds.includes(planId))
  );
}

/**
 * What the backup suggestion says about the plan that is open.
 *
 * @param openPlan the owned plan the suggestion is about
 * @param ownedPlanCount how many plans the account owns
 * @returns the sentence naming the plan, or null for an account with one
 *   plan, which keeps the wording it has always had
 */
export function describeBackupNudge(
  openPlan: Plan,
  ownedPlanCount: number,
): string | null {
  if (ownedPlanCount <= 1) return null;
  return `Set up a recovery method for ${getOwnedPlanNameInSentence(openPlan)} so you can restore access to it if you lose your phone or switch devices.`;
}

/** The recovery method a restore used. */
export type RestoreMethod = "escrow" | "document";

/** What a restore screen says after a recovery method has run. */
export interface PlanRestoreSummary {
  /** The heading */
  title: string;
  /** Which plans were restored */
  restored: string;
  /** Which plans weren't, and what happens with them; null when none */
  notRestored: string | null;
  /**
   * Which plans' backup turned out to hold a different key than the one
   * this device already had, and how to replace it; null when none
   */
  backupMismatch: string | null;
}

/**
 * Say what a restore with Legacy Made recovery or the recovery document
 * did, plan by plan.
 *
 * A restore brings back the plans it can. A plan is left out when the
 * method has no copy for it or when its restore failed, so the screen names
 * the plans that came back and the ones that didn't instead of saying
 * everything did.
 *
 * A plan can also end up with the key the device already held: the backup
 * was a different key, and the plan's data opens with the device's (see
 * adoptRecoveredPlanDEK). That plan is ready on the device, and the person
 * is told its backup needs replacing.
 *
 * @param ownedPlans every plan the user owns; sets the order of the names
 * @param restoredPlanIds ids of the plans the restore brought back
 * @param keptOwnKeyPlanIds ids of the plans where the device kept its own
 *   key over the backup's
 * @param method words how to replace a backup that didn't match
 * @returns null when no owned plan is in either list, so the screen says
 *   the restore didn't work instead of "all set"
 */
export function describePlanRestore(
  ownedPlans: readonly Plan[],
  restoredPlanIds: readonly string[],
  keptOwnKeyPlanIds: readonly string[] = [],
  method: RestoreMethod = "escrow",
): PlanRestoreSummary | null {
  // 1. Sort the plans by what happened to them.
  const restoredPlans = ownedPlans.filter((plan) =>
    restoredPlanIds.includes(plan.id),
  );
  const keptOwnKeyPlans = ownedPlans.filter(
    (plan) =>
      keptOwnKeyPlanIds.includes(plan.id) && !restoredPlanIds.includes(plan.id),
  );
  const otherPlans = ownedPlans.filter(
    (plan) => !restoredPlans.includes(plan) && !keptOwnKeyPlans.includes(plan),
  );
  if (restoredPlans.length === 0 && keptOwnKeyPlans.length === 0) return null;

  // 2. An account with one plan reads as it always has, unless the device
  //    kept its own key.
  const hasOnePlan = ownedPlans.length === 1;
  const backupMismatch = describeBackupMismatch(
    keptOwnKeyPlans,
    hasOnePlan,
    method,
  );
  if (hasOnePlan) {
    return backupMismatch
      ? {
          title: "Here’s what we found",
          restored: "Your information is unlocked and ready on this device.",
          notRestored: null,
          backupMismatch,
        }
      : {
          title: "You’re all set",
          restored:
            "Your key has been restored. All of your information is unlocked and ready on this device.",
          notRestored: null,
          backupMismatch: null,
        };
  }

  // 3. Name the plans that came back. With none, name the ones that were
  //    ready here already.
  const restored =
    restoredPlans.length === 0
      ? keptOwnKeyPlans.length === 1
        ? `${nameInSentenceList(keptOwnKeyPlans)} is unlocked and ready on this device.`
        : `${nameInSentenceList(keptOwnKeyPlans)} are unlocked and ready on this device.`
      : restoredPlans.length === 1
        ? `${nameInSentenceList(restoredPlans)} has been restored. It’s unlocked and ready on this device.`
        : `${nameInSentenceList(restoredPlans)} have been restored. They’re unlocked and ready on this device.`;

  // 4. Name the ones that didn't, and what happens next. The same words
  //    hold whether the method had no copy for the plan or its restore
  //    failed: a plan that is still locked shows the ways to restore it
  //    when opened.
  const notRestored =
    otherPlans.length === 0
      ? null
      : otherPlans.length === 1
        ? `${nameInSentenceList(otherPlans)} wasn’t restored this time. If it’s locked when you open it, you’ll be shown the ways to restore it.`
        : `${nameInSentenceList(otherPlans)} weren’t restored this time. If one is locked when you open it, you’ll be shown the ways to restore it.`;

  return {
    title:
      !notRestored && !backupMismatch
        ? "You’re all set"
        : restoredPlans.length > 0
          ? "Here’s what was restored"
          : "Here’s what we found",
    restored,
    notRestored,
    backupMismatch,
  };
}

/**
 * Say that a backup held a different key than the one this device already
 * had for a plan, and how to replace the backup.
 *
 * - The device kept its key because it opened one item of the plan. That
 *   doesn't prove the backup is the wrong one, so replacing the backup is
 *   offered only for a plan the person can see in full on this device.
 *
 * @param keptOwnKeyPlans the plans where the device kept its own key
 * @param hasOnePlan true for an account with one plan, which isn't named
 * @param method what the backup was: Legacy Made recovery or the document
 * @returns null when there is no such plan
 */
function describeBackupMismatch(
  keptOwnKeyPlans: readonly Plan[],
  hasOnePlan: boolean,
  method: RestoreMethod,
): string | null {
  if (keptOwnKeyPlans.length === 0) return null;
  const several = keptOwnKeyPlans.length > 1;
  const names = formatNameList(
    keptOwnKeyPlans.map((plan) => getOwnedPlanNameInSentence(plan, "middle")),
  );
  const keptOwn = several
    ? "so this device kept its own keys"
    : "so this device kept its own key";
  const ifComplete = hasOnePlan
    ? "If everything in the plan shows on this device"
    : several
      ? "If everything in those plans shows on this device"
      : "If everything in that plan shows on this device";

  if (method === "document") {
    const mismatch = hasOnePlan
      ? "Your recovery document didn’t match the key already on this device"
      : several
        ? `Your recovery document didn’t match the keys already on this device for ${names}`
        : `Your recovery document didn’t match the key already on this device for ${names}`;
    return `${mismatch}, ${keptOwn}. ${ifComplete}, you can replace the document by creating a new one.`;
  }

  if (hasOnePlan) {
    return `The backup Legacy Made keeps didn’t match the key already on this device, ${keptOwn}. ${ifComplete}, you can replace the backup: turn Legacy Made recovery off and back on.`;
  }
  return several
    ? `The backups Legacy Made keeps for ${names} didn’t match the keys already on this device, ${keptOwn}. ${ifComplete}, you can replace the backups: turn Legacy Made recovery off and back on for each of them.`
    : `The backup Legacy Made keeps for ${names} didn’t match the key already on this device, ${keptOwn}. ${ifComplete}, you can replace the backup: turn Legacy Made recovery off and back on for that plan.`;
}

/** "Your plan, Mom’s plan, and Dad" for the start of a sentence. */
function nameInSentenceList(plans: readonly Plan[]): string {
  return formatNameList(
    plans.map((plan, index) =>
      getOwnedPlanNameInSentence(plan, index === 0 ? "start" : "middle"),
    ),
  );
}
