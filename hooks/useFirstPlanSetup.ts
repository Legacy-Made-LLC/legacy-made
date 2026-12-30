/**
 * useFirstPlanSetup - what a signed-in account that owns no plan needs next
 *
 * An account has no plan when it is brand new, when its user was only
 * invited as a trusted contact, or when every plan was deleted.
 *
 * - Onboarding said who the first plan is for: create that plan.
 * - Otherwise: make sure this device has a key, so plans can be shared with
 *   it, and let the user choose what to do.
 */

import { useAuth } from "@clerk/expo";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { useApi } from "@/api";
import type { NewPlanDetails } from "@/api/types";
import { useOnboardingContext } from "@/data/OnboardingContext";
import { usePlan } from "@/data/PlanProvider";
import { useCreatePlanMutation } from "@/hooks/queries/usePlanMutations";
import { DeviceKeyRevokedError, ensureDeviceKey } from "@/lib/crypto/planKeys";
import { logger } from "@/lib/logger";
import {
  type FailedPlanCreate,
  failureToRemember,
  firstPlanAfterFailure,
} from "@/lib/planCreation";
import {
  getHeldPendingContact,
  pendingContactPlanFor,
  setPendingContactPlan,
  subscribeToPendingContact,
} from "@/lib/pendingContact";
import { isPlanIntentUsableBy, planDetailsForIntent } from "@/lib/planIntent";
import { queryKeys } from "@/lib/queryKeys";

export type FirstPlanSetupStatus =
  /** The account owns a plan, or its plans are still loading */
  | "not_needed"
  /** Creating the plan that onboarding asked for */
  | "creating"
  /** No plan and nothing asked for: the user chooses */
  | "choose";

export interface FirstPlanSetup {
  /** See FirstPlanSetupStatus */
  status: FirstPlanSetupStatus;
  /**
   * The plan onboarding asked for couldn't be created, and the account
   * still has no plan and still has that answer. The status is "choose", so
   * the user can try again (retryCreate) or pick something else. It turns
   * false by itself once the account owns a plan or the answer is dropped.
   */
  createFailed: boolean;
  /**
   * First name of the person the plan that failed was for; null when it was
   * the user's own plan, or nothing failed.
   */
  failedPlanForName: string | null;
  /**
   * Ask again for the plan onboarding asked for, after createFailed. The
   * owned plans are read first, so a plan the earlier request did make is
   * opened instead of being made twice. Does nothing while a request is out.
   */
  retryCreate: () => void;
  /**
   * Id of the plan created from the onboarding answers in this run of the
   * app (or found to have been, after a request that failed); null until
   * then. While a contact waits for it, it is remembered with the contact, so
   * it outlives a remount of the signed-in screens. The contact typed in onboarding goes on this plan and no other.
   */
  createdPlanId: string | null;
  /**
   * The device key is being registered. Hold off on creating a plan until
   * it settles, so the plan gets a copy of its key for this device.
   */
  isPreparingDevice: boolean;
}

const FIRST_PLAN_SETUP_NOT_NEEDED: FirstPlanSetup = {
  status: "not_needed",
  createFailed: false,
  failedPlanForName: null,
  retryCreate: () => {},
  createdPlanId: null,
  isPreparingDevice: false,
};

/**
 * Carries the first-plan state from the signed-in layout, which runs the
 * steps, down to the screen that lets the user choose.
 */
export const FirstPlanSetupContext = createContext<FirstPlanSetup>(
  FIRST_PLAN_SETUP_NOT_NEEDED,
);

/** Where the account stands on getting its first plan. */
export function useFirstPlanSetupState(): FirstPlanSetup {
  return useContext(FirstPlanSetupContext);
}

/**
 * Runs the first-plan steps for the signed-in user and reports where they
 * stand. Call once, from the signed-in app layout, and pass the result down
 * with FirstPlanSetupContext.
 */
export function useFirstPlanSetup(): FirstPlanSetup {
  const { userId } = useAuth();
  const { keys, plans } = useApi();
  const queryClient = useQueryClient();
  const {
    hasNoOwnedPlans,
    ownedPlans,
    isLoading: isPlanLoading,
    switchToOwnedPlan,
  } = usePlan();
  const {
    pendingPlanIntent,
    pendingPlanIntentUserId,
    claimPendingPlanIntent,
    clearPendingPlanIntent,
    clearPendingContact,
  } = useOnboardingContext();
  const createPlanAsync = useCreatePlanMutation({
    isOnboardingPlan: true,
  }).mutateAsync;

  // The failed request for the onboarding plan, if there is one. Set aside
  // by retryCreate while it works, and put back if it can't send.
  const [failedCreate, setFailedCreate] = useState<FailedPlanCreate | null>(
    null,
  );
  const [planIdFromThisMount, setPlanIdFromThisMount] = useState<
    string | null
  >(null);
  const planIdWithContact = pendingContactPlanFor(
    useSyncExternalStore(subscribeToPendingContact, getHeldPendingContact),
    userId,
  );
  const createdPlanId = planIdFromThisMount ?? planIdWithContact;
  const rememberCreatedPlan = useCallback(
    (planId: string) => {
      setPlanIdFromThisMount(planId);
      if (userId) setPendingContactPlan(userId, planId);
    },
    [userId],
  );
  const [isPreparingDevice, setIsPreparingDevice] = useState(false);
  const hasStartedCreate = useRef(false);
  // True while the onboarding plan is being asked for: from the first
  // request, or from a retry's read of the owned plans, until that settles.
  const isCreateInFlight = useRef(false);
  const deviceKeyEnsuredFor = useRef<string | null>(null);

  // The onboarding answer asks for a plan only for the user it belongs to.
  // One claimed by another account (their plan couldn't be created, and
  // their session ended while the app was closed) asks for nothing here.
  const requestedPlan = useMemo(
    () =>
      isPlanIntentUsableBy(pendingPlanIntentUserId, userId)
        ? planDetailsForIntent(pendingPlanIntent)
        : null,
    [pendingPlanIntent, pendingPlanIntentUserId, userId],
  );
  const ownsAPlan = !isPlanLoading && ownedPlans.length > 0;

  /**
   * Send the request for the onboarding plan and record how it went. The
   * caller sets isCreateInFlight first; it is lowered here.
   * @param requested the plan onboarding asked for
   * @param earlierFailure the failure a retry started from, or null for the
   *   first request
   */
  const sendCreate = useCallback(
    (requested: NewPlanDetails, earlierFailure: FailedPlanCreate | null) =>
      createPlanAsync(requested)
        .then((plan) => {
          isCreateInFlight.current = false;
          rememberCreatedPlan(plan.id);
          switchToOwnedPlan(plan.id);
          clearPendingPlanIntent();
        })
        .catch((error) => {
          isCreateInFlight.current = false;
          logger.error("Couldn't create the plan chosen in onboarding", error);
          setFailedCreate(
            failureToRemember(earlierFailure, { error, requested }),
          );
        }),
    [
      createPlanAsync,
      rememberCreatedPlan,
      switchToOwnedPlan,
      clearPendingPlanIntent,
    ],
  );

  // Tie the onboarding answer to this user before it is used, or drop it
  // when it is another user's. QueryProvider does the same for the stored
  // answer when the session starts; this covers the copy held in memory,
  // and an answer stored after that.
  useEffect(() => {
    if (!userId || !pendingPlanIntent) return;
    if (pendingPlanIntentUserId === userId) return;
    claimPendingPlanIntent(userId);
  }, [
    userId,
    pendingPlanIntent,
    pendingPlanIntentUserId,
    claimPendingPlanIntent,
  ]);

  // Create the plan onboarding asked for, once. The answer is kept when the
  // request fails, so a retry (now or after a restart) asks for the same
  // plan.
  useEffect(() => {
    if (!hasNoOwnedPlans || !requestedPlan || hasStartedCreate.current) return;
    hasStartedCreate.current = true;
    isCreateInFlight.current = true;
    sendCreate(requestedPlan, null);
  }, [hasNoOwnedPlans, requestedPlan, sendCreate]);

  const retryCreate = useCallback(() => {
    // A repeat tap, or a request still out: one at a time.
    if (isCreateInFlight.current || !failedCreate || !userId) return;
    const earlierFailure = failedCreate;
    isCreateInFlight.current = true;
    // Back to "creating" while this works.
    setFailedCreate(null);

    // Step 1: read the owned plans. The earlier request may have made the
    // plan even though it failed, and asking twice would make two.
    plans
      .list()
      .then((ownedNow) => {
        queryClient.setQueryData(queryKeys.plan.ownedBy(userId), ownedNow);
        if (firstPlanAfterFailure(earlierFailure, ownedNow).kind !== "none") {
          // Step 2a: the account owns a plan now, so nothing is sent. With
          // the failure back in place, the effect below opens it if it is
          // the onboarding plan, and drops the answer either way.
          isCreateInFlight.current = false;
          setFailedCreate(earlierFailure);
          return;
        }
        // Step 2b: still no plan. Ask again.
        return sendCreate(earlierFailure.requested, earlierFailure);
      })
      .catch((listError) => {
        // Step 2c: without the list there is no telling, so nothing is
        // sent and the failure shows again. Usually the same outage that
        // failed the request.
        logger.info("Couldn't read the owned plans before trying again", {
          error: listError instanceof Error ? listError.message : "unknown",
        });
        isCreateInFlight.current = false;
        setFailedCreate(earlierFailure);
      });
  }, [failedCreate, userId, plans, queryClient, sendCreate]);

  // An onboarding answer is only for an account's first plan. Once the
  // account owns a plan the answer is dropped, with the contact typed
  // alongside it unless the plan is the one the answer asked for:
  // - someone went through onboarding, then signed in to an account that
  //   already has plans
  // - the request failed, but the plan turned out to exist
  // - the request failed, and a plan arrived from somewhere else (another
  //   device)
  // A plan the user makes with a form on this device drops the answer and
  // the contact as it is created (see useCreatePlanMutation), so it is never
  // taken for the onboarding plan here.
  useEffect(() => {
    if (!ownsAPlan || !pendingPlanIntent) return;
    // The request for the onboarding plan is still out (the plan seen here
    // came from a refresh that was faster than its answer). The request
    // drops the answer when it succeeds, and this runs again when it fails.
    if (isCreateInFlight.current) return;

    // Step 1: a request that failed without an answer may still have made
    // the plan, which a later read of the owned plans then brought in (a
    // refresh, or the read retryCreate starts with).
    const firstPlan = failedCreate
      ? firstPlanAfterFailure(failedCreate, ownedPlans)
      : null;

    if (firstPlan?.kind === "created") {
      // Step 2a: it is the onboarding plan after all. Open it, and let the
      // contact typed in onboarding be saved on it.
      logger.info("Onboarding plan found after its create request failed", {
        planId: firstPlan.plan.id,
      });
      rememberCreatedPlan(firstPlan.plan.id);
      switchToOwnedPlan(firstPlan.plan.id);
    } else if (!ownedPlans.some((plan) => plan.id === createdPlanId)) {
      // Step 2b: a plan onboarding didn't ask for. The contact isn't for it.
      // (When the onboarding plan is among them, these screens were remounted
      // while it was being created, and the contact is still on its way.)
      clearPendingContact();
    }

    // Step 3: either way the answer has done its job.
    clearPendingPlanIntent();
  }, [
    ownsAPlan,
    pendingPlanIntent,
    failedCreate,
    ownedPlans,
    createdPlanId,
    rememberCreatedPlan,
    switchToOwnedPlan,
    clearPendingContact,
    clearPendingPlanIntent,
  ]);

  // A failure is only reported while it is why the account has no plan.
  // Once a plan is owned, or the answer is dropped, there is nothing left to
  // retry, and "Start my plan" must start a plan instead of calling
  // retryCreate.
  const createFailed =
    failedCreate !== null && hasNoOwnedPlans && requestedPlan !== null;

  const failedPlanForName =
    createFailed && requestedPlan?.planType === "dependent"
      ? requestedPlan.forName
      : null;

  let status: FirstPlanSetupStatus = "not_needed";
  if (hasNoOwnedPlans) {
    status = requestedPlan && !failedCreate ? "creating" : "choose";
  }

  // With no plan and none on the way, give this device a key. Plan setup
  // normally does that, and without one nobody can share a plan with it.
  const shouldEnsureDeviceKey = status === "choose" && !!userId;
  useEffect(() => {
    if (!shouldEnsureDeviceKey || !userId) return;
    if (deviceKeyEnsuredFor.current === userId) return;
    deviceKeyEnsuredFor.current = userId;
    setIsPreparingDevice(true);

    ensureDeviceKey(userId, keys)
      .then(() => {
        queryClient.invalidateQueries({
          queryKey: queryKeys.crypto.hasKeys(userId),
        });
      })
      .catch((error) => {
        if (error instanceof DeviceKeyRevokedError) {
          // This device was removed from the account. It gets a key again
          // through recovery or linking, not by itself.
          logger.info("E2EE: This device's key has been deactivated");
          return;
        }
        // Not fatal: creating a plan sets up the key too. Try again on the
        // next launch.
        deviceKeyEnsuredFor.current = null;
        logger.error("E2EE: Couldn't register a device key", error);
      })
      .finally(() => {
        setIsPreparingDevice(false);
      });
  }, [shouldEnsureDeviceKey, userId, keys, queryClient]);

  return useMemo(
    () => ({
      status,
      createFailed,
      failedPlanForName,
      retryCreate,
      createdPlanId,
      isPreparingDevice,
    }),
    [
      status,
      createFailed,
      failedPlanForName,
      retryCreate,
      createdPlanId,
      isPreparingDevice,
    ],
  );
}
