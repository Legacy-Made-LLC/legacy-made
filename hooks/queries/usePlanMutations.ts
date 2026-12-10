/**
 * Plan Mutations
 *
 * Create and edit the plans the user owns.
 */

import { useAuth } from "@clerk/expo";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useApi } from "@/api";
import { ApiClientError } from "@/api/errors";
import type { KeysService } from "@/api/keys";
import type { PlansService } from "@/api/plans";
import type { NewPlanDetails, Plan, UpdatePlanRequest } from "@/api/types";
import { useOnboardingContext } from "@/data/OnboardingContext";
import { storePlanDEK } from "@/lib/crypto/keys";
import { type PlanContentApi, prepareNewPlanDEK } from "@/lib/crypto/planKeys";
import { escrowPlanKeys } from "./useKeyBackupMutations";
import { logger } from "@/lib/logger";
import { findCreatedPlan, mayHaveCreatedPlan } from "@/lib/planCreation";
import { queryKeys } from "@/lib/queryKeys";

/** What the caller supplies for a new plan; the key copies are added here. */
export type CreatePlanInput = NewPlanDetails;

interface CreatePlanMutationOptions {
  /**
   * True only for first-plan setup, which creates the plan onboarding asked
   * for. A plan created any other way ends what onboarding left waiting
   * (see "Onboarding answers" on useCreatePlanMutation).
   */
  isOnboardingPlan?: boolean;
}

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
  content: PlanContentApi,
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
      content,
    );
  } catch (error) {
    logger.error("E2EE: Couldn't add the new plan to escrow recovery", error, {
      planId: newPlanId,
    });
  }
}

/**
 * After a failed create request, read the owned plans once and look for the
 * plan the request asked for.
 * @param error what the create request rejected with
 * @param input the plan that was asked for
 * @param planIdsBefore ids of the plans owned before the request, if known
 * @param plans the plans API
 * @returns the plan, or null when the request made none or the plans
 *   couldn't be read
 */
async function lookForCreatedPlan(
  error: unknown,
  input: CreatePlanInput,
  planIdsBefore: readonly string[] | undefined,
  plans: PlansService,
): Promise<Plan | null> {
  if (!mayHaveCreatedPlan(error, input)) return null;
  try {
    const ownedNow = await plans.list();
    return findCreatedPlan({ error, input, planIdsBefore, ownedNow });
  } catch (listError) {
    // Usually the same outage that failed the request. The caller reports
    // the original error.
    logger.info("Couldn't check whether the plan was created", {
      error: listError instanceof Error ? listError.message : "unknown",
    });
    return null;
  }
}

/**
 * Create a plan for the user or for someone they help.
 *
 * - Account with device keys: makes the plan's DEK, sends a copy wrapped for
 *   this device with the request, and stores the DEK on this device.
 * - Account with no keys yet (its first plan): creates the plan alone;
 *   CryptoProvider sets up encryption once the plan is in use.
 * - Never sent twice: a second request for the same person would make a
 *   second plan. When a request fails with no answer from the API (nothing
 *   came back, or a gateway answered for it), or the server says the user's
 *   own plan exists, the owned plans are read once and a plan that matches
 *   is returned as the result.
 * - Onboarding answers: the contact typed in onboarding belongs on the plan
 *   onboarding asked for and no other. When a plan is created some other
 *   way while that answer is still waiting (its request failed, and the
 *   user used a form instead), the answer and the contact are dropped.
 *
 * Rejects with an entitlement error (QUOTA_EXCEEDED) at the plan limit.
 */
export function useCreatePlanMutation({
  isOnboardingPlan = false,
}: CreatePlanMutationOptions = {}) {
  const queryClient = useQueryClient();
  const { plans, keys, entries, wishes, messages } = useApi();
  const { userId } = useAuth();
  const { dropUnusedPlanAnswers } = useOnboardingContext();

  return useMutation({
    // See "Never sent twice" above. The default retries once.
    retry: false,
    mutationFn: async (input: CreatePlanInput): Promise<Plan> => {
      if (!userId) throw new Error("Not signed in");

      const planIdsBefore = queryClient
        .getQueryData<Plan[]>(queryKeys.plan.ownedBy(userId))
        ?.map((plan) => plan.id);

      const prepared = await prepareNewPlanDEK(userId, keys);
      let plan: Plan;
      try {
        plan = await plans.create(
          prepared ? { ...input, deks: prepared.copies } : input,
        );
      } catch (error) {
        const existing = await lookForCreatedPlan(
          error,
          input,
          planIdsBefore,
          plans,
        );
        if (!existing) throw error;
        // The key made for this request is not stored: the plan found may
        // not be the one this request made. Its key comes from the copy the
        // server holds for this device, and the key backup screen offers to
        // add the plan to escrow recovery.
        logger.info("Plan found after a failed create request", {
          planId: existing.id,
          createError: error instanceof Error ? error.message : String(error),
          ...(error instanceof ApiClientError
            ? { createStatusCode: error.statusCode }
            : {}),
        });
        return existing;
      }

      if (prepared) {
        // If this write fails the plan is still unlockable: the server holds
        // a copy for this device, which resolveOwnedPlanDEK fetches.
        await storePlanDEK(prepared.dek, userId, plan.id).catch((error) => {
          logger.error(
            "E2EE: Couldn't store the new plan's key locally",
            error,
          );
        });
        await extendEscrowToNewPlan(plan.id, userId, keys, {
          entries,
          wishes,
          messages,
        });
      }
      return plan;
    },
    onSuccess: (plan) => {
      // Before the list below changes, and in the same step: nothing then
      // renders with the new plan and an onboarding answer that could claim
      // it.
      if (!isOnboardingPlan) dropUnusedPlanAnswers();
      queryClient.setQueryData<Plan[]>(
        queryKeys.plan.ownedBy(userId),
        (owned) => {
          if (!owned) return [plan];
          return owned.some((ownedPlan) => ownedPlan.id === plan.id)
            ? owned
            : [...owned, plan];
        },
      );
      // Plan count is part of the user's entitlements (plan limit).
      queryClient.invalidateQueries({ queryKey: queryKeys.entitlements.all() });
      // The new plan changes which plans each backup covers.
      queryClient.invalidateQueries({
        queryKey: queryKeys.crypto.backupStatusAll(),
      });
    },
    // Also after a failure: the server may have made the plan, or refused
    // because of a plan this device hasn't loaded yet.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.plan.owned() });
    },
  });
}

/** Change a plan's nickname or the details of who it is for. */
export function useUpdatePlanMutation() {
  const queryClient = useQueryClient();
  const { plans } = useApi();
  const { userId } = useAuth();

  return useMutation({
    mutationFn: ({
      planId,
      data,
    }: {
      planId: string;
      data: UpdatePlanRequest;
    }): Promise<Plan> => plans.update(planId, data),
    onSuccess: (updated) => {
      queryClient.setQueryData<Plan[]>(
        queryKeys.plan.ownedBy(userId),
        (owned) =>
          owned?.map((plan) => (plan.id === updated.id ? updated : plan)),
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.plan.owned() });
    },
    // A 404 means the plan is gone (removed on another device). Refresh the
    // list of owned plans, so no screen goes on offering it.
    onError: (error) => {
      if (error instanceof ApiClientError && error.statusCode === 404) {
        queryClient.invalidateQueries({ queryKey: queryKeys.plan.owned() });
      }
    },
  });
}
