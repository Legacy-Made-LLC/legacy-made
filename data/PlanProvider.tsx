/**
 * PlanProvider - Manages the active plan context for the entire app
 *
 * A user can own several plans (their own and ones they manage for other
 * people) and can view plans shared with them. One plan is active at a time.
 * All downstream query hooks use `planId` from this context, so switching
 * the active plan automatically cascades to all data queries.
 *
 * - The owned plan in use is remembered per user on the device.
 * - A shared plan being viewed sits on top of it and isn't remembered.
 */

import type {
  Pillar,
  Plan,
  PlanResource,
  SharedPlan,
  TrustedContactAccessLevel,
} from "@/api";
import { useKeyValue, useUserStorageValue } from "@/contexts/KeyValueContext";
import { usePlansQuery } from "@/hooks/queries/usePlanQuery";
import { clearJustDeletedPlan } from "@/hooks/useJustDeletedPlan";
import { findOriginalPlanId } from "@/lib/planDeletion";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@clerk/expo";
import { useQueryClient } from "@tanstack/react-query";
import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/** Per-user storage key for the owned plan last in use on this device. */
const ACTIVE_OWNED_PLAN_KEY = "active_owned_plan_id";

/** A stable empty list, so `ownedPlans` keeps its identity while loading. */
const NO_PLANS: Plan[] = [];

/**
 * Maps frontend pillars to backend permission resources.
 * `null` means there's no direct backend resource — access is derived from
 * whether the user can read entries (the most privileged resource).
 */
const PILLAR_TO_RESOURCE: Record<Pillar, PlanResource | null> = {
  important_info: "entries",
  wishes: "wishes",
  messages: "messages",
  family_access: null,
};

interface PlanContextType {
  /** The currently active plan (owned or shared) */
  plan: Plan | null;
  /** The active plan ID for API calls */
  planId: string | null;
  /** Whether the user's plans are currently being fetched */
  isLoading: boolean;
  /** Error if the plans fetch failed */
  error: Error | null;
  /**
   * Reads the user's plans again.
   *
   * - Never throws: a failed load shows up in `error`.
   * - Doesn't wait for a connection: offline it answers right away. (If the
   *   connection drops while a failed read is waiting to be retried, it
   *   answers once the device is back online.)
   *
   * @returns Whether the plan list is loaded once the read has ended
   */
  refetch: () => Promise<boolean>;

  /** Every plan the user owns: their own first, then the rest oldest first */
  ownedPlans: Plan[];
  /**
   * True once the owned plans have loaded at least once. Stays true when a
   * later refresh fails, because the list from the last good load is kept.
   */
  hasLoadedOwnedPlans: boolean;
  /** True once the plans have loaded and the user owns none */
  hasNoOwnedPlans: boolean;
  /** The user's own plan, if they have one */
  selfPlan: Plan | null;
  /**
   * The owned plan in use. Stays set while a shared plan is being viewed, so
   * key management and "return" have a plan to work with.
   */
  activeOwnedPlan: Plan | null;
  /** ID of the owned plan in use */
  activeOwnedPlanId: string | null;
  /**
   * ID of the account's original plan (the only plan on app versions before
   * 1.5.0), or null when the user no longer has it: see findOriginalPlanId.
   * Named for the time before plans could be deleted, when it was always
   * the oldest plan.
   */
  oldestOwnedPlanId: string | null;
  /** Make one of the user's owned plans the active plan */
  switchToOwnedPlan: (planId: string) => void;
  /**
   * Stop remembering a plan as the one in use. For a plan that was just
   * deleted: without this, restoring it later would open it by itself.
   */
  forgetOwnedPlan: (planId: string) => void;
  /**
   * Remember an owned plan as the one in use, leaving a shared plan that is
   * being viewed open. For a restore: the plan in use stays the plan in use,
   * even when the restored plan would otherwise be picked (the user's own).
   */
  keepOwnedPlanInUse: (planId: string) => void;
  /** True when the active plan is one the user manages for someone else */
  isSteward: boolean;

  /** Whether the user is currently viewing a shared plan */
  isViewingSharedPlan: boolean;
  /** Info about the shared plan being viewed (null if viewing an owned plan) */
  sharedPlanInfo: SharedPlan | null;
  /** Switch to viewing a shared plan */
  viewSharedPlan: (sharedPlan: SharedPlan) => void;
  /** Stop viewing a shared plan and go back to the owned plan in use */
  returnToOwnedPlan: () => void;
  /** The access level for the active plan (null = owned plan = full access) */
  activeAccessLevel: TrustedContactAccessLevel | null;
  /** Whether the active plan is read-only */
  isReadOnly: boolean;
  /** Check if the current access level allows viewing a given pillar */
  canAccessPillar: (pillar: Pillar) => boolean;
}

const PlanContext = createContext<PlanContextType | undefined>(undefined);

interface PlanProviderProps {
  children: ReactNode;
}

/**
 * Pick the owned plan to use: the remembered one if the user still owns it,
 * else their own plan, else the first plan they manage.
 *
 * @param ownedPlans the plans the user owns
 * @param rememberedPlanId the plan last chosen on this device, if any
 * @returns the plan, or null when the user owns none
 */
export function pickActiveOwnedPlan(
  ownedPlans: Plan[],
  rememberedPlanId: string | undefined,
): Plan | null {
  return (
    ownedPlans.find((plan) => plan.id === rememberedPlanId) ??
    ownedPlans.find((plan) => plan.planType === "self") ??
    ownedPlans[0] ??
    null
  );
}

export function PlanProvider({ children }: PlanProviderProps) {
  const { data, isLoading, error } = usePlansQuery();
  const queryClient = useQueryClient();
  const { userId } = useAuth();
  const ownedPlans = data ?? NO_PLANS;
  // Not the query's isSuccess: that turns false when a refresh fails, even
  // though the list from the last good load is still here.
  const hasLoadedOwnedPlans = data !== undefined;

  const { userStorage } = useKeyValue();
  const rememberedPlanId = useUserStorageValue({
    key: ACTIVE_OWNED_PLAN_KEY,
    get: (storage) => storage.getString(ACTIVE_OWNED_PLAN_KEY),
  });

  const [activeSharedPlan, setActiveSharedPlan] = useState<SharedPlan | null>(
    null,
  );

  const switchToOwnedPlan = useCallback(
    (planId: string) => {
      userStorage.set(ACTIVE_OWNED_PLAN_KEY, planId);
      setActiveSharedPlan(null);
    },
    [userStorage],
  );

  const forgetOwnedPlan = useCallback(
    (planId: string) => {
      if (userStorage.getString(ACTIVE_OWNED_PLAN_KEY) === planId) {
        userStorage.remove(ACTIVE_OWNED_PLAN_KEY);
      }
    },
    [userStorage],
  );

  const keepOwnedPlanInUse = useCallback(
    (planId: string) => {
      userStorage.set(ACTIVE_OWNED_PLAN_KEY, planId);
    },
    [userStorage],
  );

  const viewSharedPlan = useCallback((sharedPlan: SharedPlan) => {
    // From the welcome list (no plan of the account's own) this takes the
    // list off screen without a "blur", so its word about a plan just
    // deleted is dropped here.
    clearJustDeletedPlan();
    setActiveSharedPlan(sharedPlan);
  }, []);

  const returnToOwnedPlan = useCallback(() => {
    setActiveSharedPlan(null);
  }, []);

  // Through the query client, not the query's own refetch(): that promise
  // stays pending for as long as the device is offline, which would leave
  // a "Try Again" button spinning. This one ends at once for a paused load.
  const refetch = useCallback(async () => {
    const ownedPlansKey = queryKeys.plan.ownedBy(userId);
    await queryClient.refetchQueries({ queryKey: ownedPlansKey, exact: true });
    return queryClient.getQueryData(ownedPlansKey) !== undefined;
  }, [queryClient, userId]);

  const value: PlanContextType = useMemo(() => {
    const activeOwnedPlan = pickActiveOwnedPlan(ownedPlans, rememberedPlanId);
    const activeAccessLevel = activeSharedPlan?.accessLevel ?? null;
    // When viewing a shared plan, derive a Plan object from the flat SharedPlan data.
    // Otherwise the active plan is the owned plan in use.
    const activePlan: Plan | null = activeSharedPlan
      ? {
          id: activeSharedPlan.planId,
          userId: activeSharedPlan.ownerId,
          name: activeSharedPlan.planName,
          nickname: null,
          planType: activeSharedPlan.planType,
          forName: activeSharedPlan.forName,
          forLastName: null,
          forCalledName: null,
          forRelationship: null,
          forEmail: null,
          e2eeEnabled: true,
          createdAt: "",
          updatedAt: "",
        }
      : activeOwnedPlan;

    return {
      plan: activePlan,
      planId: activePlan?.id ?? null,
      isLoading,
      error,
      refetch,

      ownedPlans,
      hasLoadedOwnedPlans,
      hasNoOwnedPlans: hasLoadedOwnedPlans && ownedPlans.length === 0,
      selfPlan: ownedPlans.find((plan) => plan.planType === "self") ?? null,
      activeOwnedPlan,
      activeOwnedPlanId: activeOwnedPlan?.id ?? null,
      oldestOwnedPlanId: findOriginalPlanId(ownedPlans),
      switchToOwnedPlan,
      forgetOwnedPlan,
      keepOwnedPlanInUse,
      isSteward:
        activeSharedPlan === null && activeOwnedPlan?.planType === "dependent",

      isViewingSharedPlan: activeSharedPlan !== null,
      sharedPlanInfo: activeSharedPlan,
      viewSharedPlan,
      returnToOwnedPlan,
      activeAccessLevel,
      isReadOnly:
        activeAccessLevel !== null &&
        (!activeSharedPlan?.permissions ||
          !Object.values(activeSharedPlan.permissions).some((p) => p.write)),
      canAccessPillar: (pillar: Pillar) => {
        // Owned plan — full access to everything
        if (!activeAccessLevel) return true;
        // Use backend-provided permissions
        const permissions = activeSharedPlan?.permissions;
        if (!permissions) return false;
        const resource = PILLAR_TO_RESOURCE[pillar];
        if (resource === null) {
          // family_access: accessible when entries are readable
          return permissions.entries.read;
        }
        return permissions[resource].read;
      },
    };
  }, [
    ownedPlans,
    rememberedPlanId,
    activeSharedPlan,
    isLoading,
    hasLoadedOwnedPlans,
    error,
    refetch,
    switchToOwnedPlan,
    forgetOwnedPlan,
    keepOwnedPlanInUse,
    viewSharedPlan,
    returnToOwnedPlan,
  ]);

  return <PlanContext.Provider value={value}>{children}</PlanContext.Provider>;
}

/**
 * Hook to access the active plan context
 *
 * @example
 * ```tsx
 * function MyComponent() {
 *   const { planId, isLoading, isViewingSharedPlan } = usePlan();
 *
 *   if (isLoading) return <Loading />;
 *   if (!planId) return <SignInPrompt />;
 *
 *   // planId automatically points to the owned or shared plan in use
 * }
 * ```
 */
export function usePlan() {
  const context = useContext(PlanContext);
  if (context === undefined) {
    throw new Error("usePlan must be used within a PlanProvider");
  }
  return context;
}
