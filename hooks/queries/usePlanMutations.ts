/**
 * Plan Mutations
 *
 * Create and edit the plans the user owns.
 */

import { useAuth } from "@clerk/expo";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useApi } from "@/api";
import type { KeysService } from "@/api/keys";
import type { NewPlanDetails, Plan, UpdatePlanRequest } from "@/api/types";
import { storePlanDEK } from "@/lib/crypto/keys";
import { prepareNewPlanDEK } from "@/lib/crypto/planKeys";
import { escrowPlanKeys } from "./useKeyBackupMutations";
import { logger } from "@/lib/logger";
import { queryKeys } from "@/lib/queryKeys";

/** What the caller supplies for a new plan; the key copies are added here. */
export type CreatePlanInput = NewPlanDetails;

/**
 * If the user has Legacy Made recovery (escrow) turned on, put the new
 * plan's key in escrow too, so the backup keeps covering every plan.
 *
 * Best effort: a failure is logged and the key backup screen shows the plan
 * as not covered, with a way to add it.
 */
async function extendEscrowToNewPlan(
  newPlanId: string,
  userId: string,
  keys: KeysService,
): Promise<void> {
  try {
    const copies = await keys.listDeks();
    const escrowIsOn = copies.some(
      (copy) => copy.dekType === "escrow" && copy.planId !== newPlanId,
    );
    if (!escrowIsOn) return;

    await escrowPlanKeys(
      // A new plan is never the oldest one, so no pre-multi-plan key applies.
      { planIds: [newPlanId], oldestPlanId: null, userId },
      keys,
    );
  } catch (error) {
    logger.error("E2EE: Couldn't add the new plan to escrow recovery", error, {
      planId: newPlanId,
    });
  }
}

/**
 * Create a plan for the user or for someone they help.
 *
 * - Account with device keys: makes the plan's DEK, sends a copy wrapped for
 *   each device with the request, and stores the DEK on this device.
 * - Account with no keys yet (its first plan): creates the plan alone;
 *   CryptoProvider sets up encryption once the plan is in use.
 *
 * Rejects with an entitlement error (QUOTA_EXCEEDED) at the plan limit.
 */
export function useCreatePlanMutation() {
  const queryClient = useQueryClient();
  const { plans, keys } = useApi();
  const { userId } = useAuth();

  return useMutation({
    mutationFn: async (input: CreatePlanInput): Promise<Plan> => {
      if (!userId) throw new Error("Not signed in");

      const prepared = await prepareNewPlanDEK(userId, keys);
      const plan = await plans.create(
        prepared ? { ...input, deks: prepared.copies } : input,
      );

      if (prepared) {
        // If this write fails the plan is still unlockable: the server holds
        // a copy for this device, which resolveOwnedPlanDEK fetches.
        await storePlanDEK(prepared.dek, userId, plan.id).catch((error) => {
          logger.error(
            "E2EE: Couldn't store the new plan's key locally",
            error,
          );
        });
        await extendEscrowToNewPlan(plan.id, userId, keys);
      }
      return plan;
    },
    onSuccess: (plan) => {
      queryClient.setQueryData<Plan[]>(queryKeys.plan.owned(), (owned) =>
        owned ? [...owned, plan] : [plan],
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.plan.owned() });
      // Plan count is part of the user's entitlements (plan limit).
      queryClient.invalidateQueries({ queryKey: queryKeys.entitlements.all() });
      // The new plan changes which plans each backup covers.
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.backupStatusAll(),
      });
    },
  });
}

/** Change a plan's nickname or the details of who it is for. */
export function useUpdatePlanMutation() {
  const queryClient = useQueryClient();
  const { plans } = useApi();

  return useMutation({
    mutationFn: ({
      planId,
      data,
    }: {
      planId: string;
      data: UpdatePlanRequest;
    }): Promise<Plan> => plans.update(planId, data),
    onSuccess: (updated) => {
      queryClient.setQueryData<Plan[]>(queryKeys.plan.owned(), (owned) =>
        owned?.map((plan) => (plan.id === updated.id ? updated : plan)),
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.plan.owned() });
    },
  });
}
