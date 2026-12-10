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
} from "react";

import { useApi } from "@/api";
import { useOnboardingContext } from "@/data/OnboardingContext";
import { usePlan } from "@/data/PlanProvider";
import { useCreatePlanMutation } from "@/hooks/queries/usePlanMutations";
import { DeviceKeyRevokedError, ensureDeviceKey } from "@/lib/crypto/planKeys";
import { logger } from "@/lib/logger";
import { planDetailsForIntent } from "@/lib/planIntent";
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
   * The plan onboarding asked for couldn't be created. The status is
   * "choose", so the user can try again (retryCreate) or pick something
   * else.
   */
  createFailed: boolean;
  /**
   * First name of the person the plan that failed was for; null when it was
   * the user's own plan, or nothing failed.
   */
  failedPlanForName: string | null;
  /** Ask again for the plan onboarding asked for, after createFailed. */
  retryCreate: () => void;
  /**
   * Id of the plan created from the onboarding answers in this run of the
   * app; null until then. The contact typed in onboarding goes on this plan
   * and no other.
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
  const { keys } = useApi();
  const queryClient = useQueryClient();
  const {
    hasNoOwnedPlans,
    ownedPlans,
    isLoading: isPlanLoading,
    switchToOwnedPlan,
  } = usePlan();
  const { pendingPlanIntent, clearPendingPlanIntent } = useOnboardingContext();
  const createPlanAsync = useCreatePlanMutation().mutateAsync;

  const [createFailed, setCreateFailed] = useState(false);
  const [createdPlanId, setCreatedPlanId] = useState<string | null>(null);
  // Bumped by retryCreate so the create step runs again.
  const [createAttempt, setCreateAttempt] = useState(0);
  const [isPreparingDevice, setIsPreparingDevice] = useState(false);
  const hasStartedCreate = useRef(false);
  const deviceKeyEnsuredFor = useRef<string | null>(null);

  const requestedPlan = useMemo(
    () => planDetailsForIntent(pendingPlanIntent),
    [pendingPlanIntent],
  );
  const ownsAPlan = !isPlanLoading && ownedPlans.length > 0;

  // Create the plan onboarding asked for: once, and once more for each
  // retryCreate. The answer is kept when the request fails, so a retry (now
  // or after a restart) asks for the same plan.
  useEffect(() => {
    if (!hasNoOwnedPlans || !requestedPlan || hasStartedCreate.current) return;
    hasStartedCreate.current = true;

    createPlanAsync(requestedPlan)
      .then((plan) => {
        setCreatedPlanId(plan.id);
        switchToOwnedPlan(plan.id);
        clearPendingPlanIntent();
      })
      .catch((error) => {
        logger.error("Couldn't create the plan chosen in onboarding", error);
        setCreateFailed(true);
      });
  }, [
    hasNoOwnedPlans,
    requestedPlan,
    createAttempt,
    createPlanAsync,
    switchToOwnedPlan,
    clearPendingPlanIntent,
  ]);

  const retryCreate = useCallback(() => {
    hasStartedCreate.current = false;
    setCreateFailed(false);
    setCreateAttempt((attempt) => attempt + 1);
  }, []);

  // An onboarding answer is only for an account's first plan. It is dropped
  // once the account owns one:
  // - someone went through onboarding, then signed in to an account that
  //   already has plans
  // - the request failed, but the plan turned out to exist, or the user
  //   started a different plan instead
  useEffect(() => {
    if (ownsAPlan && pendingPlanIntent) {
      clearPendingPlanIntent();
    }
  }, [ownsAPlan, pendingPlanIntent, clearPendingPlanIntent]);

  const failedPlanForName =
    createFailed && requestedPlan?.planType === "dependent"
      ? requestedPlan.forName
      : null;

  let status: FirstPlanSetupStatus = "not_needed";
  if (hasNoOwnedPlans) {
    status = requestedPlan && !createFailed ? "creating" : "choose";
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
