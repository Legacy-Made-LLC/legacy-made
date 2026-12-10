/**
 * usePlanEscrowSwitch - One plan's Legacy Made recovery switch
 *
 * Everything a switch needs for one plan the user owns, so the recovery
 * screen and the plan's page behave the same way:
 * - whether recovery is on for the plan, and since when
 * - turning it on or off, with progress and failure for this plan alone
 * - whether it can be turned on from this device (that needs the plan's key)
 *
 * Progress and failure are read from the mutation cache by plan, not from
 * the component that started the change. Every mounted row for the plan
 * then agrees, and a change that is still on its way (paused while offline,
 * say) keeps its row waiting after the screen that started it has closed.
 * A failure that no longer applies is cleared from the cache, so its note
 * can't come back later (see clearPlanEscrowFailures).
 *
 * Only the plan's owner gets a switch. Call this for owned plans only.
 */

import { useAuth } from "@clerk/expo";
import { useMutationState, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";

import type { Plan } from "@/api/types";
import { usePlan } from "@/data/PlanProvider";
import { usePlanKeyOnDeviceQuery } from "@/hooks/queries/useCryptoQueries";
import { useSetPlanEscrowMutation } from "@/hooks/queries/useKeyBackupMutations";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import {
  clearPlanEscrowFailures,
  getTurnOnAvailability,
  type PlanEscrowChange,
  selectPlanEscrowChange,
  summarizePlanEscrowChanges,
} from "@/lib/escrowPlans";
import { mutationKeys, queryKeys } from "@/lib/queryKeys";

export interface PlanEscrowSwitch {
  /**
   * Whether there is a switch to show:
   * - "ready": `isOn` and `since` are the server's
   * - "loading": the setting is still being read, or the plan is off and
   *   this device is still being checked for its key
   * - "failed": the setting couldn't be read (see `retryLoad`)
   */
  state: "loading" | "ready" | "failed";
  /** True when Legacy Made recovery is on for the plan */
  isOn: boolean;
  /** When it was turned on (ISO timestamp), or null */
  since: string | null;
  /**
   * True while a change for this plan is on its way to the server,
   * whichever screen started it
   */
  isPending: boolean;
  /**
   * True when the plan is off and can't be turned on from this device,
   * because the plan's key isn't here yet
   */
  needsKeyOnThisDevice: boolean;
  /**
   * True when the setting is known to be off and this device is still
   * being checked for the plan's key (`state` is "loading" meanwhile)
   */
  isCheckingKey: boolean;
  /**
   * The change to report as failed ("on" or "off"), or null. Null once the
   * plan has the setting that was asked for.
   */
  failedChange: "on" | "off" | null;
  /** Turn recovery on for the plan */
  turnOn: () => void;
  /** Turn recovery off for the plan (ask the user first) */
  turnOff: () => void;
  /** Read the setting again after it couldn't be read */
  retryLoad: () => void;
}

/**
 * @param plan a plan the signed-in user owns
 */
export function usePlanEscrowSwitch(plan: Plan): PlanEscrowSwitch {
  const { userId } = useAuth();
  const { oldestOwnedPlanId } = usePlan();
  const { backupStatus, backupStatusState } = useCrypto();
  const queryClient = useQueryClient();
  const planId = plan.id;

  // Only the stable function is taken from the mutation, never the whole
  // object. Its own isPending / error aren't used (see the file comment).
  const { mutate: setPlanEscrow } = useSetPlanEscrowMutation(planId);

  // 1. The plan's setting, from the backup status.
  const planStatus =
    backupStatus.escrow.plans.find((status) => status.planId === planId) ??
    null;
  // A status that doesn't list the plan was read before the plan existed;
  // the one that does is on its way.
  const settingState =
    backupStatusState === "ready" && !planStatus
      ? "loading"
      : backupStatusState;
  const isOn = planStatus?.isOn ?? false;

  // 2. Every change to this plan's switch the cache holds, from any screen.
  const changes = useMutationState<PlanEscrowChange>({
    filters: {
      mutationKey: mutationKeys.crypto.planEscrow(planId),
      exact: true,
    },
    select: selectPlanEscrowChange,
  });
  const { isPending, failedChange, hasOutdatedFailure } =
    summarizePlanEscrowChanges(changes, isOn);

  // A failure the plan's setting has caught up with is cleared, not only
  // hidden: the setting was changed after all, here or somewhere else. Only
  // once the setting has been read; before that `isOn` is a placeholder.
  const shouldClearFailures = settingState === "ready" && hasOutdatedFailure;
  useEffect(() => {
    if (!shouldClearFailures) return;
    clearPlanEscrowFailures(queryClient.getMutationCache(), planId);
  }, [shouldClearFailures, queryClient, planId]);

  // 3. Whether the plan's key is on this device. Only turning on needs it,
  //    so it isn't checked for a plan that is on.
  const keyOnDeviceQuery = usePlanKeyOnDeviceQuery(
    userId,
    planId,
    planId === oldestOwnedPlanId,
    settingState === "ready" && !isOn,
  );
  const turnOnAvailability =
    settingState === "ready"
      ? getTurnOnAvailability(isOn, {
          isKeyOnDevice: keyOnDeviceQuery.data,
          isChecking: keyOnDeviceQuery.isFetching,
        })
      : "available";

  // 4. The two changes.
  const turnOn = useCallback(() => {
    if (!userId) return;
    setPlanEscrow({ turnOn: true, oldestPlanId: oldestOwnedPlanId, userId });
  }, [setPlanEscrow, oldestOwnedPlanId, userId]);

  const turnOff = useCallback(() => {
    if (!userId) return;
    setPlanEscrow({ turnOn: false, oldestPlanId: oldestOwnedPlanId, userId });
  }, [setPlanEscrow, oldestOwnedPlanId, userId]);

  const retryLoad = useCallback(() => {
    // Not awaited: the row shows "loading" while it runs, then the setting
    // or the same failure again.
    queryClient.refetchQueries({
      queryKey: queryKeys.crypto.backupStatusAll(),
    });
  }, [queryClient]);

  return {
    state: turnOnAvailability === "checking" ? "loading" : settingState,
    isOn,
    since: planStatus?.since ?? null,
    isPending,
    needsKeyOnThisDevice: turnOnAvailability === "needs_key",
    isCheckingKey: turnOnAvailability === "checking",
    failedChange,
    turnOn,
    turnOff,
    retryLoad,
  };
}
