/**
 * usePlanSwitching - Switch between plans with a cross-fade
 *
 * Covers the plans the user owns (their own and the ones they manage for
 * other people) and the plans shared with them. The wording follows the open
 * plan by itself (see PlanLocaleProvider), so switching only changes the plan.
 *
 * Uses PlanTransitionContext for a smooth cross-fade overlay during the switch.
 * Every switch ends on the Home tab with nothing stacked over the tabs, so a
 * screen about the plan that was open before can't be reached with Back.
 */

import { useCallback } from "react";

import type { Plan, SharedPlan } from "@/api/types";
import { usePlanTransition } from "@/contexts/PlanTransitionContext";
import { usePlan } from "@/data/PlanProvider";
import { getShowTabActions } from "@/lib/navigationState";
import { getOwnedPlanName, getSharedPlanName } from "@/lib/planDisplay";
import { router, useNavigationContainerRef } from "expo-router";

import { toast } from "./useToast";

/** Route name inside the tab navigator for each tab that can be shown. */
const TAB_ROUTE_NAMES = {
  "/(app)/(tabs)/home": "home",
  "/(app)/(tabs)/plans": "plans",
} as const;

/** Link to a tab that useShowTab can show. */
export type TabHref = keyof typeof TAB_ROUTE_NAMES;

const HOME_TAB: TabHref = "/(app)/(tabs)/home";

/**
 * Returns a function that shows one of the tabs, closing anything open over
 * the tabs first.
 *
 * It reads the navigation state when called, because it can be asked for
 * from a tab, from a screen over the tabs (plan detail, the header's plan
 * list), from a root-level screen (Settings, a modal, an invitation), from a
 * screen that has already closed, or while the tabs aren't mounted (behind a
 * loader, or with the welcome list in their place).
 *
 * getShowTabActions works out what to dispatch for each of those, so the
 * app stack never ends up with a second copy of the tabs that Back would
 * reveal. The actions go straight to the navigators they name.
 */
export function useShowTab() {
  const navigationRef = useNavigationContainerRef();

  return useCallback(
    (tabHref: TabHref) => {
      const actions = navigationRef.isReady()
        ? getShowTabActions(
            navigationRef.getRootState(),
            TAB_ROUTE_NAMES[tabHref],
          )
        : null;
      if (!actions) {
        // The root stack hasn't mounted yet, so nothing can be open over
        // the tabs: leave it to Expo Router's own handling of the link.
        router.dismissTo(tabHref);
        return;
      }
      for (const action of actions) {
        navigationRef.dispatch(action);
      }
    },
    [navigationRef],
  );
}

export function usePlanSwitching() {
  const {
    viewSharedPlan,
    returnToOwnedPlan,
    switchToOwnedPlan: selectOwnedPlan,
    isViewingSharedPlan,
    sharedPlanInfo,
    activeOwnedPlan,
  } = usePlan();
  const { transition } = usePlanTransition();
  const showTab = useShowTab();
  const showHomeTab = useCallback(() => showTab(HOME_TAB), [showTab]);

  const switchToSharedPlan = useCallback(
    (sharedPlan: SharedPlan) => {
      // Prevent navigating to an already-revoked plan
      if (
        sharedPlan.accessStatus === "revoked_by_owner" ||
        sharedPlan.accessStatus === "revoked_by_contact"
      ) {
        toast.info({
          title: "Access no longer available",
          message: `${sharedPlan.ownerFirstName} has updated your access to this plan.`,
        });
        return;
      }

      transition(`Opening ${getSharedPlanName(sharedPlan)}`, () => {
        viewSharedPlan(sharedPlan);
        showHomeTab();
      });
    },
    [viewSharedPlan, transition, showHomeTab],
  );

  /** Open one of the plans the user owns. */
  const switchToOwnedPlan = useCallback(
    (plan: Plan) => {
      transition(`Opening ${getOwnedPlanName(plan)}`, () => {
        selectOwnedPlan(plan.id);
        showHomeTab();
      });
    },
    [selectOwnedPlan, transition, showHomeTab],
  );

  /** Leave a shared plan for the owned plan that was open before it. */
  const switchBackToOwnedPlan = useCallback(() => {
    const label = activeOwnedPlan
      ? `Opening ${getOwnedPlanName(activeOwnedPlan)}`
      : "Returning";
    transition(label, () => {
      returnToOwnedPlan();
      showHomeTab();
    });
  }, [activeOwnedPlan, returnToOwnedPlan, transition, showHomeTab]);

  return {
    switchToSharedPlan,
    switchToOwnedPlan,
    switchBackToOwnedPlan,
    isViewingSharedPlan,
    sharedPlanInfo,
    /** The owned plan that is open, or that a shared plan was opened from */
    activeOwnedPlan,
  };
}
