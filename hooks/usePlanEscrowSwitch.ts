/**
 * usePlanEscrowSwitch - One plan's Legacy Made recovery switch
 *
 * Everything a switch needs for one plan the user owns, so the recovery
 * screen and the plan's page behave the same way:
 * - whether recovery is on for the plan, and since when
 * - turning it on or off, with progress and failure for this plan alone
 * - whether it can be turned on from this device (that needs the plan's key)
 *
 * Only the plan's owner gets a switch. Call this for owned plans only.
 */

import { useAuth } from "@clerk/expo";
import { useCallback } from "react";

import type { Plan } from "@/api/types";
import { usePlan } from "@/data/PlanProvider";
import { usePlanKeyOnDeviceQuery } from "@/hooks/queries/useCryptoQueries";
import { useSetPlanEscrowMutation } from "@/hooks/queries/useKeyBackupMutations";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import { cannotTurnOnHere } from "@/lib/escrowPlans";

export interface PlanEscrowSwitch {
  /**
   * Whether the plan's setting is known:
   * - "ready": `isOn` and `since` are the server's
   * - "loading": still being read
   * - "failed": it couldn't be read, so there is no switch to show
   */
  state: "loading" | "ready" | "failed";
  /** True when Legacy Made recovery is on for the plan */
  isOn: boolean;
  /** When it was turned on (ISO timestamp), or null */
  since: string | null;
  /** True while a change for this plan is on its way to the server */
  isPending: boolean;
  /**
   * True when the plan is off and can't be turned on from this device,
   * because the plan's key isn't here yet
   */
  needsKeyOnThisDevice: boolean;
  /** The change that failed last ("on" or "off"), or null */
  failedChange: "on" | "off" | null;
  /** Turn recovery on for the plan */
  turnOn: () => void;
  /** Turn recovery off for the plan (ask the user first) */
  turnOff: () => void;
}

/**
 * @param plan a plan the signed-in user owns
 */
export function usePlanEscrowSwitch(plan: Plan): PlanEscrowSwitch {
  const { userId } = useAuth();
  const { oldestOwnedPlanId } = usePlan();
  const { backupStatus, backupStatusState } = useCrypto();

  // Only the stable function and the plain state are taken from the
  // mutation, never the whole object.
  const {
    mutate: setPlanEscrow,
    isPending,
    isError,
    data: lastResult,
    variables: lastChange,
    submittedAt: lastChangeStartedAt,
  } = useSetPlanEscrowMutation();

  // 1. The plan's setting, from the backup status.
  const planStatus =
    backupStatus.escrow.plans.find((status) => status.planId === plan.id) ??
    null;
  // A status that doesn't list the plan was read before the plan existed;
  // the one that does is on its way.
  const state =
    backupStatusState === "ready" && !planStatus
      ? "loading"
      : backupStatusState;
  const isOn = planStatus?.isOn ?? false;

  // 2. Whether the plan's key is on this device. Only turning on needs it,
  //    so it isn't checked for a plan that is on.
  const keyOnDeviceQuery = usePlanKeyOnDeviceQuery(
    userId,
    plan.id,
    plan.id === oldestOwnedPlanId,
    state === "ready" && !isOn,
  );
  // A try that found no key overrides a check that ran before it. A check
  // that ran after it (the plan was restored here since) is believed again.
  const tryFoundNoKey =
    lastResult === "key_not_on_device" &&
    lastChangeStartedAt >= keyOnDeviceQuery.dataUpdatedAt;
  const isKeyOnDevice = tryFoundNoKey ? false : keyOnDeviceQuery.data;

  // 3. The two changes.
  const planId = plan.id;
  const turnOn = useCallback(() => {
    if (!userId) return;
    setPlanEscrow({
      planId,
      turnOn: true,
      oldestPlanId: oldestOwnedPlanId,
      userId,
    });
  }, [setPlanEscrow, planId, oldestOwnedPlanId, userId]);

  const turnOff = useCallback(() => {
    if (!userId) return;
    setPlanEscrow({
      planId,
      turnOn: false,
      oldestPlanId: oldestOwnedPlanId,
      userId,
    });
  }, [setPlanEscrow, planId, oldestOwnedPlanId, userId]);

  return {
    state,
    isOn,
    since: planStatus?.since ?? null,
    isPending,
    needsKeyOnThisDevice: cannotTurnOnHere(isOn, isKeyOnDevice),
    failedChange: !isError ? null : lastChange?.turnOn ? "on" : "off",
    turnOn,
    turnOff,
  };
}
