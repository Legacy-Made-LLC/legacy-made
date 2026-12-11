/**
 * Plan Mutations
 *
 * Create, edit, delete and restore the plans the user owns.
 */

import { useAuth } from "@clerk/expo";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useApi } from "@/api";
import { ApiClientError } from "@/api/errors";
import type { PlansService } from "@/api/plans";
import type {
  DeletedPlan,
  NewPlanDetails,
  Plan,
  UpdatePlanRequest,
} from "@/api/types";
import { useOnboardingContext } from "@/data/OnboardingContext";
import { pickActiveOwnedPlan, usePlan } from "@/data/PlanProvider";
import { planEntitlementsQueryOptions } from "@/hooks/queries/useEntitlementsQuery";
import {
  clearJustDeletedPlan,
  noteJustDeletedPlan,
} from "@/hooks/useJustDeletedPlan";
import { storePlanDEK } from "@/lib/crypto/keys";
import { startNewPlanEscrow } from "@/lib/crypto/planEscrow";
import { prepareNewPlanDEK } from "@/lib/crypto/planKeys";
import { logger } from "@/lib/logger";
import { findCreatedPlan, mayHaveCreatedPlan } from "@/lib/planCreation";
import {
  withDeletedPlan,
  withoutPlan,
  withRestoredPlan,
} from "@/lib/planDeletion";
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

      const ownedPlansBefore = queryClient.getQueryData<Plan[]>(
        queryKeys.plan.ownedBy(userId),
      );
      const planIdsBefore = ownedPlansBefore?.map((plan) => plan.id);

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
        // server holds for this device, and its Legacy Made recovery switch
        // starts off (the user can turn it on).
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
        await startNewPlanEscrow(
          plan.id,
          ownedPlansBefore,
          userId,
          plans,
          keys,
          { entries, wishes, messages },
        );
      }
      return plan;
    },
    onSuccess: (plan) => {
      // Before the list below changes, and in the same step: nothing then
      // renders with the new plan and an onboarding answer that could claim
      // it.
      if (!isOnboardingPlan) dropUnusedPlanAnswers();
      // A new plan is what the Plans list has to say now. The welcome list
      // goes away without a "blur" when the account gets a plan again, so
      // the word about an earlier delete is dropped here.
      clearJustDeletedPlan();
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
      // The new plan has its own recovery setting, and isn't in a recovery
      // document made before it.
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

/**
 * What changes when a plan is deleted or restored, besides the two plan
 * lists: the account's plan count (part of its entitlements) and which
 * plans its backups cover.
 * @param deletedPlanId the plan just deleted; omitted after a restore
 */
function invalidateAfterPlanCountChange(
  queryClient: ReturnType<typeof useQueryClient>,
  deletedPlanId?: string,
) {
  // Not the deleted plan's own entitlements: a screen still showing it for
  // a moment would ask the API about a plan it no longer serves.
  const deletedPlanKey =
    deletedPlanId === undefined
      ? null
      : queryKeys.entitlements.forPlan(deletedPlanId);
  queryClient.invalidateQueries({
    queryKey: queryKeys.entitlements.all(),
    predicate: (query) =>
      deletedPlanKey === null ||
      !deletedPlanKey.every((part, index) => query.queryKey[index] === part),
  });
  queryClient.invalidateQueries({
    queryKey: queryKeys.crypto.backupStatusAll(),
  });
  // Both lists, as the API has them now.
  queryClient.invalidateQueries({ queryKey: queryKeys.plan.all() });
}

/**
 * How long a delete waits for the next plan's entitlements, in
 * milliseconds, before it goes on without them.
 */
const NEXT_PLAN_WAIT_MS = 3000;

/**
 * Wait for a promise, but only so long.
 * @param work the promise to wait for; whether it resolves or rejects
 *   makes no difference here
 * @param limitMs the longest to wait, in milliseconds
 * @returns a promise that resolves when the work ends or the time is up,
 *   whichever comes first; the work itself is not canceled
 */
function settledWithin(work: Promise<void>, limitMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, limitMs);
    const workEnded = () => {
      clearTimeout(timer);
      resolve();
    };
    void work.then(workEnded, workEnded);
  });
}

/**
 * Delete a plan the user owns. The API keeps it for 30 days, during which
 * useRestorePlanMutation brings it back.
 *
 * - The plan leaves the owned plans at once and joins the deleted ones.
 * - Its key stays on this device: a restored plan needs it.
 * - When it was the plan in use, the app goes on with another of the user's
 *   plans (their own first), and the deleted one is forgotten as the plan
 *   in use, so restoring it later doesn't open it by itself.
 * - That next plan's entitlements are loaded before the switch. While the
 *   plan in use has none, the app shows a full-screen loader and starts
 *   over at Home, away from the Plans list and its word about the delete.
 * - Not retried: each call can email the plan's trusted contacts.
 */
export function useDeletePlanMutation() {
  const queryClient = useQueryClient();
  const { plans, entitlements } = useApi();
  const { userId } = useAuth();
  const { forgetOwnedPlan, ownedPlans, activeOwnedPlanId } = usePlan();

  return useMutation({
    retry: false,
    mutationFn: async (planId: string): Promise<DeletedPlan> => {
      const deletedPlan = await plans.remove(planId);
      if (planId === activeOwnedPlanId) {
        const nextPlan = pickActiveOwnedPlan(
          ownedPlans.filter((plan) => plan.id !== planId),
          undefined,
        );
        // Never rejects, and never holds the delete up for long: the plan
        // is already deleted on the server.
        // - One try, without the query's usual retries.
        // - A load that is slow, or paused because the device went offline,
        //   is left to finish by itself after NEXT_PLAN_WAIT_MS.
        // - Without the entitlements the loader shows for a moment after
        //   the switch, as it does for any plan opened for the first time.
        if (nextPlan) {
          await settledWithin(
            queryClient.prefetchQuery({
              ...planEntitlementsQueryOptions(nextPlan.id, entitlements),
              retry: false,
            }),
            NEXT_PLAN_WAIT_MS,
          );
        }
      }
      return deletedPlan;
    },
    onSuccess: (deletedPlan) => {
      forgetOwnedPlan(deletedPlan.id);
      // The Plans list says what happened, and where the way back is.
      if (userId) noteJustDeletedPlan(userId, deletedPlan);
      queryClient.setQueryData<Plan[]>(
        queryKeys.plan.ownedBy(userId),
        (owned) => withoutPlan(owned, deletedPlan.id),
      );
      queryClient.setQueryData<DeletedPlan[]>(
        queryKeys.plan.deletedBy(userId),
        (deleted) => withDeletedPlan(deleted, deletedPlan),
      );
      invalidateAfterPlanCountChange(queryClient, deletedPlan.id);
    },
    // Most refusals mean this device's lists are out of date (the plan was
    // deleted on another device, or the account is at its limit of deleted
    // plans). Read them again.
    onError: (error) => {
      if (error instanceof ApiClientError && error.statusCode !== 0) {
        queryClient.invalidateQueries({ queryKey: queryKeys.plan.all() });
      }
    },
  });
}

/**
 * Restore a plan the user deleted, as it was.
 *
 * - The plan leaves the deleted plans at once and rejoins the owned ones.
 *   It isn't opened: the person opens it from its page. The one exception
 *   is an account with no other plan, where it is the only plan to use.
 * - Rejects with an entitlement error (QUOTA_EXCEEDED) when the account has
 *   no room for it; see describeRestoreError for the other refusals.
 * - Not retried: each call can email the plan's trusted contacts.
 */
export function useRestorePlanMutation() {
  const queryClient = useQueryClient();
  const { plans } = useApi();
  const { userId } = useAuth();
  const { forgetOwnedPlan, keepOwnedPlanInUse, activeOwnedPlanId } = usePlan();

  return useMutation({
    retry: false,
    mutationFn: (planId: string): Promise<Plan> => plans.restore(planId),
    onSuccess: (restoredPlan) => {
      // A restore doesn't open the plan. Before it rejoins the owned plans:
      // - It was forgotten as the plan in use when it was deleted here, but
      //   not when it was deleted on another device.
      // - With no plan remembered, the user's own plan is the one in use.
      //   Restoring it would open it, so the plan in use now is remembered.
      // - Unless this device still lists the restored plan as the one in
      //   use (its list is out of date): then it stays the one in use.
      if (activeOwnedPlanId !== restoredPlan.id) {
        forgetOwnedPlan(restoredPlan.id);
        if (activeOwnedPlanId) keepOwnedPlanInUse(activeOwnedPlanId);
      }
      // The list now says a plan was restored; an earlier "was deleted",
      // about this plan or another, would sit beside it.
      clearJustDeletedPlan();
      queryClient.setQueryData<DeletedPlan[]>(
        queryKeys.plan.deletedBy(userId),
        (deleted) => withoutPlan(deleted, restoredPlan.id),
      );
      queryClient.setQueryData<Plan[]>(
        queryKeys.plan.ownedBy(userId),
        (owned) => withRestoredPlan(owned, restoredPlan),
      );
      invalidateAfterPlanCountChange(queryClient);
    },
    // A refusal means this device's lists or plan count are out of date.
    onError: (error) => {
      if (error instanceof ApiClientError && error.statusCode !== 0) {
        queryClient.invalidateQueries({ queryKey: queryKeys.plan.all() });
        queryClient.invalidateQueries({
          queryKey: queryKeys.entitlements.all(),
        });
      }
    },
  });
}
